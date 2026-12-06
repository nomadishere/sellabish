begin;

create function tina_private.owner_talk_mode_v1(p_words text)
returns jsonb
language plpgsql stable
set search_path = ''
as $function$
declare
    words text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_words, '')));
    matched text[];
    mode_name text;
    selected_rules jsonb;
begin
    matched := pg_catalog.regexp_match(words, '^(super ultra god mode|sugm|calm freakout)[.!]?$');
    if matched is null then
        matched := pg_catalog.regexp_match(words,
            '^(?:no,[[:space:]]+)?(?:please[[:space:]]+)?(?:enter|stay in|go back to|switch to|use)[[:space:]]+(super ultra god mode|sugm|calm freakout)(?:$|[,.!])');
    end if;
    if matched is null then return null; end if;
    mode_name := case when matched[1] = 'calm freakout' then 'Calm Freakout' else 'Super Ultra God Mode' end;

    select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object('rule_no',r.rule_no,'title',r.title,'body',r.body,'version',r.version)
        order by r.rule_no desc)
    into selected_rules from mini.rules r
    where r.rule_no in (1153,81) and r.status in ('live','active') and nullif(pg_catalog.btrim(r.body),'') is not null;
    if pg_catalog.jsonb_array_length(selected_rules) is distinct from 2
       or (selected_rules->0->>'rule_no') is distinct from '1153'
       or (selected_rules->1->>'rule_no') is distinct from '81' then return null; end if;
    return pg_catalog.jsonb_build_object(
        'name',mode_name,
        'voice_hint','Slow, with a deliberate pause before speaking',
        'length_hint','Short replies on one topic',
        'rules',selected_rules
    );
end;
$function$;

revoke all on function tina_private.owner_talk_mode_v1(text) from public, anon, authenticated;

create function public.gm_tina_owner_talk_mode(p_conversation_id uuid, p_words text)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $function$
begin
    if auth.uid() is null or not coalesce(tina_private.ryan_room_owner(),false) or not exists (
        select 1 from public.members m
        where m.conversation_id=p_conversation_id and m.user_id=auth.uid()
    ) then
        raise exception 'Mode requires the signed-in owner and conversation membership' using errcode='42501';
    end if;
    return tina_private.owner_talk_mode_v1(p_words);
end;
$function$;

revoke all on function public.gm_tina_owner_talk_mode(uuid,text) from public, anon, authenticated;
grant execute on function public.gm_tina_owner_talk_mode(uuid,text) to authenticated;
commit;
