create table tina_private.saved_book_moment_links (
    day_book_id bigint not null references mini.day_books(id),
    edition_level integer not null check (edition_level >= 0),
    edition_sha256 text not null check (edition_sha256 ~ '^[0-9a-f]{64}$'),
    moment_link_id bigint not null references mini.moment_links(id),
    primary key (day_book_id, edition_level, edition_sha256, moment_link_id)
);

alter table tina_private.saved_book_moment_links enable row level security;
revoke all on tina_private.saved_book_moment_links from public, anon, authenticated;

create function tina_private.saved_book_review_moments(payload jsonb)
returns table (moment_id bigint, title text, edition_level integer, edition_hash text, turn_id bigint)
language sql stable
set search_path = ''
as $$
    select distinct m.id::bigint, m.title, ref.edition_level, ref.edition_sha256, t.id
    from tina_private.saved_book_moment_links ref
    join mini.moment_links l on l.id = ref.moment_link_id
    join mini.moments m on m.id = l.moment_id
    join public.gm_turns t on t.id = l.turn_id
    where ref.day_book_id = (payload->'l0'->>'id')::bigint
      and ref.edition_sha256 = case when ref.edition_level = 0 then
          (select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(b.body_md,'UTF8')),'hex')
           from mini.day_books b where b.id = ref.day_book_id)
      else (
          select e->>'body_sha256'
          from pg_catalog.jsonb_array_elements(payload->'editions') e
          where (e->>'level')::integer = ref.edition_level
      ) end;
$$;

revoke all on function tina_private.saved_book_review_moments(jsonb) from public, anon, authenticated;

create function public.gm_indra_today_v3(p_day date default null)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
    payload jsonb := public.gm_indra_today_v2(p_day);
    links jsonb;
begin
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', moment_id, 'title', title, 'level', edition_level, 'turn', turn_id
    ) order by edition_level, moment_id, turn_id) into links
    from tina_private.saved_book_review_moments(payload);
    return payload || pg_catalog.jsonb_build_object('edition_moments', coalesce(links,'[]'::jsonb));
end;
$$;

create function public.inner_work_day_rewind_v3(day_text text)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
    moments jsonb := public.inner_work_day_rewind_v2(day_text);
    payload jsonb := public.gm_indra_today_v2(day_text::date);
    result jsonb;
begin
    with refs as materialized (select * from tina_private.saved_book_review_moments(payload))
    select pg_catalog.jsonb_agg(
        case when editions.links is null then m.data
        else m.data || pg_catalog.jsonb_build_object(
            'edition_links', coalesce(m.data->'edition_links','[]'::jsonb) || editions.links,
            'source_turns', coalesce(m.data->'source_turns','[]'::jsonb) || source.turns
        ) end order by m.position)
    into result
    from pg_catalog.jsonb_array_elements(moments) with ordinality as m(data, position)
    left join lateral (
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'day', day_text, 'level', r.edition_level, 'sha256', r.edition_hash
        ) order by r.edition_level) links
        from (select distinct edition_level, edition_hash from refs
              where moment_id=(m.data->>'id')::bigint) r
    ) editions on true
    left join lateral (
        select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'id', t.id, 'number', t.turn_no, 'speaker', t.speaker,
            'said_at', t.said_at, 'body', t.words, 'archive', 'God Mode'
        ) order by t.said_at, t.id), '[]'::jsonb) turns
        from public.gm_turns t where t.id in (
            select r.turn_id from refs r where r.moment_id=(m.data->>'id')::bigint
        )
    ) source on true;
    return coalesce(result, '[]'::jsonb);
end;
$$;

revoke all on function public.gm_indra_today_v3(date), public.inner_work_day_rewind_v3(text) from public, anon;
grant execute on function public.gm_indra_today_v3(date), public.inner_work_day_rewind_v3(text) to authenticated;
