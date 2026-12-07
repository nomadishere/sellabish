create table tina_private.indra_preview_book_experiences (
    day date not null,
    cutoff_key text not null,
    manifest_sha256 text not null check (manifest_sha256 ~ '^[0-9a-f]{64}$'),
    book_experience_id bigint not null references mini.experiences(id),
    primary key (day, cutoff_key, manifest_sha256)
);

alter table tina_private.indra_preview_book_experiences enable row level security;
revoke all on tina_private.indra_preview_book_experiences from public, anon, authenticated;

create or replace function public.gm_indra_today_preview_v2(p_day date, p_cutoff text)
returns jsonb
language sql stable security definer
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
        'book_experience', (
            select pg_catalog.jsonb_build_object('id', b.id, 'title', b.title, 'day_experience_id', b.parent_id)
            from tina_private.indra_preview_book_experiences binding
            join mini.experiences b on b.id = binding.book_experience_id
            where binding.day = p_day and binding.cutoff_key = p_cutoff
              and binding.manifest_sha256 = data->'preview'->>'manifest_sha256'
              and b.span_kind = 'book' and b.parent_id = (data->'experience'->>'id')::bigint
        ),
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
