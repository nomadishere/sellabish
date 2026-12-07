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
            'day', day_text, 'cutoff', 'working', 'level', 0, 'sha256', src.edition_hash
        )) as editions
        from (select distinct edition_hash from tina_private.working_book_source_moments(day_text::date)
              where moment_id = (m.data->>'id')::bigint) src
    ) refs on true;
    return coalesce(result, '[]'::jsonb);
end;
$$;

