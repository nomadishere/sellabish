begin;

create table if not exists tina_private.ryan_room_group_admissions (
  client_id uuid primary key,
  body_sha256 text not null,
  admitted text[] not null check (admitted <@ array['codex-ryan','my-ryan']::text[]),
  suppressed text[] not null default array[]::text[] check (suppressed <@ admitted),
  message_id bigint unique references tina_private.ryan_room_messages(id),
  created_at timestamptz not null default now()
);
alter table tina_private.ryan_room_group_admissions enable row level security;
revoke all on tina_private.ryan_room_group_admissions from public, anon, authenticated;

create or replace function tina_private.enqueue_ryan_room_delivery() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.author in ('justin','codex-relay') then
    insert into tina_private.ryan_room_deliveries(message_id, recipient)
    select new.id, target
    from (values ('codex-ryan'), ('my-ryan')) as destinations(target)
    left join tina_private.ryan_room_group_admissions g on g.client_id=new.client_id
    where new.recipient in (target, 'both')
      and (g.client_id is null or target=any(g.admitted))
    on conflict (message_id, recipient) do nothing;
  end if;
  return new;
end
$$;

create or replace function public.gm_tina_managed_group_post(p_client_id uuid,p_body text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  conversation constant uuid := 'da93f4e2-21d9-4044-89fc-a80b279c6a36';
  route constant text := 'managed:ryan-and-codex';
  words text := btrim(p_body);
  message_hash text;
  addressed text;
  selected text[] := array[]::text[];
  previous tina_private.ryan_room_group_admissions%rowtype;
  participant record;
  action text;
  parent_id bigint;
begin
  if not coalesce(tina_private.ryan_room_owner(),false) then
    raise insufficient_privilege using message='Room unavailable';
  end if;
  if p_client_id is null or coalesce(length(words),0) not between 1 and 2000 then
    raise invalid_parameter_value using message='A client ID and 1–2,000 characters are required';
  end if;
  message_hash:=encode(sha256(convert_to(words,'UTF8')),'hex');
  -- Serialize alongside the existing sender so an ambiguous retry cannot change its audience.
  perform pg_catalog.pg_advisory_xact_lock(195594,1);
  select * into previous from tina_private.ryan_room_group_admissions where client_id=p_client_id;
  if found then
    if previous.body_sha256<>message_hash then
      raise invalid_parameter_value using message='Message ID already used for different content';
    end if;
    return jsonb_build_object('room_id',previous.message_id::text,'admitted',previous.admitted);
  end if;
  if exists (select 1 from tina_private.ryan_room_messages where client_id=p_client_id) then
    raise invalid_parameter_value using message='Message ID already used on another route';
  end if;

  addressed:=substring(lower(words) from '^hey(?:[[:space:]]*,[[:space:]]*|[[:space:]]+)(codex|ryan)(?=[[:space:]]*[,.!?:—-]|$)');
  for participant in
    select * from (values ('codex-ryan','codex'),('my-ryan','ryan')) as targets(recipient,name)
  loop
    if addressed is null or addressed=participant.name then
      action:=public.gm_tina_named_wake(conversation,route,participant.name,words,true);
      if action='reply' then
        selected:=array_append(selected,participant.recipient);
      elsif action='quiet' then
        update tina_private.ryan_room_group_admissions g
        set suppressed=array_append(g.suppressed,participant.recipient)
        where participant.recipient=any(g.admitted) and not participant.recipient=any(g.suppressed)
          and exists(select 1 from tina_private.ryan_room_deliveries d where d.message_id=g.message_id
            and d.recipient=participant.recipient and d.state in ('pending','claimed'))
          and not exists(select 1 from tina_private.ryan_room_messages r where r.reply_to=g.message_id and r.author=participant.recipient);
      end if;
    end if;
  end loop;

  insert into tina_private.ryan_room_group_admissions(client_id,body_sha256,admitted)
  values(p_client_id,message_hash,selected);
  if cardinality(selected)>0 then
    parent_id:=public.gm_ryan_room_post(p_client_id,'both',words)::bigint;
    update tina_private.ryan_room_group_admissions set message_id=parent_id where client_id=p_client_id;
  end if;
  return jsonb_build_object('room_id',parent_id::text,'admitted',selected);
end
$$;
revoke all on function public.gm_tina_managed_group_post(uuid,text) from public,anon,authenticated;
grant execute on function public.gm_tina_managed_group_post(uuid,text) to authenticated;

create or replace function public.gm_tina_managed_group_status(p_message_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(tina_private.ryan_room_owner(),false) then
    raise insufficient_privilege using message='Room unavailable';
  end if;
  return (
    select jsonb_build_object('message_id',g.client_id,'participants',jsonb_agg(jsonb_build_object(
      'sender',target.sender,
      'state', case
        when r.id is not null then 'replied'
        when not target.sender=any(g.admitted) or target.sender=any(g.suppressed) then 'held'
        when d.state in ('pending','claimed') then d.state
        when d.state in ('needs_review','delivered') then 'failed'
        else 'unavailable'
      end,
      'reply',r.body) order by target.position))
    from tina_private.ryan_room_group_admissions g
    cross join (values ('codex-ryan',1),('my-ryan',2)) as target(sender,position)
    left join tina_private.ryan_room_deliveries d on d.message_id=g.message_id and d.recipient=target.sender
    left join tina_private.ryan_room_messages r on r.reply_to=g.message_id and r.author=target.sender
    where g.client_id=p_message_id and g.message_id is not null
    group by g.client_id
  );
end
$$;
revoke all on function public.gm_tina_managed_group_status(uuid) from public,anon,authenticated;
grant execute on function public.gm_tina_managed_group_status(uuid) to authenticated;

create or replace function tina_private.enqueue_hosted_ryan_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare auth_token text; signature text;
begin
  if new.reply_to is not null or new.recipient not in ('my-ryan','both') then return new; end if;
  if exists(select 1 from tina_private.ryan_room_group_admissions g where g.client_id=new.client_id
      and (not 'my-ryan'=any(g.admitted) or 'my-ryan'=any(g.suppressed))) then return new; end if;
  if not exists(select 1 from tina_private.ryan_room_production_config c where c.enabled and new.id>c.min_parent_exclusive
    and ((c.single_test_parent is null and new.author='justin') or (c.single_test_parent=new.id and new.author='codex-relay'))) then return new; end if;
  select decrypted_secret into auth_token from vault.decrypted_secrets where name='ryan_room_event_token';
  if auth_token is null then return new; end if;
  signature:=encode(extensions.hmac('ryan-room:' || new.id::text, auth_token, 'sha256'),'hex');
  perform net.http_post(url:='https://cstozxwrwbaufyzbetba.supabase.co/functions/v1/ryan-room-digital',
    headers:=jsonb_build_object('X-Ryan-Room-Signature',signature,'Content-Type','application/json'),
    body:=jsonb_build_object('parent',new.id),timeout_milliseconds:=55000);
  return new;
end
$$;

create or replace function public.gm_claim_ryan_room_delivery(p_message bigint,p_recipient text)
returns jsonb language sql security definer set search_path = '' as $$
  with claimed as (
    update tina_private.ryan_room_deliveries d set state='claimed'
    where d.message_id=p_message and d.recipient=p_recipient and d.state='pending'
      and not exists(select 1 from tina_private.ryan_room_group_admissions g
        where g.message_id=p_message and p_recipient=any(g.suppressed))
    returning d.message_id,d.recipient
  )
  select jsonb_build_object('message_id',m.id,'recipient',c.recipient,'body',m.body,
    'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.id)
      from (select prior.id,prior.author,prior.recipient,prior.body,prior.reply_to from tina_private.ryan_room_messages prior
      left join tina_private.ryan_room_group_admissions g on g.message_id=coalesce(prior.reply_to,prior.id)
      where prior.id<=m.id and (g.message_id is null or c.recipient=any(g.admitted))
      order by prior.id desc limit 30) h),'[]'::jsonb))
  from claimed c join tina_private.ryan_room_messages m on m.id=c.message_id
$$;

create or replace function public.gm_ryan_room_reply(p_parent bigint,p_agent text,p_body text)
returns text language plpgsql security definer set search_path = '' as $$
declare new_id bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(195594,1);
  insert into tina_private.ryan_room_messages(author,recipient,body,reply_to)
    select p_agent,'justin',btrim(p_body),id from tina_private.ryan_room_messages
    where id=p_parent and author in ('justin','codex-relay')
      and p_agent in ('codex-ryan','my-ryan') and recipient in (p_agent,'both')
      and not exists(select 1 from tina_private.ryan_room_group_admissions g where g.message_id=p_parent
        and (not p_agent=any(g.admitted) or p_agent=any(g.suppressed)))
    on conflict (reply_to,author) do nothing returning id into new_id;
  if new_id is null then
    select id into new_id from tina_private.ryan_room_messages where reply_to=p_parent and author=p_agent;
  end if;
  if new_id is null then raise invalid_parameter_value using message='Unknown request, wrong agent or quiet delivery'; end if;
  return new_id::text;
end
$$;

create or replace function public.gm_ryan_room_read(p_after bigint default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(tina_private.ryan_room_owner(),false) then
    raise insufficient_privilege using message='Room unavailable';
  end if;
  return (
    select coalesce(jsonb_agg(to_jsonb(m) - 'managed_group_client_id' - 'managed_group_admitted'
      || case when m.managed_group_client_id is not null then jsonb_build_object(
        'managed_group_client_id',m.managed_group_client_id,'managed_group_admitted',m.managed_group_admitted
      ) else '{}'::jsonb end order by m.id::bigint),'[]'::jsonb)
    from (
      select r.id::text as id,r.author,r.recipient,r.body,r.reply_to::text,r.created_at,
        g.client_id as managed_group_client_id,
        array(select target from unnest(g.admitted) as target where not target=any(g.suppressed)) as managed_group_admitted
      from tina_private.ryan_room_messages r
      left join tina_private.ryan_room_group_admissions g on g.message_id=r.id
      where r.id>p_after order by r.id limit 100
    ) m
  );
end
$$;

commit;
