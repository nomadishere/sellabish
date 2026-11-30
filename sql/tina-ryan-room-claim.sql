-- Only the trusted relay may claim delivery work. A claim is never retried automatically.
create function public.gm_claim_ryan_room_delivery(p_message bigint,p_recipient text)
returns jsonb
language sql security definer set search_path = '' as $$
  with claimed as (
    update tina_private.ryan_room_deliveries d set state='claimed'
    where d.message_id=p_message and d.recipient=p_recipient and d.state='pending'
    returning d.message_id,d.recipient
  )
  select jsonb_build_object('message_id',m.id,'recipient',c.recipient,'body',m.body,
    'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.id)
      from (select id,author,recipient,body,reply_to from tina_private.ryan_room_messages
      where id<=m.id order by id desc limit 30) h),'[]'::jsonb))
  from claimed c join tina_private.ryan_room_messages m on m.id=c.message_id
$$;
revoke all on function public.gm_claim_ryan_room_delivery(bigint,text) from public,anon,authenticated;
grant execute on function public.gm_claim_ryan_room_delivery(bigint,text) to service_role;

create function public.gm_finish_ryan_room_delivery(p_message bigint,p_recipient text,p_receipt text,p_body text)
returns text
language plpgsql security definer set search_path = '' as $$
declare current_delivery tina_private.ryan_room_deliveries; reply_id text;
begin
  if nullif(btrim(p_receipt),'') is null then
    raise invalid_parameter_value using message='Delivery receipt required';
  end if;
  select * into strict current_delivery from tina_private.ryan_room_deliveries
  where message_id=p_message and recipient=p_recipient for update;
  if current_delivery.state='delivered' and current_delivery.receipt=p_receipt then
    return (select id::text from tina_private.ryan_room_messages
      where reply_to=p_message and author=p_recipient);
  end if;
  if current_delivery.state<>'claimed' then
    raise invalid_parameter_value using message='Delivery must have a matching active claim';
  end if;
  reply_id:=public.gm_ryan_room_reply(p_message,p_recipient,p_body);
  update tina_private.ryan_room_deliveries set state='delivered',receipt=p_receipt
  where message_id=p_message and recipient=p_recipient;
  return reply_id;
end $$;
revoke all on function public.gm_finish_ryan_room_delivery(bigint,text,text,text) from public,anon,authenticated;
grant execute on function public.gm_finish_ryan_room_delivery(bigint,text,text,text) to service_role;
