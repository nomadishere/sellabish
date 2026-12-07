create function tina_private.working_book_source_moments(p_day date)
returns table(moment_id bigint, title text, turn_id bigint, manifest text, edition_hash text)
language sql stable
set search_path = ''
as $$
    select distinct m.id::bigint, m.title, t.id, p.manifest_sha256, p.ladder->0->>'body_sha256'
    from tina_private.indra_today_previews p
    join tina_private.indra_preview_book_experiences b using (day, cutoff_key, manifest_sha256)
    join mini.moment_links l on l.target_table = 'experiences' and l.target_id = b.book_experience_id
    join mini.moments m on m.id = l.moment_id
    join public.gm_turns t on t.id = l.turn_id
    where p.day = p_day and p.cutoff_key = 'working'
      and pg_catalog.timezone('America/Denver', m.start_at)::date = p.day
      and (p.ladder->0->>'body_md') ~ ('(?n)^### [^\n]* · God Mode public[.]gm_turns #' || t.id || '$');
$$;

revoke all on function tina_private.working_book_source_moments(date) from public, anon, authenticated;

create function public.gm_indra_today_preview_v3(p_day date, p_cutoff text)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
    payload jsonb := public.gm_indra_today_preview_v2(p_day, p_cutoff);
    links jsonb;
begin
    if p_cutoff <> 'working' then return payload; end if;
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', moment_id, 'title', title, 'turn', turn_id, 'level', 0
    ) order by moment_id, turn_id) into links
    from tina_private.working_book_source_moments(p_day)
    where manifest = payload->'preview'->>'manifest_sha256'
      and edition_hash = payload->'l0'->>'body_sha256';
    return pg_catalog.jsonb_set(payload, '{edition_moments}', coalesce(links, '[]'::jsonb));
end;
$$;

create function public.inner_work_day_rewind_v2(day_text text)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
    moments jsonb := case when day_text = '2026-12-07' then public.inner_work_december_7_rewind()
                         else public.inner_work_day_rewind(day_text) end;
    result jsonb;
begin
    select pg_catalog.jsonb_agg(m.data || case when refs.editions is null then '{}'::jsonb
               else pg_catalog.jsonb_build_object('edition_links', refs.editions) end order by m.position)
    into result
    from pg_catalog.jsonb_array_elements(moments) with ordinality as m(data, position)
    left join lateral (
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'day', day_text, 'cutoff', 'working', 'level', 0, 'sha256', src.edition_hash
        )) as editions
        from (select distinct edition_hash from tina_private.working_book_source_moments(day_text::date)
              where moment_id = (m.data->>'id')::bigint) src
    ) refs on true;
    return coalesce(result, '[]'::jsonb);
end;
$$;

revoke all on function public.gm_indra_today_preview_v3(date,text), public.inner_work_day_rewind_v2(text) from public, anon;
grant execute on function public.gm_indra_today_preview_v3(date,text), public.inner_work_day_rewind_v2(text) to authenticated;
