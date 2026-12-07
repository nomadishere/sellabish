create or replace function public.inner_work_december_5_rewind_v2()
returns jsonb
language sql stable security definer
set search_path = ''
as $function$
    -- The existing rewind reader enforces the owner gate.
    with moments as materialized (
        select value as moment, ordinality as position
        from pg_catalog.jsonb_array_elements(public.inner_work_december_5_rewind())
             with ordinality
    ), receipts as materialized (
        select distinct on (d.path) d.path, d.body::jsonb as reference
        from mini.docs d
        where d.kind = 'daybook-moment-link-receipt'
          and d.path like 'tina/daybooks/2026-12-05/moment-%-edition-references.json'
        order by d.path, d.version desc, d.id desc
    )
    select coalesce(pg_catalog.jsonb_agg(
        moment || pg_catalog.jsonb_build_object('edition_links', coalesce(editions.items, '[]'::jsonb))
        order by position
    ), '[]'::jsonb)
    from moments
    left join lateral (
        select pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
                'day', p.day, 'cutoff', p.cutoff_key,
                'level', edition->'level', 'sha256', edition->>'body_sha256'
            ) order by (edition->>'level')::integer
        ) as items
        from receipts r
        join tina_private.indra_today_previews p
          on p.day::text = r.reference->>'day'
         and p.cutoff_key = r.reference->>'cutoff'
         and p.manifest_sha256 = r.reference->>'manifest_sha256'
        cross join lateral pg_catalog.jsonb_array_elements(r.reference->'editions') recorded
        cross join lateral pg_catalog.jsonb_array_elements(p.ladder::jsonb) edition
        where r.reference->>'moment_id' = moment->>'id'
          and recorded->'level' = edition->'level'
          and recorded->>'edition_sha256' = edition->>'body_sha256'
    ) editions on true;
$function$;

revoke all on function public.inner_work_december_5_rewind_v2() from public, anon;
grant execute on function public.inner_work_december_5_rewind_v2() to authenticated;
