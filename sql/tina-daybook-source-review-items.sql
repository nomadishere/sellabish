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
    return payload || pg_catalog.jsonb_build_object(
        'related_books', coalesce(links,'[]'::jsonb),
        'source_review_items', coalesce((
            select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
                'moment_id', s.moment_id, 'title', m.title, 'status', s.status, 'note', s.note,
                'receipt_id', s.receipt_id
            ) order by s.moment_id,s.receipt_id)
            from tina_private.moment_review_sources s
            join mini.moments m on m.id=s.moment_id
            join mini.docs receipt on receipt.id=s.receipt_id
             and receipt.body_md5=pg_catalog.md5(receipt.body)
            where s.status in ('candidate','disputed')
              and (payload->'l0'->>'provider_excerpt_doc'=s.receipt_id::text
                   or (case when receipt.kind='json' then receipt.body::jsonb->>'manifest' end)=payload->'preview'->>'manifest_sha256')
        ),'[]'::jsonb),
        'has_alternate', exists (
            select 1 from tina_private.indra_today_previews
            where day=p_day and cutoff_key='alternate'
        )
    );
end;
$function$
;
