alter table tina_private.indra_day_book_continuations
add column relationship text not null default 'related_work'
check (relationship in ('related_work','shared_source_turns','continues_decision','prior_day_review','backfill_assignment'));

update tina_private.indra_day_book_continuations e set relationship = case e.receipt_id
when 261 then 'shared_source_turns' when 282 then 'continues_decision' when 293 then 'prior_day_review'
when 319 then 'backfill_assignment' when 323 then 'continues_decision' when 325 then 'continues_decision'
else 'related_work' end;
CREATE OR REPLACE FUNCTION public.gm_indra_today_preview_v4(p_day date, p_cutoff text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    payload jsonb := public.gm_indra_today_preview_v3(p_day, p_cutoff);
    links jsonb;
begin
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'day', neighbor.day, 'cutoff', neighbor.cutoff, 'level', 0,
        'note', neighbor.note, 'receipt_id', neighbor.receipt_id, 'relationship', neighbor.relationship
    ) order by neighbor.day, neighbor.cutoff, neighbor.manifest)
    into links
    from (
        select e.later_day as day, e.later_cutoff as cutoff, e.later_manifest as manifest, e.note, e.receipt_id, e.relationship
        from tina_private.indra_day_book_continuations e
        where e.earlier_day = p_day and e.earlier_cutoff = p_cutoff
          and e.earlier_manifest = payload->'preview'->>'manifest_sha256'
        union all
        select e.earlier_day, e.earlier_cutoff, e.earlier_manifest, e.note, e.receipt_id, e.relationship
        from tina_private.indra_day_book_continuations e
        where e.later_day = p_day and e.later_cutoff = p_cutoff
          and e.later_manifest = payload->'preview'->>'manifest_sha256'
    ) neighbor
    join tina_private.indra_today_previews active on active.day = neighbor.day
      and active.cutoff_key = neighbor.cutoff and active.manifest_sha256 = neighbor.manifest;
    return payload || pg_catalog.jsonb_build_object('related_books', coalesce(links,'[]'::jsonb));
end;
$function$

