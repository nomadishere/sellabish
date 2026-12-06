begin;

create table tina_private.indra_today_previews (
    day date not null,
    cutoff_key text not null check (cutoff_key in ('midnight', 'late')),
    cutoff_at timestamptz not null,
    manifest_sha256 text not null check (manifest_sha256 ~ '^[0-9a-f]{64}$'),
    ladder jsonb not null check (jsonb_typeof(ladder) = 'array' and jsonb_array_length(ladder) = 6),
    primary key (day, cutoff_key)
);

alter table tina_private.indra_today_previews enable row level security;
revoke all on tina_private.indra_today_previews from public, anon, authenticated;

create function public.gm_indra_today_preview(p_day date, p_cutoff text)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $function$
declare
    day_view jsonb := public.gm_indra_today_v2(p_day);
    preview tina_private.indra_today_previews%rowtype;
    editions jsonb;
begin
    select * into preview from tina_private.indra_today_previews
    where day = p_day and cutoff_key = p_cutoff;
    if not found then
        raise exception 'No draft for this date and cutoff' using errcode = 'P0002';
    end if;

    select pg_catalog.jsonb_agg(rung order by (rung->>'level')::integer)
    into editions from pg_catalog.jsonb_array_elements(preview.ladder) rung
    where (rung->>'level')::integer > 0;

    return day_view || pg_catalog.jsonb_build_object(
        'preview', pg_catalog.jsonb_build_object(
            'cutoff', preview.cutoff_key, 'cutoff_at', preview.cutoff_at,
            'manifest_sha256', preview.manifest_sha256
        ),
        'l0', preview.ladder->0,
        'editions', editions
    );
end;
$function$;

revoke all on function public.gm_indra_today_preview(date, text) from public, anon, authenticated;
grant execute on function public.gm_indra_today_preview(date, text) to authenticated;

commit;
