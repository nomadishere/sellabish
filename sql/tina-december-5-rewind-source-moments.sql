create or replace function public.inner_work_december_5_rewind()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $function$
declare
    rows jsonb;
    recent_from constant timestamptz := '2026-12-03 00:00 America/Denver';
    day_start constant timestamptz := '2026-12-05 00:00 America/Denver';
    day_end constant timestamptz := '2026-12-06 00:00 America/Denver';
begin
    if auth.uid() is null or not coalesce(tina_private.ryan_room_owner(),false) then
        raise exception 'Inner Work is available to its signed-in owner' using errcode='42501';
    end if;

    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id',m.id,'title',m.title,'status',m.status,'weight',m.weight,
        'day',pg_catalog.timezone('America/Denver',m.start_at)::date,
        'links',coalesce(links.entries,'[]'::jsonb)
    ) order by m.start_at,m.id) into rows
    from mini.moments m
    left join lateral (
        select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'id',l.id,'term',l.term,'weight',l.weight,'kind',l.link_kind,
            'table',l.target_table,'target',l.target_id,'gestalt',l.gestalt_id,
            'turn',l.turn_id,'confidence',l.confidence,'set_by',l.set_by
        ) order by l.id) as entries
        from mini.moment_links l where l.moment_id=m.id
    ) links on true
    where (m.start_at >= day_start and m.start_at < day_end)
       or (m.start_at >= recent_from and m.start_at < day_start and m.status='open' and m.end_at is null)
       or exists (
           select 1 from mini.moment_links l
           join mini.day_books d on l.target_id=d.id
           where l.moment_id=m.id and l.target_table='day_books' and d.day=date '2026-12-05'
       )
       or exists (
           select 1
           from lateral (
               select d.body::jsonb as reference
               from mini.docs d
               where d.kind = 'daybook-moment-link-receipt'
                 and d.path = 'tina/daybooks/2026-12-05/moment-' || m.id || '-edition-references.json'
               order by d.version desc, d.id desc
               limit 1
           ) receipt
           join tina_private.indra_today_previews preview
             on preview.day = date '2026-12-05'
            and preview.cutoff_key = receipt.reference->>'cutoff'
            and preview.manifest_sha256 = receipt.reference->>'manifest_sha256'
           cross join lateral pg_catalog.jsonb_array_elements(receipt.reference->'editions') edition
           where receipt.reference->>'day' = '2026-12-05'
             and receipt.reference->>'moment_id' = m.id::text
             and edition->'level' = '0'::jsonb
             and edition->>'edition_sha256' = preview.ladder->0->>'body_sha256'
       );
    return coalesce(rows,'[]'::jsonb);
end;
$function$;
