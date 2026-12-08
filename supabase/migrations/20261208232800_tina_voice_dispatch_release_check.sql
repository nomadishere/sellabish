begin;

-- The spoken release check is the first v5 assignment with preapproved
-- execution scope. Other drafts still follow the dispatcher approval path.
create function tina_private.tina_voice_dispatch_release_check(
    p_conversation_id uuid,
    p_draft_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_owner uuid := auth.uid();
    v_draft tina_private.tina_voice_work_drafts%rowtype;
    v_worker constant uuid := '01a22a02-7512-7f52-8d28-02008cbce0ba';
    v_run bigint;
    v_successor bigint;
    v_approval text;
begin
    if v_owner is null or not coalesce(tina_private.ryan_room_owner(), false)
        or tina_private.agent_chats() is null then
        raise insufficient_privilege;
    end if;

    -- Serialize with the existing dispatcher, and with retries for this draft.
    perform pg_catalog.pg_advisory_xact_lock(99124711);
    select * into v_draft from tina_private.tina_voice_work_drafts d
    where d.id = p_draft_id and d.conversation_id = p_conversation_id
        and d.owner_id = v_owner and d.kind = 'taskmaster'
        and exists (select 1 from public.members m
                    where m.conversation_id = d.conversation_id and m.user_id = v_owner)
    for update;
    if not found then raise insufficient_privilege; end if;

    if pg_catalog.btrim(v_draft.task) !~* '^(check|verify) the Talk to Tina release[.!?]?$' then
        return jsonb_build_object('state', 'draft');
    end if;
    if v_draft.taskmaster_successor_id is not null then
        return jsonb_build_object('state', 'linked');
    end if;

    -- Bind the automatic path to Justin's saved v5 approval. No caller-supplied
    -- worker, project, prompt, recipient, or credentials enter the dispatcher.
    if not exists (
        select 1 from public.library_books b
        cross join lateral pg_catalog.jsonb_array_elements(b.body::jsonb) e
        where b.id = 89 and e->>'key' = 'bucket-tina-awakens-v5'
            and e->>'plan_status' = 'approved'
            and e->>'proposal_doc_id' = '553'
            and e#>>'{approval,body_md5}' = '6edace2de733c4757ef609ccd70acf37'
            and e#>'{approval,approval_turn_ids}' @> '[9000003267]'::jsonb
    ) then
        return jsonb_build_object('state', 'draft');
    end if;
    select r.id into v_run
    from tina_private.project_dispatch_run r
    where r.id = (select max(id) from tina_private.project_dispatch_run)
        and r.stopped_at is null
        and exists (
            select 1 from tina_private.project_dispatch_manager m
            where m.run_id = r.id and m.layer = 1 and m.slot = 2
                and m.state = 'completed' and m.turn_id is not null
        )
        and exists (
            select 1 from tina_private.project_dispatch_roster a
            where a.thread_id = v_worker
        );
    if v_run is null then
        return jsonb_build_object('state', 'dispatcher_unavailable');
    end if;

    v_approval := tina_private.tina_voice_taskmaster_approval_ref(v_owner, p_conversation_id, p_draft_id);
    -- A single real read-only release check per pass. Reopening the room or
    -- repeating the phrase must never create extra worker turns.
    select s.id into v_successor from tina_private.project_dispatch_successor s
    where s.run_id = v_run and s.layer = 1 and s.slot = 2 and s.thread_id = v_worker
        and pg_catalog.btrim(s.scope) ~* '^(check|verify) the Talk to Tina release[.!?]?$'
    order by s.id desc limit 1;
    if v_successor is not null then
        return jsonb_build_object('state', 'already_registered');
    end if;

    perform public.gm_project_successors(v_run, 1::smallint, 2, v_worker, v_draft.task, v_approval);
    select s.id into strict v_successor from tina_private.project_dispatch_successor s
    where s.run_id = v_run and s.layer = 1 and s.slot = 2 and s.thread_id = v_worker
        and s.scope = v_draft.task and s.approval_ref = v_approval;
    perform tina_private.tina_voice_taskmaster_link(p_conversation_id, p_draft_id, v_successor);

    return jsonb_build_object('state', 'linked', 'successor_id', v_successor::text);
end;
$function$;

create function public.gm_tina_voice_dispatch_release_check(
    p_conversation_id uuid,
    p_draft_id uuid
)
returns jsonb
language sql
security invoker
set search_path to ''
as $function$
    select tina_private.tina_voice_dispatch_release_check(p_conversation_id, p_draft_id);
$function$;

revoke all on function tina_private.tina_voice_dispatch_release_check(uuid, uuid),
    public.gm_tina_voice_dispatch_release_check(uuid, uuid)
    from public, anon, authenticated, service_role;
grant execute on function tina_private.tina_voice_dispatch_release_check(uuid, uuid),
    public.gm_tina_voice_dispatch_release_check(uuid, uuid)
    to authenticated;

commit;
