create table tina_private.indra_day_book_continuations (
    earlier_day date not null,
    earlier_cutoff text not null,
    earlier_manifest text not null check (earlier_manifest ~ '^[0-9a-f]{64}$'),
    later_day date not null,
    later_cutoff text not null,
    later_manifest text not null check (later_manifest ~ '^[0-9a-f]{64}$'),
    note text not null,
    receipt_id bigint not null references mini.docs(id),
    primary key (earlier_day, earlier_cutoff, earlier_manifest, later_day, later_cutoff, later_manifest),
    check (earlier_day < later_day)
);

alter table tina_private.indra_day_book_continuations enable row level security;
revoke all on tina_private.indra_day_book_continuations from public, anon, authenticated;

create function public.gm_indra_today_preview_v4(p_day date, p_cutoff text)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
    payload jsonb := public.gm_indra_today_preview_v3(p_day, p_cutoff);
    links jsonb;
begin
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'day', neighbor.day, 'cutoff', neighbor.cutoff, 'level', 0,
        'note', neighbor.note, 'receipt_id', neighbor.receipt_id
    ) order by neighbor.day, neighbor.cutoff, neighbor.manifest)
    into links
    from (
        select e.later_day as day, e.later_cutoff as cutoff, e.later_manifest as manifest, e.note, e.receipt_id
        from tina_private.indra_day_book_continuations e
        where e.earlier_day = p_day and e.earlier_cutoff = p_cutoff
          and e.earlier_manifest = payload->'preview'->>'manifest_sha256'
        union all
        select e.earlier_day, e.earlier_cutoff, e.earlier_manifest, e.note, e.receipt_id
        from tina_private.indra_day_book_continuations e
        where e.later_day = p_day and e.later_cutoff = p_cutoff
          and e.later_manifest = payload->'preview'->>'manifest_sha256'
    ) neighbor
    join tina_private.indra_today_previews active on active.day = neighbor.day
      and active.cutoff_key = neighbor.cutoff and active.manifest_sha256 = neighbor.manifest;
    return payload || pg_catalog.jsonb_build_object('related_books', coalesce(links,'[]'::jsonb));
end;
$$;

revoke all on function public.gm_indra_today_preview_v4(date,text) from public, anon;
grant execute on function public.gm_indra_today_preview_v4(date,text) to authenticated;
