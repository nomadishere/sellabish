begin;

-- One owner-private editing draft per pinned Creative Room summary. The shared source
-- and version-linked media remain in their existing tables.
create table tina_private.tina_point_edits (
    owner_id uuid not null,
    conversation_id uuid not null,
    id uuid not null,
    source_id integer not null,
    round_no integer not null,
    version_no integer not null,
    board_version text,
    source_sha text not null,
    start_at integer not null check (start_at >= 0),
    span integer not null check (span between 1 and 1200),
    revision integer not null default 0 check (revision between 0 and 2),
    replacement text,
    apply_sha text,
    undo_sha text,
    primary key (owner_id, conversation_id, id),
    check ((revision = 0 and replacement is null and apply_sha is null and undo_sha is null)
      or (revision = 1 and replacement is not null and apply_sha is not null and undo_sha is null)
      or (revision = 2 and replacement is not null and apply_sha is not null and undo_sha is not null))
);
alter table tina_private.tina_point_edits enable row level security;
revoke all on tina_private.tina_point_edits from public, anon, authenticated, service_role;

create function tina_private.room_point_edit(
    p_conversation_id uuid, p_id uuid, p_action text, p_pin jsonb, p_revision integer,
    p_replacement text, p_preview_sha text
) returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_owner uuid := auth.uid();
    v_draft tina_private.tina_point_edits%rowtype;
    v_source mini.creative_board_rounds%rowtype;
    v_result jsonb;
    v_before text;
    v_after text;
    v_excerpt text;
    v_hash text;
    v_undo boolean;
begin
    if v_owner is null
      or p_conversation_id is distinct from 'da93f4e2-21d9-4044-89fc-a80b279c6a36'::uuid
      or not coalesce(tina_private.ryan_room_owner(), false)
      or not exists (select 1 from public.members m where m.conversation_id = p_conversation_id
        and m.user_id = v_owner and m.member = 'Woz') then
        raise insufficient_privilege;
    end if;
    if p_id is null or p_action is null or p_action not in ('pin','read','preview_apply','apply','preview_undo','undo')
      or ((p_action = 'pin') is distinct from (p_pin is not null))
      or ((p_action in ('apply','undo')) is distinct from (p_preview_sha is not null))
      or (p_action in ('apply','preview_apply') and (p_replacement is null
        or char_length(p_replacement) not between 1 and 1200 or p_replacement !~ '[^[:space:]]'))
      or (p_action not in ('apply','preview_apply') and p_replacement is not null) then
        raise invalid_parameter_value;
    end if;

    if p_action = 'pin' then
        if jsonb_typeof(p_pin) <> 'object' or ((p_pin->>'source_sha') ~ '^[a-f0-9]{64}$') is not true then
            raise invalid_parameter_value;
        end if;
        select r.* into v_source from mini.creative_board_rounds r
        where r.board_name = 'HB mission and marks' and r.round_no = (p_pin->>'round')::integer
        order by r.version_no desc nulls last, r.id desc limit 1;
        if not found or v_source.id is distinct from (p_pin->>'row')::integer
          or v_source.version_no is distinct from (p_pin->>'version')::integer
          or v_source.board_version is distinct from (p_pin->>'board_version')
          or encode(extensions.digest(v_source.summary,'sha256'),'hex') is distinct from (p_pin->>'source_sha') then
            return jsonb_build_object('id',p_id,'state','stale');
        end if;
        v_excerpt := substr(v_source.summary, (p_pin->>'start')::integer + 1, (p_pin->>'span')::integer);
        if char_length(v_excerpt) is distinct from (p_pin->>'span')::integer
          or (v_excerpt ~ '[^[:space:]]') is not true then
            raise invalid_parameter_value;
        end if;
        insert into tina_private.tina_point_edits
            (owner_id,conversation_id,id,source_id,round_no,version_no,board_version,source_sha,start_at,span)
        values (v_owner,p_conversation_id,p_id,v_source.id,v_source.round_no,v_source.version_no,
            v_source.board_version,p_pin->>'source_sha',(p_pin->>'start')::integer,(p_pin->>'span')::integer)
        on conflict do nothing;
        select d.* into strict v_draft from tina_private.tina_point_edits d
        where d.owner_id=v_owner and d.conversation_id=p_conversation_id and d.id=p_id;
        if v_draft.source_id is distinct from v_source.id or v_draft.start_at is distinct from (p_pin->>'start')::integer
          or v_draft.span is distinct from (p_pin->>'span')::integer or v_draft.source_sha is distinct from p_pin->>'source_sha' then
            raise unique_violation;
        end if;
    elsif p_action in ('apply','undo') then
        select d.* into v_draft from tina_private.tina_point_edits d
        where d.owner_id=v_owner and d.conversation_id=p_conversation_id and d.id=p_id for update;
    else
        select d.* into v_draft from tina_private.tina_point_edits d
        where d.owner_id=v_owner and d.conversation_id=p_conversation_id and d.id=p_id;
    end if;

    if not found then return jsonb_build_object('id',p_id,'state','missing'); end if;
    if p_action <> 'pin' then
        select r.* into v_source from mini.creative_board_rounds r
        where r.board_name = 'HB mission and marks' and r.round_no = v_draft.round_no
        order by r.version_no desc nulls last, r.id desc limit 1;
        if not found or v_source.id is distinct from v_draft.source_id
          or v_source.version_no is distinct from v_draft.version_no or v_source.board_version is distinct from v_draft.board_version
          or encode(extensions.digest(v_source.summary,'sha256'),'hex') is distinct from v_draft.source_sha then
            return jsonb_build_object('id',p_id,'state','stale');
        end if;
    end if;

    v_excerpt := substr(v_source.summary, v_draft.start_at + 1, v_draft.span);
    v_result := jsonb_build_object('id',p_id,'state','ready','round',v_draft.round_no,
        'row',v_draft.source_id,'version',v_draft.version_no,'board_version',v_draft.board_version,
        'start',v_draft.start_at,'span',v_draft.span,'source_sha',v_draft.source_sha,'excerpt',v_excerpt);

    if p_action not in ('pin','read') then
        v_undo := p_action in ('preview_undo','undo');
        if (p_action = 'apply' and v_draft.revision = 1 and p_revision = 0
            and p_preview_sha = v_draft.apply_sha and p_replacement = v_draft.replacement)
          or (p_action = 'undo' and v_draft.revision = 2 and p_revision = 1 and p_preview_sha = v_draft.undo_sha) then
            return v_result || jsonb_build_object('revision',v_draft.revision,
                'selected_text',case when v_undo then v_excerpt else v_draft.replacement end);
        end if;
        if p_revision is distinct from v_draft.revision or v_draft.revision <> (case when v_undo then 1 else 0 end) then
            return jsonb_build_object('id',p_id,'state','stale');
        end if;
        v_before := case when v_undo then v_draft.replacement else v_excerpt end;
        v_after := case when v_undo then v_excerpt else p_replacement end;
        if v_before = v_after then raise invalid_parameter_value; end if;
        v_hash := encode(extensions.digest(
            jsonb_build_array(v_owner,p_conversation_id,v_result,v_draft.revision,v_undo,v_before,v_after)::text,
            'sha256'),'hex');
        if p_action in ('preview_apply','preview_undo') then
            return v_result || jsonb_build_object('revision',v_draft.revision,'state','preview',
                'before',v_before,'after',v_after,'preview_sha',v_hash,'operation',case when v_undo then 'undo' else 'apply' end);
        end if;
        if p_preview_sha is distinct from v_hash then raise invalid_parameter_value; end if;
        update tina_private.tina_point_edits d
        set revision = d.revision + 1, replacement = case when v_undo then d.replacement else p_replacement end,
            apply_sha = case when v_undo then d.apply_sha else v_hash end, undo_sha = case when v_undo then v_hash end
        where d.owner_id=v_owner and d.conversation_id=p_conversation_id and d.id=p_id
        returning d.* into v_draft;
    end if;
    return v_result || jsonb_build_object('revision',v_draft.revision,
        'selected_text',case when v_draft.revision = 1 then v_draft.replacement else v_excerpt end);
end;
$function$;

create function public.gm_tina_room_point_edit(
    p_conversation_id uuid, p_id uuid, p_action text, p_pin jsonb default null, p_revision integer default null,
    p_replacement text default null, p_preview_sha text default null
) returns jsonb language sql security invoker set search_path to ''
as $function$
    select tina_private.room_point_edit(p_conversation_id,p_id,p_action,p_pin,p_revision,p_replacement,p_preview_sha)
$function$;
revoke all on function tina_private.room_point_edit(uuid,uuid,text,jsonb,integer,text,text),
    public.gm_tina_room_point_edit(uuid,uuid,text,jsonb,integer,text,text) from public, anon, authenticated, service_role;
grant execute on function tina_private.room_point_edit(uuid,uuid,text,jsonb,integer,text,text),
    public.gm_tina_room_point_edit(uuid,uuid,text,jsonb,integer,text,text) to authenticated;

commit;
