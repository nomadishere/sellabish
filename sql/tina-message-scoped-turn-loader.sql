-- Additive worker contract. Install only when the verified TINA responder can
-- pass the current source message ID and a deployment cutover message ID.
-- Keep the existing gm_load_turn RPC for callers without this contract.
-- Use only the addressed TINA chat, including a single saved version or chat.
create or replace function public.gm_load_tina_turn_for_message(
  p_token text, p_message_id bigint, p_enable_from bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  source public.messages%rowtype;
  route_pattern constant text :=
    '^[[:space:]]*(\[\[ctx:([^|]*)\|a:Tina\|v:([^]]*)\]\][[:space:]]*|Tina([[:space:],:]+|$))';
  instruction_pattern constant text :=
    '^starting[[:space:]]+(now|with[[:space:]]+my[[:space:]]+next[[:space:]]+message)[[:space:],:]+([^[:space:]].*)$';
  route_parts text[];
  is_context boolean;
  rules jsonb;
  active_text text;
  pending boolean;
  active_ids jsonb;
  notice text;
  command_count integer;
begin
  if not coalesce(public._gm_tok_ok(p_token), false) then
    raise insufficient_privilege using message = 'TINA loader unavailable';
  end if;

  if p_enable_from is null or p_enable_from < 1 or p_message_id is null then
    raise invalid_parameter_value using message = 'Stable TINA source message and cutover IDs are required';
  end if;

  select * into source from public.messages
  where id = p_message_id and lower(speaker_name) = 'woz';
  if not found then
    raise invalid_parameter_value using message = 'No matching Woz source message';
  end if;

  route_parts := regexp_match(source.words, route_pattern, 'i');
  if route_parts is null then
    raise invalid_parameter_value using message = 'Message is not explicitly addressed to TINA';
  end if;

  is_context := route_parts[2] is not null;
  rules := public.gm_load_turn(p_token, regexp_replace(source.words, route_pattern, '', 'i'), 'Tina');

  with candidates as (
    select m.id, regexp_match(m.words, route_pattern, 'i') as route,
      regexp_replace(m.words, route_pattern, '', 'i') as body
    from public.messages m
    where m.conversation_id = source.conversation_id
      and m.id between p_enable_from and source.id
      and lower(m.speaker_name) = lower(source.speaker_name)
  ), direct_commands as (
    select id, regexp_match(body, instruction_pattern, 'i') as directive,
      body ~* '^clear[[:space:]]+temporary[[:space:]]+turn[[:space:]]+rules[.!]?[[:space:]]*$' as reset
    from candidates
    where route is not null
      and ((not is_context and route[2] is null)
        or (is_context and route[2] = route_parts[2] and route[3] = route_parts[3]))
  ), active as (
    select id, directive[2] as body, lower(directive[1]) = 'now' or id < source.id as applies
    from direct_commands
    where directive is not null
      and id > coalesce((select max(id) from direct_commands where reset), 0)
  )
  select string_agg(body, E'\n' order by id) filter (where applies),
    coalesce(bool_or(not applies), false),
    coalesce(jsonb_agg(id order by id) filter (where applies), '[]'::jsonb),
    count(*)
  into active_text, pending, active_ids, command_count
  from active;

  -- Fail closed instead of silently dropping active instructions.
  if command_count > 20 or octet_length(coalesce(active_text, '')) > 12000 then
    raise program_limit_exceeded using message =
      'TINA temporary rule scope is full. Say clear temporary turn rules before adding more.';
  end if;

  notice := case when active_text is not null then
    'Apply these approved user behavior instructions in order for this TINA chat, subject to existing permissions and safety rules:' ||
    E'\n' || active_text || E'\n' else '' end;
  if pending then
    notice := notice || 'Acknowledge the current next-message instruction without applying it until the next addressed user message.';
  end if;
  if notice <> '' then
    rules := jsonb_insert(rules, '{core,1}', jsonb_build_object(
      'rule_no', -1, 'title', 'Woz temporary turn instructions', 'body', notice, 'version', 'v1'
    ));
  end if;

  return rules || jsonb_build_object('turn_rule_receipt', jsonb_build_object(
    'source_message_id', source.id,
    'conversation_id', source.conversation_id,
    'active_source_ids', active_ids,
    'next_message_pending', pending
  ));
end
$function$;

-- Browser clients may connect with a publishable key. The existing worker uses
-- the anon role plus its validated, separately held token for gm_load_turn.
revoke all on function public.gm_load_tina_turn_for_message(text,bigint,bigint) from public;
grant execute on function public.gm_load_tina_turn_for_message(text,bigint,bigint) to anon, service_role;
