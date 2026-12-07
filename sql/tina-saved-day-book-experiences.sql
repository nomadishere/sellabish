create table tina_private.saved_day_book_experiences (
    day_book_id bigint primary key references mini.day_books(id),
    book_experience_id bigint not null references mini.experiences(id)
);

alter table tina_private.saved_day_book_experiences enable row level security;
revoke all on tina_private.saved_day_book_experiences from public, anon, authenticated;

create or replace function public.gm_indra_today_v3(p_day date default null)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
    payload jsonb := public.gm_indra_today_v2(p_day);
    links jsonb;
    book_experience jsonb;
begin
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', moment_id, 'title', title, 'level', edition_level, 'turn', turn_id
    ) order by edition_level, moment_id, turn_id) into links
    from tina_private.saved_book_review_moments(payload);

    select pg_catalog.jsonb_build_object('id', b.id, 'title', b.title, 'day_experience_id', b.parent_id)
    into book_experience
    from tina_private.saved_day_book_experiences binding
    join mini.experiences b on b.id = binding.book_experience_id
    where binding.day_book_id = (payload->'l0'->>'id')::bigint
      and b.span_kind = 'book' and b.parent_id = (payload->'experience'->>'id')::bigint;

    return payload || pg_catalog.jsonb_build_object(
        'book_experience', book_experience, 'edition_moments', coalesce(links,'[]'::jsonb)
    );
end;
$$;
