CREATE OR REPLACE FUNCTION public.gm_indra_today_preview_v3(p_day date, p_cutoff text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    payload jsonb := public.gm_indra_today_preview_v2(p_day, p_cutoff);
    links jsonb;
begin
    if p_cutoff not in ('working', 'alternate') or p_day=date '2026-12-05' then return payload; end if;
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', moment_id, 'title', title, 'turn', turn_id, 'level', source_level
    ) order by source_level, moment_id, turn_id) into links
    from tina_private.working_book_edition_moments(p_day)
    where edition_hash = case when source_level = 0 then payload->'l0'->>'body_sha256'
                         else payload->'editions'->(source_level - 1)->>'body_sha256' end;
    return pg_catalog.jsonb_set(payload, '{edition_moments}', coalesce(links, '[]'::jsonb));
end;
$function$
;
