-- Direct owner sends and assistant-authored relays have distinct sender identities.
alter table tina_private.ryan_room_messages drop constraint ryan_room_messages_check;
alter table tina_private.ryan_room_messages add constraint ryan_room_messages_check check (
  (author in ('justin','codex-relay') and recipient in ('codex-ryan','my-ryan','both')
    and client_id is not null and reply_to is null)
  or
  (author in ('codex-ryan','my-ryan') and recipient = 'justin'
    and client_id is null and reply_to is not null)
);
update tina_private.ryan_room_messages set author='codex-relay'
where id=16 and client_id='d1048b79-d37d-435b-ae04-ec87bb9b995b'
  and author='justin' and reply_to is null;

create or replace function tina_private.enqueue_ryan_room_delivery() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.author in ('justin','codex-relay') then
    insert into tina_private.ryan_room_deliveries(message_id, recipient)
    select new.id, target
    from (values ('codex-ryan'), ('my-ryan')) as destinations(target)
    where new.recipient in (target, 'both')
    on conflict (message_id, recipient) do nothing;
  end if;
  return new;
end
$$;

create or replace function public.gm_ryan_room_reply(p_parent bigint,p_agent text,p_body text)
returns text language plpgsql security definer set search_path = '' as $$
declare new_id bigint;
begin
  insert into tina_private.ryan_room_messages(author,recipient,body,reply_to)
    select p_agent,'justin',btrim(p_body),id from tina_private.ryan_room_messages
    where id=p_parent and author in ('justin','codex-relay')
      and p_agent in ('codex-ryan','my-ryan') and recipient in (p_agent,'both')
    on conflict (reply_to,author) do nothing returning id into new_id;
  if new_id is null then
    select id into new_id from tina_private.ryan_room_messages where reply_to=p_parent and author=p_agent;
  end if;
  if new_id is null then raise invalid_parameter_value using message='Unknown request or wrong agent'; end if;
  return new_id::text;
end $$;
