begin;

create table tina_private.indra_today_preview_history (
    like tina_private.indra_today_previews including constraints,
    replaced_at timestamptz not null default now(),
    primary key (day, cutoff_key, manifest_sha256)
);

alter table tina_private.indra_today_preview_history enable row level security;
revoke all on tina_private.indra_today_preview_history from public, anon, authenticated;

commit;
