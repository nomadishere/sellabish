CREATE OR REPLACE FUNCTION tina_private.working_book_source_moments(p_day date)
 RETURNS TABLE(moment_id bigint, title text, turn_id bigint, manifest text, edition_hash text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
    select distinct m.id::bigint, m.title, t.id, p.manifest_sha256, p.ladder->0->>'body_sha256'
    from tina_private.indra_today_previews p
    join tina_private.indra_preview_book_experiences b using (day, cutoff_key, manifest_sha256)
    join mini.moment_links l on l.target_table = 'experiences' and l.target_id = b.book_experience_id
    join mini.moments m on m.id = l.moment_id
    join public.gm_turns t on t.id = l.turn_id
    where p.day = p_day and p.cutoff_key = 'working'
      and pg_catalog.timezone('America/Denver', m.start_at)::date = p.day
      and (p.ladder->0->>'body_md') ~ ('(?n)^### [^\n]* · God Mode public[.]gm_turns #' || t.id || '$')
    union
    select m.id::bigint, m.title, t.id, p.manifest_sha256, p.ladder->0->>'body_sha256'
    from tina_private.indra_today_previews p
    join tina_private.indra_preview_book_experiences b using (day, cutoff_key, manifest_sha256)
    join tina_private.sourced_moment_books link using (book_experience_id)
    join tina_private.sourced_moment_origins origin using (moment_id, turn_id)
    join mini.moments m on m.id = origin.moment_id
    join public.gm_turns t on t.id = origin.turn_id
    where p.day = p_day and p.cutoff_key in ('working', 'alternate') and origin.source_day = p.day
      and origin.source_sha256 = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(t.words,'UTF8')),'hex')
      and tina_private.day_book_contains_turn(p.ladder->0->>'body_md',t.id,t.words);
$function$
;

CREATE OR REPLACE FUNCTION public.inner_work_day_rewind_v4(day_text text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    moments jsonb;
    result jsonb;
begin
    if not coalesce(tina_private.ryan_room_owner(),false) then
        raise exception 'Inner Work is available to its signed-in owner' using errcode='42501';
    end if;
    moments := case when day_text = '2026-12-05' then public.inner_work_december_5_rewind_v2()
                    else public.inner_work_day_rewind_v3(day_text) end;

    with working_refs as materialized (
        select distinct moment_id, source_level, edition_hash
        from tina_private.working_book_edition_moments(day_text::date) refs
        join tina_private.indra_today_previews p on p.day=day_text::date
            and p.cutoff_key='working' and p.manifest_sha256=refs.manifest
        where day_text <> '2026-12-05'
    )
    select pg_catalog.jsonb_agg(m.data || pg_catalog.jsonb_build_object(
        'source_turns', coalesce(m.data->'source_turns','[]'::jsonb) || sources.items,
        'related_source_books', books.items,
        'edition_links', coalesce(m.data->'edition_links','[]'::jsonb) || working_editions.items || alternate_editions.items,
        'source_revision_changed', sources.changed,
        'review_sources', coalesce((
            select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                'receipt_id', s.receipt_id, 'status', s.status, 'note', s.note, 'url', s.source_url
            ) order by s.receipt_id)
            from tina_private.moment_review_sources s where s.moment_id=(m.data->>'id')::bigint
        ), '[]'::jsonb)
    ) order by m.position)
    into result
    from pg_catalog.jsonb_array_elements(moments) with ordinality as m(data,position)
    cross join lateral (
        select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'id', t.id, 'number', t.turn_no, 'speaker', t.speaker, 'body', t.words, 'archive', 'God Mode'
        ) order by t.said_at,t.id) filter(where exact.same_revision and not exists(
            select 1 from pg_catalog.jsonb_array_elements(coalesce(m.data->'source_turns','[]'::jsonb)) old
            where old->>'id'=t.id::text and old->>'archive'='God Mode'
        )), '[]'::jsonb) items,
        coalesce(pg_catalog.bool_or(not exact.same_revision),false) changed
        from tina_private.sourced_moment_origins o
        join public.gm_turns t on t.id=o.turn_id
        cross join lateral (select o.source_sha256 = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(t.words,'UTF8')),'hex') as same_revision) exact
        where o.moment_id=(m.data->>'id')::bigint
    ) sources
    cross join lateral (
        select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'title', candidate.title, 'day', day_text, 'cutoff', candidate.cutoff
        ) order by candidate.title, candidate.cutoff),'[]'::jsonb) items
        from (
            select distinct e.title, null::text cutoff
            from tina_private.sourced_moment_books b
            join mini.experiences e on e.id=b.book_experience_id
            join tina_private.saved_day_book_experiences binding on binding.book_experience_id=e.id
            join mini.day_books z on z.id=binding.day_book_id and z.day=day_text::date
            where b.moment_id=(m.data->>'id')::bigint
            union
            select e.title, p.cutoff_key
            from tina_private.sourced_moment_books b
            join mini.experiences e on e.id=b.book_experience_id
            join tina_private.indra_preview_book_experiences binding on binding.book_experience_id=e.id
            join tina_private.indra_today_previews p using(day,cutoff_key,manifest_sha256)
            where b.moment_id=(m.data->>'id')::bigint and p.day=day_text::date
            union
            select 'Candidate evidence in Level Zero · receipt #' || review.receipt_id, p.cutoff_key
            from tina_private.moment_review_sources review
            join tina_private.indra_today_previews p
              on p.day=day_text::date and p.cutoff_key='working'
             and p.ladder->0->>'provider_excerpt_doc'=review.receipt_id::text
            where review.moment_id=(m.data->>'id')::bigint and review.status='candidate'
        ) candidate
    ) books
    cross join lateral (
        select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'day', day_text, 'cutoff', 'working', 'level', r.source_level, 'sha256', r.edition_hash
        ) order by r.source_level), '[]'::jsonb) items
        from working_refs r
        where r.moment_id=(m.data->>'id')::bigint
          and not exists (
              select 1 from pg_catalog.jsonb_array_elements(coalesce(m.data->'edition_links','[]'::jsonb)) existing
              where existing->>'day'=day_text and existing->>'cutoff'='working'
                and existing->>'level'=r.source_level::text and existing->>'sha256'=r.edition_hash
          )
    ) working_editions
    cross join lateral (
        select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'day', day_text, 'cutoff', 'alternate', 'level', edition->'level',
            'sha256', edition->>'body_sha256'
        ) order by (edition->>'level')::integer), '[]'::jsonb) items
        from tina_private.indra_today_previews p
        cross join lateral pg_catalog.jsonb_array_elements(p.ladder) edition
        where p.day=day_text::date and p.cutoff_key='alternate'
          and (pg_catalog.strpos(edition->>'body_md',
              'https://sellabish.com/tina/app/godmodedatabase/inner-work-out-loud/?rewind=' ||
              day_text || '&moment=' || (m.data->>'id') || ')') > 0
              or (day_text <> '2026-12-05' and edition->>'level'='0' and exists (
                  select 1 from tina_private.working_book_source_moments(p.day) verified
                  where verified.manifest=p.manifest_sha256 and verified.moment_id=(m.data->>'id')::bigint
                    and verified.edition_hash=edition->>'body_sha256'
              )))
    ) alternate_editions;
    return coalesce(result,'[]'::jsonb);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.gm_indra_today_preview_v3(p_day date, p_cutoff text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    payload jsonb := public.gm_indra_today_preview_v2(p_day, p_cutoff);
    links jsonb;
begin
    if p_cutoff not in ('working', 'alternate') or p_day=date '2026-12-05' then return payload; end if;
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', moment_id, 'title', title, 'turn', turn_id, 'level', source_level
    ) order by source_level, moment_id, turn_id) into links
    from (select distinct moment_id, title, turn_id, source_level, edition_hash
          from tina_private.working_book_edition_moments(p_day)) refs
    where edition_hash = case when source_level = 0 then payload->'l0'->>'body_sha256'
                         else payload->'editions'->(source_level - 1)->>'body_sha256' end;
    return pg_catalog.jsonb_set(payload, '{edition_moments}', coalesce(links, '[]'::jsonb));
end;
$function$
;
