-- These channel labels already occur in compatibility-path saves.
create function mini.is_legacy_turn_channel(p_channel text)
returns boolean
language sql immutable strict
set search_path = ''
as $$
  select p_channel in ('gateway','creative-room','claude-code','chat','claude-chat','project-chat','claude.ai','claude-app');
$$;

revoke all on function mini.is_legacy_turn_channel(text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION mini.save_turn_v2(p_speaker text, p_words text, p_chat_ref text, p_chat_title text, p_channel text, p_source text, p_source_item text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'mini'
AS $function$
declare v_id bigint; v_sp text; v_n int; v_fp text; v_ex bigint;
begin
  v_sp := case lower(trim(p_speaker)) when 'woz' then 'Woz' when 'justin' then 'Woz' when 'claude' then 'Claude' when 'codex' then 'Codex' when 'tina' then 'Tina' when 'gemini' then 'Gemini' when 'grok' then 'Grok' when 'perplexity' then 'Perplexity' when 'alex' then 'Alex' when 'alexandra' then 'Alex' else null end;
  if v_sp is null then raise exception 'save_turn_v2: unknown speaker %', p_speaker; end if;
  if p_words is null or length(trim(p_words))=0 then raise exception 'save_turn_v2: empty words'; end if;
  if p_channel is null or (p_channel not in ('text','voice','call','sms','email','memo','photo','video','note','bookmark','other') and not mini.is_legacy_turn_channel(p_channel)) then raise exception 'save_turn_v2: unsupported channel'; end if;
  if coalesce(trim(p_source),'')='' or coalesce(trim(p_source_item),'')='' then raise exception 'save_turn_v2: source and source_item are required'; end if;
  v_fp := p_source||':'||p_source_item;
  select id into v_ex from public.gm_turns where fingerprint=v_fp;
  if found then return jsonb_build_object('id',v_ex,'duplicate',true,'source_id',v_fp); end if;
  v_id := nextval('public.gm_direct_turn_seq');
  select coalesce(max(turn_no),0)+1 into v_n from public.gm_turns where chat_ref=p_chat_ref;
  insert into public.gm_turns(id,fingerprint,chat_ref,chat_title,turn_no,speaker,channel,said_at,words,privacy,source) overriding system value
  values (v_id,v_fp,p_chat_ref,p_chat_title,v_n,v_sp,p_channel,now(),p_words,'private',p_source);
  return jsonb_build_object('id',v_id,'turn_no',v_n,'md5',md5(p_words),'chars',length(p_words),'source_id',v_fp,'duplicate',false,'saved_at',now());
end $function$;

CREATE OR REPLACE FUNCTION mini.save_turn(p_speaker text, p_words text, p_chat_ref text DEFAULT 'direct'::text, p_chat_title text DEFAULT 'direct'::text, p_channel text DEFAULT 'text'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'mini'
AS $function$
declare
  j jsonb;
  source_item text;
begin
  begin
    if mini.is_legacy_turn_channel(p_channel) then
      -- Existing legacy callers did not send an event key and saved each invocation.
      source_item := pg_catalog.gen_random_uuid()::text;
    else
      source_item := p_chat_ref||':'||lower(trim(p_speaker))||':'||md5(p_words);
    end if;
    j := mini.save_turn_v2(p_speaker, p_words, p_chat_ref, p_chat_title, p_channel, 'save_turn', source_item);
  exception when others then
    j := mini.save_turn_v16_before_v2(p_speaker, p_words, p_chat_ref, p_chat_title, p_channel);
    j := j || jsonb_build_object('fell_back_to_v16', true);
  end;
  return j;
end $function$;
