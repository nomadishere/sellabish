-- Staged only. No worker is attached until both destinations are verified.
create schema if not exists tina_private;

create table tina_private.ryan_room_messages (
  id bigint generated always as identity primary key,
  client_id uuid unique,
  author text not null,
  recipient text not null,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  reply_to bigint references tina_private.ryan_room_messages(id),
  created_at timestamptz not null default now(),
  unique (reply_to, author),
  check (
    (author = 'justin' and recipient in ('codex-ryan','my-ryan','both') and client_id is not null and reply_to is null)
    or
    (author in ('codex-ryan','my-ryan') and recipient = 'justin' and client_id is null and reply_to is not null)
  )
);
alter table tina_private.ryan_room_messages enable row level security;
revoke all on tina_private.ryan_room_messages from public, anon, authenticated;

create function tina_private.ryan_room_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.members
    where conversation_id = 'da93f4e2-21d9-4044-89fc-a80b279c6a36'
      and member = 'Woz' and user_id = auth.uid()
  )
$$;
revoke all on function tina_private.ryan_room_owner() from public, anon, authenticated;

create function public.gm_ryan_room_read(p_after bigint default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not tina_private.ryan_room_owner() then
    raise insufficient_privilege using message = 'Room unavailable';
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(m) order by m.id::bigint),'[]'::jsonb)
    from (select id::text as id, author, recipient, body, reply_to::text, created_at
      from tina_private.ryan_room_messages where id > p_after order by id limit 100) m);
end $$;

create function public.gm_ryan_room_post(p_client_id uuid, p_recipient text, p_body text) returns text
language plpgsql security definer set search_path = '' as $$
declare previous tina_private.ryan_room_messages; new_id bigint;
begin
  if not tina_private.ryan_room_owner() then
    raise insufficient_privilege using message = 'Room unavailable';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(195594,1);
  select * into previous from tina_private.ryan_room_messages where client_id=p_client_id;
  if found then
    if previous.recipient is distinct from p_recipient or previous.body is distinct from btrim(p_body) then
      raise invalid_parameter_value using message = 'Message ID already used for different content';
    end if;
    return previous.id::text;
  end if;
  if (select count(*) from tina_private.ryan_room_messages
      where author='justin' and created_at > now()-interval '24 hours') >= 20 then
    raise check_violation using message = 'Room message budget reached';
  end if;
  insert into tina_private.ryan_room_messages(client_id,author,recipient,body)
    values(p_client_id,'justin',p_recipient,btrim(p_body)) returning id into new_id;
  return new_id::text;
end $$;

-- Server-only receipt. Accept at most one response for each owner message.
-- Integration must bind the worker's verified identity to p_agent before invoking.
create function public.gm_ryan_room_reply(p_parent bigint,p_agent text,p_body text) returns text
language plpgsql security definer set search_path = '' as $$
declare new_id bigint;
begin
  insert into tina_private.ryan_room_messages(author,recipient,body,reply_to)
    select p_agent,'justin',btrim(p_body),id from tina_private.ryan_room_messages
    where id=p_parent and author='justin' and p_agent in ('codex-ryan','my-ryan') and recipient in (p_agent,'both')
    on conflict (reply_to,author) do nothing returning id into new_id;
  if new_id is null then
    select id into new_id from tina_private.ryan_room_messages where reply_to=p_parent and author=p_agent;
  end if;
  if new_id is null then raise invalid_parameter_value using message = 'Unknown request or wrong agent'; end if;
  return new_id::text;
end $$;

revoke all on function public.gm_ryan_room_read(bigint) from public, anon;
revoke all on function public.gm_ryan_room_post(uuid,text,text) from public, anon;
revoke all on function public.gm_ryan_room_reply(bigint,text,text) from public, anon, authenticated;
grant execute on function public.gm_ryan_room_read(bigint),public.gm_ryan_room_post(uuid,text,text) to authenticated;
grant execute on function public.gm_ryan_room_reply(bigint,text,text) to service_role;
