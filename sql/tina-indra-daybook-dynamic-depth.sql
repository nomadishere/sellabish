begin;

set local lock_timeout = '2s';
set local statement_timeout = '20s';

alter table mini.indra_daybook_editions
    alter column parent_level set expression as (
        case when level >= 2 then (level - 1)::smallint end
    ),
    drop constraint indra_daybook_editions_level_check,
    add constraint indra_daybook_editions_level_check check (level >= 1),
    drop constraint indra_daybook_editions_check1,
    add constraint indra_daybook_editions_check1 check (
        (level = 1 and parent_edition_id is null) or
        (level >= 2 and parent_edition_id is not null)
    );

create or replace function mini.indra_daybook_later_editions(p_level_two_id bigint)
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
            order by e.version desc
            limit 1
        ) child
    )
    select * from ladder where level > 2;
$function$;

revoke all on function mini.indra_daybook_later_editions(bigint) from public, anon, authenticated;

create or replace trigger z_indra_daybook_validate_later_edition
before insert on mini.indra_daybook_editions
for each row when (new.level >= 3)
execute function mini.indra_daybook_validate_later_edition();

commit;
