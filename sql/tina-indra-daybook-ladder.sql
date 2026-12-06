begin;

set local lock_timeout = '2s';
set local statement_timeout = '20s';

alter table mini.indra_daybook_editions
    alter column parent_level set expression as (
        case when level between 2 and 5 then (level - 1)::smallint end
    ),
    drop constraint indra_daybook_editions_level_check,
    add constraint indra_daybook_editions_level_check check (level between 1 and 5),
    drop constraint indra_daybook_editions_check1,
    add constraint indra_daybook_editions_check1 check (
        (level = 1 and parent_edition_id is null) or
        (level between 2 and 5 and parent_edition_id is not null)
    );

-- The foreign key still binds each child to the exact preceding level and parent hash.
create function mini.indra_daybook_later_editions(p_level_two_id bigint)
returns setof mini.indra_daybook_editions
language sql stable
set search_path = ''
as $function$
    with recursive ladder as (
        select e.*
        from mini.indra_daybook_editions e
        where e.id = p_level_two_id and e.level = 2
        union all
        select child.*
        from ladder parent
        cross join lateral (
            select e.*
            from mini.indra_daybook_editions e
            where e.day_book_id = parent.day_book_id
              and e.parent_edition_id = parent.id
              and e.source_sha256 = parent.body_sha256
              and e.level = parent.level + 1
              and e.level <= 5
            order by e.version desc
            limit 1
        ) child
    )
    select * from ladder where level > 2;
$function$;

revoke all on function mini.indra_daybook_later_editions(bigint) from public, anon, authenticated;

create function public.gm_indra_today_v2(p_day date default null)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $function$
declare
    today jsonb := public.gm_indra_today(p_day);
    level_two_id bigint;
    extra_editions jsonb;
    day_index jsonb;
begin
    -- Reuse the existing owner check and saved date selection. With no later editions
    -- the old payload is also the complete ladder.
    if not exists (select 1 from mini.indra_daybook_editions where level = 3) then
        return today;
    end if;

    select (edition->>'id')::bigint into level_two_id
    from pg_catalog.jsonb_array_elements(today->'editions') edition
    where (edition->>'level')::integer = 2;

    select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
            'id', e.id, 'level', e.level, 'version', e.version,
            'day_book_id', e.day_book_id, 'experience_id', e.experience_id,
            'parent_edition_id', e.parent_edition_id, 'body_md', e.body_md,
            'source_sha256', e.source_sha256, 'body_sha256', e.body_sha256,
            'author', e.author, 'receipt', e.receipt, 'review_receipt_id', e.review_receipt_id,
            'created_at', e.created_at
        ) order by e.level
    ) into extra_editions
    from mini.indra_daybook_later_editions(level_two_id) e;

    select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_set(entry, '{available_levels}',
            (entry->'available_levels') || coalesce(extra.levels, '[]'::jsonb)
        ) order by position
    ) into day_index
    from pg_catalog.jsonb_array_elements(today->'index') with ordinality as saved(entry, position)
    left join lateral (
        select pg_catalog.jsonb_agg(e.level order by e.level) as levels
        from mini.day_books d
        cross join lateral mini.indra_daybook_current_editions(d.id) parent
        cross join lateral mini.indra_daybook_later_editions(parent.id) e
        where entry->'available_levels' @> '[2]'::jsonb
          and d.day = (entry->>'day')::date
          and d.version = (entry->>'version')::integer
          and parent.level = 2
    ) extra on true;

    return today || pg_catalog.jsonb_build_object(
        'editions', (today->'editions') || coalesce(extra_editions, '[]'::jsonb),
        'index', coalesce(day_index, '[]'::jsonb)
    );
end;
$function$;

revoke all on function public.gm_indra_today_v2(date) from public, anon, authenticated;
grant execute on function public.gm_indra_today_v2(date) to authenticated;

commit;
