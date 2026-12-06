begin;

set local lock_timeout = '2s';
set local statement_timeout = '20s';

create function mini.indra_daybook_validate_later_edition()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
    level_two_id bigint;
    parent mini.indra_daybook_editions%rowtype;
begin
    -- The existing edition trigger locks Level Zero and checks content in this transaction.
    select e.id into level_two_id
    from mini.indra_daybook_current_editions(new.day_book_id) e
    where e.level = 2;

    if new.level = 3 then
        select * into parent from mini.indra_daybook_editions where id = level_two_id;
    else
        select * into parent
        from mini.indra_daybook_later_editions(level_two_id) e
        where e.level = new.level - 1;
    end if;
    if not found or (parent.id, parent.body_sha256, parent.experience_id)
        is distinct from (new.parent_edition_id, new.source_sha256, new.experience_id) then
        raise exception 'Edition must link to the preceding level of the current ladder'
            using errcode = '23514';
    end if;
    return new;
end;
$function$;

revoke all on function mini.indra_daybook_validate_later_edition() from public, anon, authenticated;

create trigger z_indra_daybook_validate_later_edition
before insert on mini.indra_daybook_editions
for each row when (new.level between 3 and 5)
execute function mini.indra_daybook_validate_later_edition();

commit;
