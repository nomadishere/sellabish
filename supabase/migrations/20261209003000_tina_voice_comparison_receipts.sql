begin;

-- Comparison receipts use the existing private owner read and exact draft-to-successor join.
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
            'comparison_worker', case when pg_catalog.starts_with(d.task, 'tina-compare-v1 ')
                then s.thread_id end,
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
