-- Preserve the headings used by the existing saved and working Level Zero archives.
create function tina_private.day_book_contains_turn(p_body text, p_turn_id bigint, p_words text)
returns boolean
language sql immutable strict
set search_path = ''
as $$
    select pg_catalog.strpos(p_body,p_words)>0 and exists (
        select 1
        from pg_catalog.regexp_split_to_table(p_body,
            '(?n)(?=^#{2,3} (God Mode turn |[^\n]+ · (God Mode public[.]gm_turns #|Source ))[0-9]+$)') entry
        where entry ~ ('(?n)^#{2,3} (God Mode turn |[^\n]+ · (God Mode public[.]gm_turns #|Source ))'||p_turn_id::text||'$')
          and pg_catalog.strpos(entry,p_words)>0
    );
$$;

revoke all on function tina_private.day_book_contains_turn(text,bigint,text) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.inner_work_create_sourced_moment(p_day date, p_title text, p_turn_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    title text := pg_catalog.regexp_replace(btrim(coalesce(p_title,'')), '[[:space:]]+', ' ', 'g');
    title_key text := lower(title);
    turn public.gm_turns%rowtype;
    source_date date;
    moment bigint;
    digest text;
    reused boolean;
    attached jsonb;
begin
    if auth.uid() is null or not coalesce(tina_private.ryan_room_owner(),false) then
        raise exception 'Inner Work is available to its signed-in owner' using errcode='42501';
    end if;
    if length(title) not between 1 and 160 or p_turn_id is null or p_day is null then
        raise exception 'Choose a source turn and enter a title of at most 160 characters' using errcode='22023';
    end if;
    select * into turn from public.gm_turns t where t.id=p_turn_id for share;
    if not found or turn.said_at is null or not coalesce(btrim(turn.words)<>'',false) then
        raise exception 'No dated source turn found' using errcode='P0002';
    end if;
    source_date := pg_catalog.timezone('America/Denver',turn.said_at)::date;
    if source_date<>p_day then raise exception 'The source belongs to a different Mountain calendar day' using errcode='22023'; end if;
    digest := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(turn.words,'UTF8')),'hex');

    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sourced-moment:'||p_turn_id::text,0));
    select o.moment_id into moment from tina_private.sourced_moment_origins o
    where o.turn_id=p_turn_id and o.normalized_title=title_key;
    if found then
        if exists(select 1 from tina_private.sourced_moment_origins o
                 where o.turn_id=p_turn_id and o.normalized_title=title_key and o.source_sha256<>digest) then
            raise exception 'The source revision changed since this moment was saved' using errcode='22023';
        end if;
    else
        select m.id into moment
        from mini.moments m
        where pg_catalog.timezone('America/Denver',m.start_at)::date=source_date
          and lower(pg_catalog.regexp_replace(btrim(m.title),'[[:space:]]+',' ','g'))=title_key
          and exists(select 1 from mini.moment_links l where l.moment_id=m.id and l.turn_id=p_turn_id)
        order by m.id limit 1;
    end if;
    reused := moment is not null;
    if not reused then
        insert into mini.moments(title,start_at,status,set_by)
        values(title,turn.said_at,'draft','Woz') returning id into moment;
    end if;

    insert into tina_private.sourced_moment_origins(moment_id,turn_id,normalized_title,source_day,source_sha256)
    values(moment,p_turn_id,title_key,source_date,digest)
    on conflict (turn_id,normalized_title) do nothing;

    insert into tina_private.sourced_moment_books(moment_id,turn_id,book_experience_id)
    select moment,p_turn_id,candidate.book_id
    from (
        select binding.book_experience_id book_id, z.body_md body
        from tina_private.saved_day_book_experiences binding
        join mini.day_books z on z.id=binding.day_book_id and z.day=source_date
        union all
        select binding.book_experience_id, p.ladder->0->>'body_md'
        from tina_private.indra_preview_book_experiences binding
        join tina_private.indra_today_previews p using(day,cutoff_key,manifest_sha256)
        where p.day=source_date
    ) candidate
    where tina_private.day_book_contains_turn(candidate.body,p_turn_id,turn.words)
    on conflict do nothing;

    select coalesce(pg_catalog.jsonb_agg(b.book_experience_id order by b.book_experience_id),'[]'::jsonb)
    into attached from tina_private.sourced_moment_books b where b.moment_id=moment and b.turn_id=p_turn_id;
    return pg_catalog.jsonb_build_object('id',moment,'day',source_date,'turn_id',p_turn_id,'reused',reused,'books',attached);
end;
$function$;
