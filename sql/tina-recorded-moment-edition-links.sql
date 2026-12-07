create table tina_private.indra_preview_moment_turns (
    day date not null,
    cutoff_key text not null,
    manifest_sha256 text not null,
    edition_level integer not null check (edition_level >= 0),
    edition_sha256 text not null check (edition_sha256 ~ '^[0-9a-f]{64}$'),
    moment_turn_id bigint not null references mini.moment_turns(id),
    primary key (day, cutoff_key, manifest_sha256, edition_level, moment_turn_id),
    foreign key (day, cutoff_key, manifest_sha256)
        references tina_private.indra_preview_book_experiences(day, cutoff_key, manifest_sha256)
);

alter table tina_private.indra_preview_moment_turns enable row level security;
revoke all on tina_private.indra_preview_moment_turns from public, anon, authenticated;

create function tina_private.working_book_edition_moments(p_day date)
returns table(moment_id bigint, title text, turn_id bigint, manifest text, edition_hash text, source_level int)
language sql stable
set search_path = ''
as $$
    select s.*, 0 from tina_private.working_book_source_moments(p_day) s
    union all
    select m.id::bigint, m.title, t.id::bigint, p.manifest_sha256, link.edition_sha256, link.edition_level
    from tina_private.indra_today_previews p
    join tina_private.indra_preview_moment_turns link using (day, cutoff_key, manifest_sha256)
    join mini.moment_turns t on t.id = link.moment_turn_id
    join mini.moments m on m.id = t.moment_id
    where p.day = p_day and p.cutoff_key = 'working'
      and pg_catalog.timezone('America/Denver', m.start_at)::date = p.day
      and (p.ladder->link.edition_level)->>'body_sha256' = link.edition_sha256;
$$;

revoke all on function tina_private.working_book_edition_moments(date) from public, anon, authenticated;

create or replace function public.gm_indra_today_preview_v3(p_day date, p_cutoff text)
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
        'id', moment_id, 'title', title, 'turn', turn_id, 'level', source_level
    ) order by source_level, moment_id, turn_id) into links
    from tina_private.working_book_edition_moments(p_day)
    where manifest = payload->'preview'->>'manifest_sha256'
      and edition_hash = case when source_level = 0 then payload->'l0'->>'body_sha256'
                         else payload->'editions'->(source_level - 1)->>'body_sha256' end;
    return pg_catalog.jsonb_set(payload, '{edition_moments}', coalesce(links, '[]'::jsonb));
end;
$$;

create or replace function public.inner_work_day_rewind_v2(day_text text)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
    moments jsonb := case when day_text = '2026-12-07' then public.inner_work_december_7_rewind()
                         else public.inner_work_day_rewind(day_text) end;
    result jsonb;
begin
    select pg_catalog.jsonb_agg(m.data || pg_catalog.jsonb_build_object(
        'source_turns', coalesce((
            select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                'id', t.id, 'number', t.turn_no, 'speaker', t.speaker,
                'said_at', t.said_at, 'body', t.body
            ) order by t.turn_no, t.id)
            from mini.moment_turns t
            where t.moment_id = (m.data->>'id')::bigint
        ), '[]'::jsonb)) || case when refs.editions is null then '{}'::jsonb
               else pg_catalog.jsonb_build_object('edition_links', refs.editions) end order by m.position)
    into result
    from pg_catalog.jsonb_array_elements(moments) with ordinality as m(data, position)
    left join lateral (
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'day', day_text, 'cutoff', 'working', 'level', src.source_level, 'sha256', src.edition_hash
        ) order by src.source_level) as editions
        from (select distinct edition_hash, source_level from tina_private.working_book_edition_moments(day_text::date)
              where moment_id = (m.data->>'id')::bigint) src
    ) refs on true;
    return coalesce(result, '[]'::jsonb);
end;
$$;

