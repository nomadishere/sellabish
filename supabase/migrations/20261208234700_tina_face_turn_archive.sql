begin;

-- The Face room needs a stable source ID for each exchange. Other Tina
-- surfaces keep their existing gateway and transcript contracts.
create function tina_private.archive_tina_face_input(
    p_conversation_id uuid, p_request_id uuid, p_words text, p_channel text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_owner uuid := auth.uid();
    v_chat text := 'tina-face-room:' || p_conversation_id;
    v_source text := p_conversation_id || ':' || v_owner || ':' || p_request_id;
    v_input public.gm_turns%rowtype;
    v_reply public.gm_turns%rowtype;
    v_receipt jsonb;
begin
    if v_owner is null or p_conversation_id is distinct from 'da93f4e2-21d9-4044-89fc-a80b279c6a36'::uuid
        or not tina_private.ryan_room_owner() then
        raise insufficient_privilege;
    end if;
    if p_request_id is null or p_words is null or char_length(btrim(p_words)) not between 1 and 8000
        or p_channel is null or p_channel not in ('text', 'voice') then
        raise invalid_parameter_value;
    end if;
    -- The archive assigns conversation-wide turn numbers inside save_turn_v2.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_chat, 572896));
    select t.* into v_input from public.gm_turns t where t.fingerprint = 'tina-face:' || v_source || ':input';
    if found then
        if v_input.words is distinct from p_words or v_input.channel is distinct from p_channel then
            raise invalid_parameter_value using message = 'Request ID is already bound to another input';
        end if;
        select t.* into v_reply from public.gm_turns t where t.fingerprint = 'tina-face:' || v_source || ':reply';
        return jsonb_build_object('input_id', v_input.id::text, 'duplicate', true,
            'reply_id', v_reply.id::text, 'reply', v_reply.words);
    end if;
    v_receipt := mini.save_turn_v2('woz', p_words, v_chat, 'Talk to Tina', p_channel,
        'tina-face', v_source || ':input');
    return jsonb_build_object('input_id', v_receipt->>'id', 'duplicate', false);
end;
$function$;

create function public.gm_tina_face_archive_input(
    p_conversation_id uuid, p_request_id uuid, p_words text, p_channel text
)
returns jsonb
language sql
security invoker
set search_path to ''
as $function$
    select tina_private.archive_tina_face_input(p_conversation_id, p_request_id, p_words, p_channel)
$function$;

create function tina_private.archive_tina_face_reply(
    p_conversation_id uuid, p_request_id uuid, p_input_id bigint, p_words text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_chat text := 'tina-face-room:' || p_conversation_id;
    v_source text;
    v_input public.gm_turns%rowtype;
    v_reply public.gm_turns%rowtype;
    v_receipt jsonb;
begin
    if p_conversation_id is distinct from 'da93f4e2-21d9-4044-89fc-a80b279c6a36'::uuid
        or p_request_id is null or p_input_id is null or p_words is null
        or char_length(btrim(p_words)) not between 1 and 8000 then
        raise invalid_parameter_value;
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_chat, 572896));
    select t.* into v_input
    from public.gm_turns t
    where t.id = p_input_id and t.chat_ref = v_chat and t.source = 'tina-face' and t.speaker = 'Woz'
        and exists (
            select 1 from public.members m
            where m.conversation_id = p_conversation_id and m.member = 'Woz'
                and t.fingerprint = 'tina-face:' || p_conversation_id || ':' || m.user_id || ':' || p_request_id || ':input'
        );
    if not found then raise insufficient_privilege; end if;
    v_source := split_part(v_input.fingerprint, ':', 2) || ':' || split_part(v_input.fingerprint, ':', 3) || ':' || p_request_id;
    select t.* into v_reply from public.gm_turns t where t.fingerprint = 'tina-face:' || v_source || ':reply';
    if found then
        if v_reply.words is distinct from p_words then
            raise invalid_parameter_value using message = 'Request ID is already bound to another reply';
        end if;
        return jsonb_build_object('reply_id', v_reply.id::text, 'duplicate', true);
    end if;
    v_receipt := mini.save_turn_v2('tina', p_words, v_chat, 'Talk to Tina', v_input.channel,
        'tina-face', v_source || ':reply');
    return jsonb_build_object('reply_id', v_receipt->>'id', 'duplicate', false);
end;
$function$;

create function public.gm_tina_face_archive_reply(
    p_conversation_id uuid, p_request_id uuid, p_input_id bigint, p_words text
)
returns jsonb
language sql
security definer
set search_path to ''
as $function$
    select tina_private.archive_tina_face_reply(p_conversation_id, p_request_id, p_input_id, p_words)
$function$;

-- Keep prompt contents behind the Edge service role. The room input was
-- already saved and analyzed, so the read loader must not also log it.
create function public.gm_tina_face_load_for_input(
    p_conversation_id uuid, p_request_id uuid, p_input_id bigint, p_named_wake boolean
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_input public.gm_turns%rowtype;
    v_rules jsonb;
begin
    select t.* into v_input
    from public.gm_turns t
    where t.id = p_input_id and t.chat_ref = 'tina-face-room:' || p_conversation_id
        and t.source = 'tina-face' and t.speaker = 'Woz'
        and p_conversation_id = 'da93f4e2-21d9-4044-89fc-a80b279c6a36'::uuid
        and exists (
            select 1 from public.members m
            where m.conversation_id = p_conversation_id and m.member = 'Woz'
                and t.fingerprint = 'tina-face:' || p_conversation_id || ':' || m.user_id || ':' || p_request_id || ':input'
        );
    if not found then raise insufficient_privilege; end if;
    v_rules := mini.load_turn_read(v_input.words, 'Tina', v_input.chat_ref);
    if p_named_wake then
        return tina_private.render_named_wake_candidate(v_rules, 'Tina');
    end if;
    return v_rules;
end;
$function$;

revoke all on function tina_private.archive_tina_face_input(uuid, uuid, text, text),
    public.gm_tina_face_archive_input(uuid, uuid, text, text),
    tina_private.archive_tina_face_reply(uuid, uuid, bigint, text),
    public.gm_tina_face_archive_reply(uuid, uuid, bigint, text),
    public.gm_tina_face_load_for_input(uuid, uuid, bigint, boolean)
    from public, anon, authenticated, service_role;
grant execute on function tina_private.archive_tina_face_input(uuid, uuid, text, text),
    public.gm_tina_face_archive_input(uuid, uuid, text, text) to authenticated;
grant execute on function public.gm_tina_face_archive_reply(uuid, uuid, bigint, text),
    public.gm_tina_face_load_for_input(uuid, uuid, bigint, boolean) to service_role;

commit;
