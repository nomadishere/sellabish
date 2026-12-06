begin;

create or replace function tina_private.reply_library_card_with_manifest(
  p_number integer,p_reply text,p_manifest text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  ledger public.library_books%rowtype;
  selected jsonb;
  answer jsonb;
  reply_text text := btrim(p_reply);
  choice_key text;
  choice jsonb;
begin
  if tina_private.agent_chats() is null or p_number is null
    or p_reply is null or length(reply_text) not between 1 and 4000 then
    return false;
  end if;
  select * into ledger from public.library_books where title='Ryan Awakens Decision Log' for update;
  if not found then return false; end if;
  select card into selected from jsonb_array_elements(ledger.body::jsonb) card
  where card->>'number'=p_number::text and card->>'status'='open';
  if not found then return false; end if;

  answer:=jsonb_build_object('status','answered','reply',reply_text,'answered_at',now());
  if selected->>'key'='december-5-book-cutoff-20261205' then
    choice_key:=case lower(reply_text)
      when 'midnight' then 'midnight'
      when '12:46 a.m.' then 'late'
      when '12:46 am' then 'late'
      else null end;
    choice:=selected->'review_options'->choice_key;
    if choice_key is null or p_manifest is null or p_manifest is distinct from choice->>'manifest_sha256' then
      return false;
    end if;
    perform 1 from tina_private.indra_today_previews p
    where p.day=date '2026-12-05' and p.cutoff_key=choice_key
      and p.manifest_sha256=p_manifest for share;
    if not found then return false; end if;
    answer:=answer||jsonb_build_object('selected_cutoff',choice_key,'selected_review',choice);
  elsif p_manifest is not null then
    return false;
  end if;

  update public.library_books
  set body=(select jsonb_agg(case when card=selected then card||answer else card end order by ordinal)::text
    from jsonb_array_elements(ledger.body::jsonb) with ordinality as items(card,ordinal))
  where id=ledger.id;
  return found;
end
$$;
revoke all on function tina_private.reply_library_card_with_manifest(integer,text,text) from public,anon,authenticated;

create or replace function tina_private.reply_library_card(p_number integer,p_reply text)
returns boolean language sql security definer set search_path = '' as $$
  select tina_private.reply_library_card_with_manifest(p_number,p_reply,null)
$$;

create or replace function public.gm_web_choose_library_review_cutoff(p_number integer,p_reply text,p_manifest text)
returns boolean language sql security definer set search_path = '' as $$
  select tina_private.reply_library_card_with_manifest(p_number,p_reply,p_manifest)
$$;
revoke all on function public.gm_web_choose_library_review_cutoff(integer,text,text) from public,anon,authenticated;
grant execute on function public.gm_web_choose_library_review_cutoff(integer,text,text) to authenticated;

commit;
