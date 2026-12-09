begin;

-- One temporary owner-only frame for Talk to Tina. No transcript or model access.
create table tina_private.tina_room_screen_snapshots (
    owner_id uuid not null,
    conversation_id uuid not null,
    revision bigint not null default 0,
    snapshot_id uuid,
    jpeg bytea,
    expires_at timestamptz,
    primary key (owner_id, conversation_id)
);
alter table tina_private.tina_room_screen_snapshots enable row level security;
revoke all on tina_private.tina_room_screen_snapshots from public, anon, authenticated, service_role;

create function tina_private.room_screen_snapshot(
    p_conversation_id uuid, p_action text, p_expected_revision bigint, p_snapshot_id uuid, p_jpeg text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
    v_owner uuid := auth.uid();
    v_state tina_private.tina_room_screen_snapshots%rowtype;
    v_image bytea;
    v_at timestamptz;
    v_ttl_ms integer := 0;
    v_result text := 'ok';
begin
    if p_conversation_id is distinct from 'da93f4e2-21d9-4044-89fc-a80b279c6a36'::uuid
        or v_owner is null or not coalesce(tina_private.ryan_room_owner(), false)
        or not exists (
            select 1 from public.members m
            where m.conversation_id = p_conversation_id and m.user_id = v_owner and m.member = 'Woz'
        ) then raise insufficient_privilege;
    end if;
    if p_action is null or p_action not in ('status', 'read', 'send', 'revoke')
        or (p_action in ('send', 'revoke') and (p_snapshot_id is null or p_expected_revision is null or p_expected_revision < 0))
        or (p_action = 'send' and (p_jpeg is null or char_length(p_jpeg) not between 8 and 349528))
        or (p_action <> 'send' and p_jpeg is not null) then
        raise invalid_parameter_value;
    end if;
    if p_action = 'send' then
        v_image := pg_catalog.decode(p_jpeg, 'base64');
        if octet_length(v_image) not between 4 and 262144
            or pg_catalog.get_byte(v_image, 0) <> 255 or pg_catalog.get_byte(v_image, 1) <> 216
            or pg_catalog.get_byte(v_image, octet_length(v_image) - 2) <> 255
            or pg_catalog.get_byte(v_image, octet_length(v_image) - 1) <> 217 then
            raise invalid_parameter_value;
        end if;
    end if;
    if p_action in ('send', 'revoke') then
        insert into tina_private.tina_room_screen_snapshots(owner_id, conversation_id)
        values (v_owner, p_conversation_id) on conflict do nothing;
        select s.* into v_state from tina_private.tina_room_screen_snapshots s
        where s.owner_id = v_owner and s.conversation_id = p_conversation_id for update;
    else
        select s.* into v_state from tina_private.tina_room_screen_snapshots s
        where s.owner_id = v_owner and s.conversation_id = p_conversation_id;
    end if;
    v_at := pg_catalog.clock_timestamp();

    if p_action = 'send' then
        if v_state.snapshot_id = p_snapshot_id and v_state.expires_at > v_at then
            if v_state.jpeg is distinct from v_image then raise invalid_parameter_value; end if;
        elsif v_state.revision <> p_expected_revision then
            v_result := 'stale';
        else
            update tina_private.tina_room_screen_snapshots
            set revision = revision + 1, snapshot_id = p_snapshot_id, jpeg = v_image, expires_at = v_at + interval '5 minutes'
            where owner_id = v_owner and conversation_id = p_conversation_id
            returning * into v_state;
        end if;
    elsif p_action = 'revoke' then
        if v_state.snapshot_id = p_snapshot_id then
            update tina_private.tina_room_screen_snapshots
            set revision = revision + 1, snapshot_id = null, jpeg = null, expires_at = null
            where owner_id = v_owner and conversation_id = p_conversation_id
            returning * into v_state;
        elsif v_state.revision = p_expected_revision then
            -- Cancel a send that has not reached the server yet without touching another live frame.
            update tina_private.tina_room_screen_snapshots
            set revision = revision + 1
            where owner_id = v_owner and conversation_id = p_conversation_id
            returning * into v_state;
        end if;
    elsif v_state.expires_at <= v_at then
        -- Compare the old version so cleanup cannot erase a concurrent replacement.
        update tina_private.tina_room_screen_snapshots
        set snapshot_id = null, jpeg = null, expires_at = null
        where owner_id = v_owner and conversation_id = p_conversation_id and revision = v_state.revision
            and expires_at <= v_at;
    end if;

    if v_state.expires_at > v_at then
        v_ttl_ms := greatest(0, floor(extract(epoch from v_state.expires_at - v_at) * 1000)::integer);
    end if;
    return jsonb_build_object(
        'result', v_result, 'revision', coalesce(v_state.revision, 0),
        'snapshot_id', case when v_ttl_ms > 0 then v_state.snapshot_id end, 'ttl_ms', v_ttl_ms,
        'jpeg', case when p_action = 'read' and v_ttl_ms > 0 then replace(pg_catalog.encode(v_state.jpeg, 'base64'), chr(10), '') end
    );
end;
$function$;

create function public.gm_tina_room_screen_snapshot(
    p_conversation_id uuid, p_action text, p_expected_revision bigint default null,
    p_snapshot_id uuid default null, p_jpeg text default null
)
returns jsonb
language sql
security invoker
set search_path to ''
as $function$
    select tina_private.room_screen_snapshot(p_conversation_id, p_action, p_expected_revision, p_snapshot_id, p_jpeg)
$function$;

revoke all on function tina_private.room_screen_snapshot(uuid, text, bigint, uuid, text),
    public.gm_tina_room_screen_snapshot(uuid, text, bigint, uuid, text)
    from public, anon, authenticated, service_role;
grant execute on function tina_private.room_screen_snapshot(uuid, text, bigint, uuid, text),
    public.gm_tina_room_screen_snapshot(uuid, text, bigint, uuid, text) to authenticated;

-- Clear expired image bytes even when both browsers have closed.
select cron.schedule('tina-expired-screen-snapshots', '* * * * *', $cleanup$
    update tina_private.tina_room_screen_snapshots
    set snapshot_id = null, jpeg = null, expires_at = null
    where expires_at <= statement_timestamp()
$cleanup$);

commit;
