create function public.inner_work_day_rewind_v4(day_text text)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
    moments jsonb;
    result jsonb;
begin
    if not coalesce(tina_private.ryan_room_owner(),false) then
        raise exception 'Inner Work is available to its signed-in owner' using errcode='42501';
    end if;
    moments := case when day_text = '2026-12-05' then public.inner_work_december_5_rewind_v2()
                    else public.inner_work_day_rewind_v3(day_text) end;

    select pg_catalog.jsonb_agg(m.data || pg_catalog.jsonb_build_object(
        'source_turns', coalesce(m.data->'source_turns','[]'::jsonb) || sources.items,
        'related_source_books', books.items,
        'source_revision_changed', sources.changed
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
        ) candidate
    ) books;
    return coalesce(result,'[]'::jsonb);
end;
$$;

create function public.inner_work_related_sourced_moments(p_day date, p_book_experience_id bigint)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
    if not coalesce(tina_private.ryan_room_owner(),false) then
        raise exception 'Inner Work is available to its signed-in owner' using errcode='42501';
    end if;
    return (select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', m.id, 'title', m.title
    ) order by m.start_at,m.id),'[]'::jsonb)
    from mini.moments m
    where exists(select 1 from tina_private.sourced_moment_books b
        join tina_private.sourced_moment_origins o using(moment_id,turn_id)
        where b.moment_id=m.id and b.book_experience_id=p_book_experience_id and o.source_day=p_day));
end;
$$;

revoke all on function public.inner_work_day_rewind_v4(text), public.inner_work_related_sourced_moments(date,bigint) from public, anon;
grant execute on function public.inner_work_day_rewind_v4(text), public.inner_work_related_sourced_moments(date,bigint) to authenticated;
