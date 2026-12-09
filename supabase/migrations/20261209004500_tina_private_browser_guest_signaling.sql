begin;

create extension if not exists pgcrypto with schema extensions;

create table tina_private.tina_browser_guest_invites (
    invite_id uuid primary key,
    room_id uuid not null references public.conversations(id) on delete cascade
        check (room_id = 'da93f4e2-21d9-4044-89fc-a80b279c6a36'),
    owner_id uuid not null references auth.users(id) on delete cascade,
    owner_auth_session text not null,
    guest_id uuid not null references auth.users(id) on delete cascade check (guest_id <> owner_id),
    invite_sha256 bytea check (octet_length(invite_sha256) = 32),
    invite_expires_at timestamptz not null,
    guest_auth_session text,
    join_attempt_id uuid,
    session_id uuid unique,
    session_expires_at timestamptz,
    closed_at timestamptz,
    offer_sha256 bytea,
    answer_sha256 bytea,
    offer_sdp text,
    answer_sdp text,
    check (closed_at is not null or invite_sha256 is not null),
    check (closed_at is null or (invite_sha256 is null and offer_sdp is null and answer_sdp is null)),
    check (
        (session_id is null and guest_auth_session is null and join_attempt_id is null and session_expires_at is null)
        or (session_id is not null and guest_auth_session is not null and join_attempt_id is not null and session_expires_at is not null)
    )
);

create unique index tina_browser_guest_one_open_invite_idx
    on tina_private.tina_browser_guest_invites (room_id) where closed_at is null;
create index tina_browser_guest_owner_idx on tina_private.tina_browser_guest_invites (owner_id);
create index tina_browser_guest_recipient_idx on tina_private.tina_browser_guest_invites (guest_id);

alter table tina_private.tina_browser_guest_invites enable row level security;
revoke all on table tina_private.tina_browser_guest_invites from public, anon, authenticated, service_role;

create function tina_private.tina_browser_guest_pair_is_current(p_owner uuid, p_guest uuid)
returns boolean
language sql
stable
set search_path = ''
as $function$
    select exists (
        select 1
        from public.members guest
        join public.members host on host.conversation_id = guest.conversation_id
        join auth.users guest_account on guest_account.id = guest.user_id
        where guest.conversation_id = '658e2e07-1727-4614-814d-da5e2562b9f5'
            and guest.member = 'Alexandra' and guest.user_id = p_guest
            and not coalesce(guest_account.is_anonymous, false)
            and host.member = 'Woz' and host.user_id = p_owner
    )
$function$;

revoke all on function tina_private.tina_browser_guest_pair_is_current(uuid, uuid)
from public, anon, authenticated, service_role;

-- The owner generates 32 cryptographically random bytes and keeps the encoded token in the browser.
-- This endpoint receives only its lowercase hex SHA-256 digest. It never transmits a link or contacts anyone.
create function public.gm_tina_guest_invite_create(p_invite_id uuid, p_token_sha256 text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_room constant uuid := 'da93f4e2-21d9-4044-89fc-a80b279c6a36';
    v_user uuid := auth.uid();
    v_auth_session text := auth.jwt() ->> 'session_id';
    v_household constant uuid := '658e2e07-1727-4614-814d-da5e2562b9f5';
    v_guest uuid;
    v_invite tina_private.tina_browser_guest_invites%rowtype;
begin
    if v_user is null or nullif(v_auth_session, '') is null
        or not tina_private.ryan_room_owner()
        or not exists (
            select 1 from public.members m
            where m.conversation_id = v_room and m.user_id = v_user and m.member = 'Woz'
        ) then
        raise insufficient_privilege using message = 'Guest invitation unavailable.';
    end if;
    -- Resolve the consented roster identity server-side. Browsers never receive a
    -- directory of contacts or a way to substitute a different account.
    select m.user_id into v_guest
    from public.members m
    join auth.users u on u.id = m.user_id
    where m.conversation_id = v_household and m.member = 'Alexandra'
        and not coalesce(u.is_anonymous, false)
        and exists (select 1 from public.members w where w.conversation_id = v_household
            and w.member = 'Woz' and w.user_id = v_user)
    group by m.user_id
    having (select count(distinct candidate.user_id) from public.members candidate
        where candidate.conversation_id = v_household and candidate.member = 'Alexandra') = 1;
    if p_invite_id is null or v_guest is null or v_guest = v_user
        or p_token_sha256 is null or p_token_sha256 !~ '^[0-9a-f]{64}$' then
        raise invalid_parameter_value using message = 'Invalid guest invitation.';
    end if;

    -- Serialize create and accept for the one fixed face room.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tina-browser-guest:' || v_room::text, 0));
    select * into v_invite
    from tina_private.tina_browser_guest_invites where invite_id = p_invite_id for update;
    if found then
        if v_invite.owner_id <> v_user or v_invite.owner_auth_session <> v_auth_session
            or v_invite.guest_id <> v_guest or v_invite.closed_at is not null
            or v_invite.invite_sha256 <> pg_catalog.decode(p_token_sha256, 'hex') then
            raise insufficient_privilege using message = 'Guest invitation unavailable.';
        end if;
        return jsonb_build_object(
            'invite_id', v_invite.invite_id,
            'state', case
                when v_invite.session_expires_at > clock_timestamp() then 'accepted'
                when v_invite.session_id is not null or v_invite.invite_expires_at <= clock_timestamp() then 'expired'
                else 'pending'
            end,
            'expires_at', coalesce(v_invite.session_expires_at, v_invite.invite_expires_at)
        );
    end if;

    update tina_private.tina_browser_guest_invites
    set closed_at = clock_timestamp(), invite_sha256 = null, offer_sha256 = null, answer_sha256 = null,
        offer_sdp = null, answer_sdp = null
    where room_id = v_room and closed_at is null
        and (
            coalesce(session_expires_at, invite_expires_at) <= clock_timestamp()
            or (session_id is null and owner_id = v_user)
        );
    if exists (
        select 1 from tina_private.tina_browser_guest_invites where room_id = v_room and closed_at is null
    ) then
        raise object_not_in_prerequisite_state using message = 'A guest invitation or session is already active.';
    end if;

    insert into tina_private.tina_browser_guest_invites (
        invite_id, room_id, owner_id, owner_auth_session, guest_id, invite_sha256, invite_expires_at
    ) values (
        p_invite_id, v_room, v_user, v_auth_session, v_guest,
        pg_catalog.decode(p_token_sha256, 'hex'), clock_timestamp() + interval '15 minutes'
    )
    returning * into v_invite;

    return jsonb_build_object(
        'invite_id', v_invite.invite_id, 'state', 'pending', 'expires_at', v_invite.invite_expires_at
    );
end;
$function$;

create function public.gm_tina_guest_invite_accept(
    p_invite_id uuid, p_token text, p_join_attempt_id uuid, p_audio_consent boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_room constant uuid := 'da93f4e2-21d9-4044-89fc-a80b279c6a36';
    v_user uuid := auth.uid();
    v_auth_session text := auth.jwt() ->> 'session_id';
    v_invite tina_private.tina_browser_guest_invites%rowtype;
begin
    if v_user is null or nullif(v_auth_session, '') is null
        or (auth.jwt() ->> 'is_anonymous') = 'true' then
        raise insufficient_privilege using message = 'Guest invitation unavailable.';
    end if;
    if p_audio_consent is distinct from true or p_join_attempt_id is null
        or p_token is null or p_token !~ '^[0-9a-f]{64}$' then
        raise invalid_parameter_value using message = 'Explicit guest audio consent and an invitation are required.';
    end if;

    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tina-browser-guest:' || v_room::text, 0));
    select * into v_invite
    from tina_private.tina_browser_guest_invites
    where invite_id = p_invite_id and room_id = v_room and guest_id = v_user
        and closed_at is null and invite_sha256 = extensions.digest(p_token, 'sha256')
    for update;
    if not found or v_invite.invite_expires_at <= clock_timestamp()
        or not tina_private.tina_browser_guest_pair_is_current(v_invite.owner_id, v_user)
        or not exists (
        select 1 from public.members m
        where m.conversation_id = v_room and m.user_id = v_invite.owner_id and m.member = 'Woz'
    ) then
        raise insufficient_privilege using message = 'Guest invitation unavailable.';
    end if;

    if v_invite.session_id is not null then
        if v_invite.session_expires_at <= clock_timestamp() or v_invite.guest_auth_session <> v_auth_session
            or v_invite.join_attempt_id <> p_join_attempt_id then
            raise insufficient_privilege using message = 'Guest invitation unavailable.';
        end if;
    else
        update tina_private.tina_browser_guest_invites
        set session_id = pg_catalog.gen_random_uuid(), session_expires_at = clock_timestamp() + interval '90 minutes',
            guest_auth_session = v_auth_session, join_attempt_id = p_join_attempt_id
        where invite_id = v_invite.invite_id returning * into v_invite;
    end if;

    return jsonb_build_object(
        'session_id', v_invite.session_id, 'state', 'accepted', 'expires_at', v_invite.session_expires_at,
        'role', 'guest', 'peer_role', 'owner', 'recording', false
    );
end;
$function$;

-- Owner polling and revocation never expose guest details or the invitation digest.
create function public.gm_tina_guest_invite_status(p_invite_id uuid, p_revoke boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_invite tina_private.tina_browser_guest_invites%rowtype;
    v_state text;
begin
    if auth.uid() is null or not tina_private.ryan_room_owner() then
        raise insufficient_privilege using message = 'Guest invitation unavailable.';
    end if;
    select * into v_invite
    from tina_private.tina_browser_guest_invites
    where invite_id = p_invite_id and owner_id = auth.uid()
        and owner_auth_session = (auth.jwt() ->> 'session_id')
    for update;
    if not found then
        raise insufficient_privilege using message = 'Guest invitation unavailable.';
    end if;

    if v_invite.closed_at is not null then
        v_state := 'closed';
    elsif p_revoke is true or coalesce(v_invite.session_expires_at, v_invite.invite_expires_at) <= clock_timestamp() then
        update tina_private.tina_browser_guest_invites
        set closed_at = clock_timestamp(), invite_sha256 = null, offer_sha256 = null, answer_sha256 = null,
            offer_sdp = null, answer_sdp = null
        where invite_id = p_invite_id;
        v_state := case when p_revoke is true then 'closed' else 'expired' end;
    elsif v_invite.session_id is null then
        v_state := 'pending';
    else
        v_state := 'accepted';
    end if;

    return jsonb_strip_nulls(jsonb_build_object(
        'invite_id', p_invite_id, 'state', v_state,
        'session_id', case when v_state = 'accepted' then v_invite.session_id end,
        'expires_at', coalesce(v_invite.session_expires_at, v_invite.invite_expires_at),
        'role', 'owner', 'peer_role', 'guest', 'recording', false
    ));
end;
$function$;

create function public.gm_tina_guest_signaling(p_session_id uuid, p_operation text, p_sdp text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_user uuid := auth.uid();
    v_auth_session text := auth.jwt() ->> 'session_id';
    v_invite tina_private.tina_browser_guest_invites%rowtype;
    v_role text;
    v_peer_role text;
    v_sdp_digest bytea;
    v_signal jsonb;
begin
    if v_user is null or nullif(v_auth_session, '') is null or (auth.jwt() ->> 'is_anonymous') = 'true' then
        raise insufficient_privilege using message = 'Guest session unavailable.';
    end if;
    if p_session_id is null or p_operation is null or p_operation not in ('read', 'offer', 'answer', 'ack', 'leave')
        or (p_operation not in ('offer', 'answer') and p_sdp is not null) then
        raise invalid_parameter_value using message = 'Invalid guest signaling operation.';
    end if;

    select * into v_invite
    from tina_private.tina_browser_guest_invites
    where session_id = p_session_id and (
        (owner_id = v_user and owner_auth_session = v_auth_session)
        or (guest_id = v_user and guest_auth_session = v_auth_session)
    )
    for update;
    if not found or not exists (
        select 1 from public.members m
        where m.conversation_id = v_invite.room_id and m.user_id = v_invite.owner_id and m.member = 'Woz'
    ) then
        raise insufficient_privilege using message = 'Guest session unavailable.';
    end if;
    if v_user = v_invite.owner_id then
        v_role := 'owner';
        v_peer_role := 'guest';
    else
        v_role := 'guest';
        v_peer_role := 'owner';
    end if;

    if v_invite.closed_at is not null or v_invite.session_expires_at <= clock_timestamp()
        or p_operation = 'leave'
        or not tina_private.tina_browser_guest_pair_is_current(v_invite.owner_id, v_invite.guest_id) then
        if v_invite.closed_at is null then
            update tina_private.tina_browser_guest_invites
            set closed_at = clock_timestamp(), invite_sha256 = null, offer_sha256 = null, answer_sha256 = null,
                offer_sdp = null, answer_sdp = null
            where session_id = p_session_id;
        end if;
        return jsonb_build_object('session_id', p_session_id, 'state', 'closed', 'recording', false);
    end if;

    if p_operation = 'offer' or p_operation = 'answer' then
        if (p_operation = 'offer' and v_role <> 'owner') or (p_operation = 'answer' and v_role <> 'guest') then
            raise insufficient_privilege using message = 'Guest signal direction denied.';
        end if;
        if p_operation = 'answer' and v_invite.offer_sha256 is null then
            raise object_not_in_prerequisite_state using message = 'The guest offer has not arrived.';
        end if;
        if p_sdp is null or octet_length(p_sdp) not between 12 and 32768
            or pg_catalog.split_part(p_sdp, E'\n', 1) not in ('v=0', E'v=0\r')
            or (
                select pg_catalog.array_agg(media[1])
                from pg_catalog.regexp_matches(p_sdp, E'(?:^|\\n)m=([^ \r\n]+)', 'g') m(media)
            ) is distinct from array['audio']::text[] then
            raise invalid_parameter_value using message = 'Only one audio media description is allowed.';
        end if;
        v_sdp_digest := extensions.digest(p_sdp, 'sha256');
        if p_operation = 'offer' then
            if v_invite.offer_sha256 is null then
                update tina_private.tina_browser_guest_invites
                set offer_sha256 = v_sdp_digest, offer_sdp = p_sdp where session_id = p_session_id;
            elsif v_invite.offer_sha256 <> v_sdp_digest then
                raise unique_violation using message = 'The guest offer conflicts with the existing offer.';
            end if;
        elsif v_invite.answer_sha256 is null then
            update tina_private.tina_browser_guest_invites
            set answer_sha256 = v_sdp_digest, answer_sdp = p_sdp where session_id = p_session_id;
        elsif v_invite.answer_sha256 <> v_sdp_digest then
            raise unique_violation using message = 'The guest answer conflicts with the existing answer.';
        end if;
    elsif p_operation = 'ack' then
        if v_role = 'guest' and v_invite.offer_sha256 is not null then
            update tina_private.tina_browser_guest_invites set offer_sdp = null where session_id = p_session_id;
        elsif v_role = 'owner' and v_invite.answer_sha256 is not null then
            update tina_private.tina_browser_guest_invites set answer_sdp = null where session_id = p_session_id;
        else
            raise object_not_in_prerequisite_state using message = 'The peer signal has not arrived.';
        end if;
    elsif v_role = 'owner' and v_invite.answer_sdp is not null then
        v_signal := jsonb_build_object('type', 'answer', 'sdp', v_invite.answer_sdp);
    elsif v_role = 'guest' and v_invite.offer_sdp is not null then
        v_signal := jsonb_build_object('type', 'offer', 'sdp', v_invite.offer_sdp);
    end if;

    return jsonb_build_object(
        'session_id', p_session_id, 'state', 'accepted', 'expires_at', v_invite.session_expires_at,
        'role', v_role, 'peer_role', v_peer_role, 'signal', v_signal, 'recording', false
    );
end;
$function$;

revoke all on function public.gm_tina_guest_invite_create(uuid, text),
    public.gm_tina_guest_invite_accept(uuid, text, uuid, boolean),
    public.gm_tina_guest_invite_status(uuid, boolean),
    public.gm_tina_guest_signaling(uuid, text, text)
from public, anon, service_role;

grant execute on function public.gm_tina_guest_invite_create(uuid, text),
    public.gm_tina_guest_invite_accept(uuid, text, uuid, boolean),
    public.gm_tina_guest_invite_status(uuid, boolean),
    public.gm_tina_guest_signaling(uuid, text, text)
to authenticated;

create function tina_private.clear_expired_browser_guest_signals()
returns void
language sql
set search_path = ''
as $function$
    update tina_private.tina_browser_guest_invites
    set closed_at = clock_timestamp(), invite_sha256 = null, offer_sha256 = null, answer_sha256 = null,
        offer_sdp = null, answer_sdp = null
    where closed_at is null and coalesce(session_expires_at, invite_expires_at) <= clock_timestamp()
$function$;

revoke all on function tina_private.clear_expired_browser_guest_signals()
from public, anon, authenticated, service_role;

do $schedule$
begin
    if to_regprocedure('cron.schedule(text,text,text)') is not null then
        perform cron.schedule(
            'tina-expired-browser-guest-signals',
            '* * * * *',
            'select tina_private.clear_expired_browser_guest_signals()'
        );
    end if;
end;
$schedule$;

commit;
