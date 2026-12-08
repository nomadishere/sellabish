begin;

create extension if not exists pgcrypto with schema extensions;

-- Seed or rotate the singleton as a database administrator using only the SHA-256 digest.
-- The worker holds the random token. An empty table disables worker access.
create table tina_private.tina_voice_codex_worker_config (
    singleton boolean primary key default true check (singleton),
    token_sha256 bytea not null check (octet_length(token_sha256) = 32)
);

create table tina_private.tina_voice_codex_requests (
    request_id uuid primary key,
    owner_id uuid not null references auth.users(id) on delete cascade,
    session_id uuid not null,
    body text not null check (char_length(body) between 1 and 2000 and body ~ '[^[:space:]]'),
    context text not null check (char_length(context) <= 750),
    state text not null check (state in ('pending', 'claimed', 'replied', 'failed', 'quiet', 'hold')),
    created_at timestamptz not null default clock_timestamp(),
    claim_id uuid unique,
    reply text check (char_length(reply) between 1 and 8000 and reply ~ '[^[:space:]]'),
    error text check (error in (
        'local_codex_failed', 'local_codex_unavailable', 'local_codex_interrupted',
        'local_codex_timed_out', 'local_codex_empty_reply', 'usage_unavailable'
    )),
    check (
        (state in ('pending', 'quiet', 'hold') and claim_id is null and reply is null and error is null)
        or (state = 'claimed' and claim_id is not null and reply is null and error is null)
        or (state = 'replied' and claim_id is not null and reply is not null and error is null)
        or (state = 'failed' and claim_id is not null and reply is null and error is not null)
    )
);

create index tina_voice_codex_pending_idx on tina_private.tina_voice_codex_requests
    (created_at, request_id) where state = 'pending';

alter table tina_private.tina_voice_codex_worker_config enable row level security;
alter table tina_private.tina_voice_codex_requests enable row level security;
revoke all on table tina_private.tina_voice_codex_worker_config, tina_private.tina_voice_codex_requests
    from public, anon, authenticated, service_role;

create function public.gm_tina_voice_codex_enqueue(
    p_session uuid, p_request uuid, p_message text, p_context text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_owner uuid := auth.uid();
    v_room constant uuid := 'da93f4e2-21d9-4044-89fc-a80b279c6a36';
    v_request tina_private.tina_voice_codex_requests%rowtype;
    v_action text;
    v_state text;
begin
    -- The existing owner check requires Woz membership in the fixed face conversation.
    if v_owner is null or not coalesce(tina_private.ryan_room_owner(), false) then
        raise insufficient_privilege using message = 'Codex voice requests are unavailable.';
    end if;
    if p_session is null or p_request is null or p_message is null
        or char_length(p_message) not between 1 and 2000 or p_message !~ '[^[:space:]]'
        or p_context is null or char_length(p_context) > 750 then
        raise invalid_parameter_value using message = 'Invalid Codex voice request.';
    end if;

    -- Serialize retries before the named-wake function may change silence state.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tina_codex_request:' || p_request::text, 0));
    select q.* into v_request
    from tina_private.tina_voice_codex_requests q where q.request_id = p_request;
    if found then
        if v_request.owner_id <> v_owner or v_request.session_id <> p_session
            or v_request.body <> p_message or v_request.context <> p_context then
            raise unique_violation using message = 'Codex request ID is already in use.';
        end if;
        return jsonb_strip_nulls(jsonb_build_object(
            'request_id', v_request.request_id, 'state', v_request.state,
            'reply', v_request.reply, 'error', v_request.error
        ));
    end if;

    v_action := public.gm_tina_named_wake(
        v_room, 'voice:codex:' || p_session::text, 'Codex',
        'Hey Codex, ' || regexp_replace(p_message, '^[[:space:]]+|[[:space:]]+$', '', 'g'), true
    );
    case v_action
        when 'reply' then v_state := 'pending';
        when 'quiet' then v_state := 'quiet';
        when 'hold' then v_state := 'hold';
        else raise insufficient_privilege using message = 'Codex voice request was not admitted.';
    end case;

    -- Quiet and hold are terminal receipts and never appear in the worker's pending index.
    insert into tina_private.tina_voice_codex_requests (request_id, owner_id, session_id, body, context, state)
    values (p_request, v_owner, p_session, p_message, p_context, v_state);
    return jsonb_build_object('request_id', p_request, 'state', v_state);
end;
$function$;

create function public.gm_tina_voice_codex_status(p_session uuid, p_request uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
    v_owner uuid := auth.uid();
    v_status jsonb;
begin
    if v_owner is null or not coalesce(tina_private.ryan_room_owner(), false) then
        raise insufficient_privilege using message = 'Codex voice requests are unavailable.';
    end if;
    if p_session is null or p_request is null then
        raise invalid_parameter_value using message = 'Invalid Codex voice request.';
    end if;

    select jsonb_strip_nulls(jsonb_build_object(
        'request_id', q.request_id, 'state', q.state, 'reply', q.reply, 'error', q.error
    )) into v_status
    from tina_private.tina_voice_codex_requests q
    where q.request_id = p_request and q.owner_id = v_owner and q.session_id = p_session;
    return v_status;
end;
$function$;

create function public.gm_tina_voice_codex_worker(
    p_token text, p_action text, p_request uuid default null, p_claim uuid default null,
    p_reply text default null, p_error text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
    v_request tina_private.tina_voice_codex_requests%rowtype;
begin
    if p_token is null or char_length(p_token) not between 43 and 128 or p_token !~ '^[A-Za-z0-9_-]+$'
        or not exists (
            select 1 from tina_private.tina_voice_codex_worker_config c
            where c.singleton and c.token_sha256 = extensions.digest(p_token, 'sha256')
        ) then
        raise insufficient_privilege using message = 'Codex voice worker is unavailable.';
    end if;

    case p_action
        when 'probe' then
            return jsonb_build_object('ready', true);
        when 'claim' then
            if p_claim is null or p_reply is not null or p_error is not null then
                raise invalid_parameter_value using message = 'Invalid Codex claim.';
            end if;
            -- The caller supplies the claim UUID before the first attempt. Read a prior claim
            -- first so an ambiguous network retry cannot claim another request.
            perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('tina_codex_claim:' || p_claim::text, 0));
            select q.* into v_request
            from tina_private.tina_voice_codex_requests q where q.claim_id = p_claim
            for update;
            if found then
                if p_request is not null and p_request <> v_request.request_id then
                    raise unique_violation using message = 'Codex claim ID is already in use.';
                end if;
                if v_request.state <> 'claimed' then
                    return null;
                end if;
            else
                select q.* into v_request
                from tina_private.tina_voice_codex_requests q
                where q.state = 'pending' and (p_request is null or q.request_id = p_request)
                order by q.created_at, q.request_id
                limit 1 for update skip locked;
                if not found then
                    return null;
                end if;
                update tina_private.tina_voice_codex_requests q
                set state = 'claimed', claim_id = p_claim
                where q.request_id = v_request.request_id;
            end if;
            return jsonb_build_object(
                'request_id', v_request.request_id, 'claim_id', p_claim,
                'body', v_request.body, 'context', v_request.context
            );
        when 'finish' then
            if p_request is null or p_claim is null or (p_reply is null) = (p_error is null)
                or (p_reply is not null and (char_length(p_reply) not between 1 and 8000 or p_reply !~ '[^[:space:]]'))
                or (p_error is not null and p_error not in (
                    'local_codex_failed', 'local_codex_unavailable', 'local_codex_interrupted',
                    'local_codex_timed_out', 'local_codex_empty_reply', 'usage_unavailable'
                )) then
                raise invalid_parameter_value using message = 'Invalid Codex result.';
            end if;

            select q.* into v_request
            from tina_private.tina_voice_codex_requests q
            where q.request_id = p_request and q.claim_id = p_claim for update;
            if not found then
                raise invalid_parameter_value using message = 'Unknown Codex claim.';
            end if;
            if v_request.state = 'claimed' then
                update tina_private.tina_voice_codex_requests q
                set state = case when p_reply is not null then 'replied' else 'failed' end,
                    reply = p_reply, error = p_error
                where q.request_id = p_request returning q.* into v_request;
            elsif v_request.reply is distinct from p_reply or v_request.error is distinct from p_error then
                raise unique_violation using message = 'Codex claim already has a different result.';
            end if;

            return jsonb_strip_nulls(jsonb_build_object(
                'request_id', v_request.request_id, 'state', v_request.state,
                'reply', v_request.reply, 'error', v_request.error
            ));
        else
            raise invalid_parameter_value using message = 'Invalid Codex worker action.';
    end case;
end;
$function$;

revoke all on function public.gm_tina_voice_codex_enqueue(uuid, uuid, text, text),
    public.gm_tina_voice_codex_status(uuid, uuid),
    public.gm_tina_voice_codex_worker(text, text, uuid, uuid, text, text)
    from public, anon, authenticated, service_role;
grant execute on function public.gm_tina_voice_codex_enqueue(uuid, uuid, text, text),
    public.gm_tina_voice_codex_status(uuid, uuid) to authenticated;
grant execute on function public.gm_tina_voice_codex_worker(text, text, uuid, uuid, text, text) to anon, authenticated;

commit;
