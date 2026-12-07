begin;

-- Active quiet state only. The recorded conversation owns its source turns.
create table if not exists tina_private.named_wake_quiet (
  owner_id uuid not null,
  conversation_id uuid not null,
  context_ref text not null,
  agent text not null,
  primary key (owner_id, conversation_id, context_ref, agent)
);

alter table tina_private.named_wake_quiet enable row level security;
revoke all on tina_private.named_wake_quiet from public, anon, authenticated;

create or replace function public.gm_tina_named_wake(
  p_conversation_id uuid,
  p_context_ref text,
  p_agent text,
  p_message text,
  p_commit boolean
) returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  requester_id uuid := auth.uid();
  request_context text := coalesce(p_context_ref, '');
  agent_name text := lower(btrim(coalesce(p_agent, '')));
  message text := btrim(coalesce(p_message, ''));
  normalized text;
  address_prefix text;
  remainder text;
  is_address boolean;
  is_quiet boolean;
  was_quiet boolean;
begin
  if requester_id is null or not tina_private.ryan_room_owner()
      or not exists (
        select 1 from public.members m
        where m.conversation_id = p_conversation_id and m.user_id = requester_id
      ) then
    raise exception 'Named wake requires the signed-in owner and conversation membership'
      using errcode = '42501';
  end if;

  if p_commit is null or length(request_context) > 160 or length(message) > 32000
      or agent_name !~ '^[a-z0-9]+([ -.][a-z0-9]+)*$' or length(agent_name) > 70
      or agent_name = 'all' then
    raise exception 'Invalid named-wake input' using errcode = '22023';
  end if;

  normalized := regexp_replace(lower(message), '^hey[[:space:]]*,[[:space:]]*', 'hey ');
  normalized := regexp_replace(normalized, '^hey[[:space:]]+', 'hey ');
  address_prefix := 'hey ' || agent_name;
  remainder := substr(normalized, length(address_prefix) + 1);
  is_address := left(normalized, length(address_prefix)) = address_prefix
    and (remainder = '' or remainder ~ '^[[:space:]]*[,.!?:—-]');
  if is_address then
    normalized := regexp_replace(remainder, '^[[:space:]]*[,.!?:—-][[:space:]]*', '');
  end if;
  is_quiet := normalized ~ '^((can|could) you +)?(please[ ,]+)?(be quiet|stop listening)( for now)?([ ,]+please)?[.!?]*$|^(please[ ,]+)?just listen([ ,]+please)?[.!?]*$';

  if p_commit then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
      pg_catalog.jsonb_build_array(requester_id, p_conversation_id, request_context, agent_name)::text, 0));
  end if;
  select exists (
    select 1 from tina_private.named_wake_quiet q
    where q.owner_id = requester_id and q.conversation_id = p_conversation_id
      and q.context_ref = request_context and q.agent = agent_name
  ) into was_quiet;

  if is_quiet then
    if p_commit then
      insert into tina_private.named_wake_quiet values (requester_id, p_conversation_id, request_context, agent_name)
      on conflict do nothing;
    end if;
    return 'quiet';
  end if;
  if not was_quiet then
    return 'reply';
  end if;
  if not p_commit or not is_address then
    return 'hold';
  end if;
  delete from tina_private.named_wake_quiet q
  where q.owner_id = requester_id and q.conversation_id = p_conversation_id
    and q.context_ref = request_context and q.agent = agent_name;
  return 'reply';
end;
$$;

revoke all on function public.gm_tina_named_wake(uuid, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.gm_tina_named_wake(uuid, text, text, text, boolean) to authenticated;
commit;
