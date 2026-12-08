create table tina_private.tina_voice_work_drafts (
    id uuid primary key default pg_catalog.gen_random_uuid(),
    owner_id uuid not null references auth.users(id) on delete cascade,
    conversation_id uuid not null references public.conversations(id) on delete cascade,
    request_id uuid not null,
    kind text not null check (kind in ('taskmaster', 'self_edit')),
    task text not null check (char_length(task) between 1 and 2000),
    state text not null default 'draft' check (state = 'draft'),
    created_at timestamptz not null default now(),
    unique (owner_id, conversation_id, request_id)
);

create index tina_voice_work_drafts_recent_idx on tina_private.tina_voice_work_drafts
    (owner_id, conversation_id, created_at desc, id desc);

alter table tina_private.tina_voice_work_drafts enable row level security;
revoke all on table tina_private.tina_voice_work_drafts from public, anon, authenticated, service_role;

create function public.gm_tina_voice_save_work_draft(
    p_conversation_id uuid,
    p_request_id uuid,
    p_kind text,
    p_task text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_owner uuid := auth.uid();
    v_task text;
    v_draft tina_private.tina_voice_work_drafts%rowtype;
begin
    if v_owner is null or not coalesce(tina_private.ryan_room_owner(), false) or not exists (
        select 1 from public.members m
        where m.conversation_id = p_conversation_id and m.user_id = v_owner
    ) then
        raise insufficient_privilege;
    end if;

    v_task := regexp_replace(p_task, '^[[:space:]]+|[[:space:]]+$', '', 'g');
    if p_request_id is null or p_kind is null or p_kind not in ('taskmaster', 'self_edit')
        or v_task is null or char_length(v_task) not between 1 and 2000 then
        raise invalid_parameter_value;
    end if;

    insert into tina_private.tina_voice_work_drafts (owner_id, conversation_id, request_id, kind, task)
    values (v_owner, p_conversation_id, p_request_id, p_kind, v_task)
    on conflict (owner_id, conversation_id, request_id) do nothing
    returning * into v_draft;

    if not found then
        select d.* into strict v_draft from tina_private.tina_voice_work_drafts d
        where d.owner_id = v_owner and d.conversation_id = p_conversation_id and d.request_id = p_request_id;
        if v_draft.kind <> p_kind or v_draft.task <> v_task then
            raise unique_violation using message = 'Work draft request ID already belongs to a different draft.';
        end if;
    end if;

    return jsonb_build_object('id', v_draft.id, 'state', v_draft.state);
end;
$function$;

create function public.gm_tina_voice_work_drafts(p_conversation_id uuid)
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
    ) order by d.created_at desc, d.id desc), '[]'::jsonb)
    into v_drafts
    from (
        select id, request_id, kind, task, state, created_at
        from tina_private.tina_voice_work_drafts
        where owner_id = v_owner and conversation_id = p_conversation_id
        order by created_at desc, id desc
        limit 12
    ) d;

    return jsonb_build_object('drafts', v_drafts);
end;
$function$;

revoke all on function public.gm_tina_voice_save_work_draft(uuid, uuid, text, text) from public, anon, service_role;
revoke all on function public.gm_tina_voice_work_drafts(uuid) from public, anon, service_role;
grant execute on function public.gm_tina_voice_save_work_draft(uuid, uuid, text, text) to authenticated;
grant execute on function public.gm_tina_voice_work_drafts(uuid) to authenticated;
