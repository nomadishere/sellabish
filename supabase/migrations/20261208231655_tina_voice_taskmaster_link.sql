begin;

alter table tina_private.tina_voice_work_drafts
    add column taskmaster_successor_id bigint unique
        references tina_private.project_dispatch_successor(id) on delete set null,
    add constraint tina_voice_taskmaster_link_kind
        check (taskmaster_successor_id is null or kind = 'taskmaster');

-- After exact owner approval, set the existing assignment's p_approval to
-- tina-voice-taskmaster-v1:<owner UUID>:<conversation UUID>:<draft UUID>
-- when admitting it through the existing dispatcher. Do not retrofit ordinary
-- approvals or link a successor based on similar wording.
create function tina_private.tina_voice_taskmaster_approval_ref(
    p_owner uuid,
    p_conversation_id uuid,
    p_draft_id uuid
)
returns text
language sql
immutable strict
set search_path to ''
as $function$
    select 'tina-voice-taskmaster-v1:' || p_owner::text || ':'
        || p_conversation_id::text || ':' || p_draft_id::text;
$function$;

create function tina_private.tina_voice_taskmaster_link(
    p_conversation_id uuid,
    p_draft_id uuid,
    p_successor_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_owner uuid := auth.uid();
    v_draft tina_private.tina_voice_work_drafts%rowtype;
begin
    if v_owner is null or not coalesce(tina_private.ryan_room_owner(), false)
        or tina_private.agent_chats() is null or not exists (
        select 1 from public.members m
        where m.conversation_id = p_conversation_id and m.user_id = v_owner
    ) then
        raise insufficient_privilege;
    end if;

    select d.* into v_draft
    from tina_private.tina_voice_work_drafts d
    where d.owner_id = v_owner and d.conversation_id = p_conversation_id and d.id = p_draft_id;
    if not found then
        raise insufficient_privilege;
    end if;
    if v_draft.kind <> 'taskmaster' or p_successor_id is null or p_successor_id < 1 then
        raise invalid_parameter_value using message = 'An exact approved Taskmaster assignment is required.';
    end if;

    perform 1 from tina_private.project_dispatch_successor s
    where s.id = p_successor_id and s.scope = v_draft.task and s.approved_at is not null
        and s.approval_ref = tina_private.tina_voice_taskmaster_approval_ref(
            v_owner, p_conversation_id, p_draft_id
        )
        and (s.bucket_key is null or s.native_pin_verified_at is not null)
    for share of s;
    if not found then
        raise invalid_parameter_value using message = 'An exact approved Taskmaster assignment is required.';
    end if;

    -- Identical retries preserve the original attachment. A draft and a
    -- dispatcher assignment can each belong to at most one link.
    update tina_private.tina_voice_work_drafts
    set taskmaster_successor_id = p_successor_id
    where id = p_draft_id and owner_id = v_owner and conversation_id = p_conversation_id
        and kind = 'taskmaster' and task = v_draft.task
        and (taskmaster_successor_id is null or taskmaster_successor_id = p_successor_id);
    if not found then
        raise unique_violation using message = 'The draft already has a different Taskmaster assignment.';
    end if;
    return jsonb_build_object('draft_id', p_draft_id, 'successor_id', p_successor_id::text);
end;
$function$;

create function public.gm_tina_voice_taskmaster_link(
    p_conversation_id uuid,
    p_draft_id uuid,
    p_successor_id bigint
)
returns jsonb
language sql
security invoker
set search_path to ''
as $function$
    select tina_private.tina_voice_taskmaster_link(p_conversation_id, p_draft_id, p_successor_id);
$function$;

revoke all on function tina_private.tina_voice_taskmaster_approval_ref(uuid, uuid, uuid),
    tina_private.tina_voice_taskmaster_link(uuid, uuid, bigint),
    public.gm_tina_voice_taskmaster_link(uuid, uuid, bigint)
    from public, anon, authenticated, service_role;
grant execute on function tina_private.tina_voice_taskmaster_link(uuid, uuid, bigint),
    public.gm_tina_voice_taskmaster_link(uuid, uuid, bigint)
    to authenticated;

create or replace function public.gm_tina_voice_work_drafts(p_conversation_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
    v_owner uuid := auth.uid();
    v_drafts jsonb;
begin
    if v_owner is null or not coalesce(tina_private.ryan_room_owner(), false) or not exists (
        select 1 from public.members m
        where m.conversation_id = p_conversation_id and m.user_id = v_owner
    ) then
        raise insufficient_privilege;
    end if;

    select coalesce(jsonb_agg(jsonb_build_object(
        'id', d.id, 'request_id', d.request_id, 'kind', d.kind, 'task', d.task,
        'state', d.state, 'created_at', d.created_at
    ) || case
        when d.taskmaster_successor_id is null then '{}'::jsonb
        when s.id is null then jsonb_build_object('taskmaster', jsonb_build_object(
            'successor_id', d.taskmaster_successor_id::text, 'state', 'unavailable'
        ))
        else jsonb_build_object('taskmaster', jsonb_strip_nulls(jsonb_build_object(
            'successor_id', s.id::text,
            'state', s.state,
            'turn_id', s.turn_id,
            'verification', case when s.verification_state <> 'verified' or proof.verified
                then s.verification_state end,
            'verification_turn', case when proof.verified then s.verification_turn end,
            'verified_at', case when proof.verified then s.verified_at end,
            'result', case when proof.verified then pg_catalog.left(s.verification_result, 900) end
        )))
    end order by d.created_at desc, d.id desc), '[]'::jsonb)
    into v_drafts
    from (
        select id, request_id, kind, task, state, created_at, taskmaster_successor_id
        from tina_private.tina_voice_work_drafts
        where owner_id = v_owner and conversation_id = p_conversation_id
        order by created_at desc, id desc
        limit 12
    ) d
    left join tina_private.project_dispatch_successor s
        on s.id = d.taskmaster_successor_id and s.scope = d.task and s.approved_at is not null
            and s.approval_ref = tina_private.tina_voice_taskmaster_approval_ref(
                v_owner, p_conversation_id, d.id
            )
            and (s.bucket_key is null or s.native_pin_verified_at is not null)
    cross join lateral (
        select s.state = 'completed' and s.verification_state = 'verified'
            and s.verified_at is not null
            and nullif(pg_catalog.btrim(s.turn_id), '') is not null
            and nullif(pg_catalog.btrim(s.verification_turn), '') is not null
            and pg_catalog.btrim(s.turn_id) <> pg_catalog.btrim(s.verification_turn)
            and nullif(pg_catalog.btrim(s.verification_result), '') is not null as verified
    ) proof;

    return jsonb_build_object('drafts', v_drafts);
end;
$function$;

commit;
