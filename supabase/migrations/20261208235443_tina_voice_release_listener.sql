begin;

-- Reuse the installed dispatcher credential. An authenticated session, by
-- itself, cannot read this projection. The client cannot supply a job ID,
-- worker, conversation, run or scope.
create function public.gm_tina_voice_release_check_worker_status(p_token text, p_action text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
    v_worker constant uuid := '01a22a02-7512-7f52-8d28-02008cbce0ba';
    v_room constant uuid := 'da93f4e2-21d9-4044-89fc-a80b279c6a36';
    v_result jsonb;
begin
    if p_token is null or pg_catalog.length(p_token) <> 64 or not exists (
        select 1 from tina_private.project_dispatch_config c
        where c.singleton and c.worker_hash = pg_catalog.encode(extensions.digest(p_token, 'sha256'), 'hex')
    ) then
        raise insufficient_privilege using message = 'Invalid worker credential';
    end if;
    if p_action is distinct from 'read' then
        raise invalid_parameter_value using message = 'Unknown release check action';
    end if;

    if not exists (
        select 1 from public.library_books b
        cross join lateral pg_catalog.jsonb_array_elements(b.body::jsonb) e
        where b.id = 89 and e->>'key' = 'bucket-tina-awakens-v5'
            and e->>'plan_status' = 'approved'
            and e->>'proposal_doc_id' = '553'
            and e#>>'{approval,body_md5}' = '6edace2de733c4757ef609ccd70acf37'
            and e#>'{approval,approval_turn_ids}' @> '[9000003267]'::jsonb
    ) then
        return null;
    end if;

    -- A scalar subquery also fails closed if several rows meet the exact
    -- contract. Do not select a fallback from the existing dispatcher queue.
    select (select pg_catalog.jsonb_strip_nulls(jsonb_build_object(
        'assignment_id', s.id::text,
        'resume_retries', case when s.state = 'waiting' and s.turn_id is null
            and s.resume_retries in (0, 1) then s.resume_retries end,
        'state', case
            when s.state = 'waiting' and (s.turn_id is not null
                or s.resume_retries is null or s.resume_retries not in (0, 1)) then 'execution_retry_blocked'
            when s.state <> 'completed' then s.state
            when s.verification_state = 'verified' and s.verified_at is not null
                and nullif(pg_catalog.btrim(s.turn_id), '') is not null
                and nullif(pg_catalog.btrim(s.verification_turn), '') is not null
                and pg_catalog.btrim(s.turn_id) <> pg_catalog.btrim(s.verification_turn)
                and nullif(pg_catalog.btrim(s.verification_result), '') is not null then 'verified'
            when s.verification_state = 'running' then 'verifying'
            when s.verification_state is null and s.verified_at is null
                and nullif(pg_catalog.btrim(s.turn_id), '') is not null then 'awaiting_verification'
            else 'verification_blocked'
        end
    ))
    from tina_private.project_dispatch_run r
    join tina_private.project_dispatch_successor s on s.run_id = r.id
    join tina_private.project_dispatch_manager m
        on m.run_id = r.id and m.layer = s.layer and m.slot = s.slot
    join tina_private.project_dispatch_roster worker on worker.thread_id = s.thread_id
    join tina_private.tina_voice_work_drafts d on d.taskmaster_successor_id = s.id
    where r.id = (select max(id) from tina_private.project_dispatch_run)
        and r.stopped_at is null
        and s.layer = 1 and s.slot = 2 and m.state = 'completed'
        and m.turn_id is not null and s.thread_id = v_worker
        and s.execution_provider = 'codex' and s.approved_at is not null
        and (s.bucket_key is null or s.native_pin_verified_at is not null)
        and d.kind = 'taskmaster' and d.conversation_id = v_room and d.task = s.scope
        and pg_catalog.btrim(d.task) ~* '^(check|verify) the Talk to Tina release[.!?]?$'
        and s.approval_ref = tina_private.tina_voice_taskmaster_approval_ref(d.owner_id, v_room, d.id)
        and exists (
            select 1 from public.members member
            where member.conversation_id = v_room and member.user_id = d.owner_id and member.member = 'Woz'
        )
    ) into v_result;

    return v_result;
end;
$function$;

revoke all on function public.gm_tina_voice_release_check_worker_status(text, text)
    from public, anon, authenticated, service_role;
grant execute on function public.gm_tina_voice_release_check_worker_status(text, text) to anon;

commit;
