create or replace function public.gm_indra_today_preview_v2(p_day date, p_cutoff text)
returns jsonb
language sql stable
set search_path = ''
as $function$
    with preview as materialized (
        select public.gm_indra_today_preview(p_day, p_cutoff) as data
    ), moment_refs as (
        select m->'id' as id, m->>'title' as title, edition->'level' as level,
               edition->>'sha256' as sha256
        from pg_catalog.jsonb_array_elements(
            case when p_day = date '2026-12-05'
                 then public.inner_work_december_5_rewind_v2()
                 else '[]'::jsonb end
        ) m
        cross join lateral pg_catalog.jsonb_array_elements(m->'edition_links') edition
        where edition->>'cutoff' = p_cutoff
    )
    select data || pg_catalog.jsonb_build_object(
        'edition_moments', coalesce((
            select pg_catalog.jsonb_agg(
                pg_catalog.jsonb_build_object('id', r.id, 'title', r.title, 'level', r.level)
                order by r.level, r.id
            )
            from moment_refs r
            cross join lateral pg_catalog.jsonb_array_elements(
                pg_catalog.jsonb_build_array(data->'l0') || coalesce(data->'editions', '[]'::jsonb)
            ) e
            where e->'level' = r.level and e->>'body_sha256' = r.sha256
        ), '[]'::jsonb)
    )
    from preview;
$function$;

revoke all on function public.gm_indra_today_preview_v2(date,text) from public, anon;
grant execute on function public.gm_indra_today_preview_v2(date,text) to authenticated;
