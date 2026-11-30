-- Durable per-recipient delivery state. An owner message can fan out once per assistant.
create table tina_private.ryan_room_deliveries (
  message_id bigint not null references tina_private.ryan_room_messages(id),
  recipient text not null check (recipient in ('codex-ryan', 'my-ryan')),
  state text not null default 'pending' check (state in ('pending','claimed','delivered','needs_review')),
  receipt text,
  created_at timestamptz not null default now(),
  primary key (message_id, recipient)
);
alter table tina_private.ryan_room_deliveries enable row level security;
revoke all on tina_private.ryan_room_deliveries from public, anon, authenticated;

create function tina_private.enqueue_ryan_room_delivery() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.author = 'justin' then
    insert into tina_private.ryan_room_deliveries(message_id, recipient)
    select new.id, target
    from (values ('codex-ryan'), ('my-ryan')) as destinations(target)
    where new.recipient in (target, 'both')
    on conflict (message_id, recipient) do nothing;
  end if;
  return new;
end
$$;
revoke all on function tina_private.enqueue_ryan_room_delivery() from public, anon, authenticated;
create trigger ryan_room_enqueue_delivery after insert on tina_private.ryan_room_messages
for each row execute function tina_private.enqueue_ryan_room_delivery();

-- Carry forward the existing two-recipient acceptance test only.
insert into tina_private.ryan_room_deliveries(message_id, recipient)
select m.id, target
from tina_private.ryan_room_messages m
cross join (values ('codex-ryan'), ('my-ryan')) as destinations(target)
where m.id = 9 and m.author = 'justin' and m.recipient = 'both'
and not exists (
  select 1 from tina_private.ryan_room_messages r
  where r.reply_to = m.id and r.author = target
)
on conflict (message_id, recipient) do nothing;
