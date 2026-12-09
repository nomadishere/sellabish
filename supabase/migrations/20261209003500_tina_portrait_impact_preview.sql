-- Fixed portrait-impact projection. Only the owner of the Talk to Tina room can read it.
create or replace function public.gm_tina_portrait_impact_preview(p_conversation_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
    v_owner uuid := auth.uid();
    v_trace jsonb;
    v_nodes jsonb;
begin
    if p_conversation_id is distinct from 'da93f4e2-21d9-4044-89fc-a80b279c6a36'::uuid
        or v_owner is null
        or not coalesce(tina_private.ryan_room_owner(), false)
        or not exists (
            select 1 from public.members m
            where m.conversation_id = p_conversation_id and m.user_id = v_owner
        )
    then
        raise insufficient_privilege;
    end if;

    -- Evidence query from tina-portrait-impact-preview.sql at the v5 pilot baseline.
    select evidence.impact_trace into v_trace
    from (
        -- Read-only owner workspace projection for the approved Tina Awakens v5 pilot.
        -- Run through the existing trusted God Mode SQL reader.
        with rules as (
          select rule_no, version, title, status, md5(coalesce(body, rule_text)) as digest
          from mini.rules
          where (rule_no, version) in ((1166, '1'), (1125, 'v1'), (1163, '1'))
        ), receipts as (
          select id, version, path, title, body, md5(body) as digest
          from mini.docs
          where (id, version) in ((553, 5), (489, 1), (220, 2), (491, 1))
        ), approval as (
          select jsonb_build_object('schema', 'public', 'table', 'gm_turns', 'id', id,
            'words_md5', md5(words)) as receipt
          from public.gm_turns
          where id = 9000003267 and speaker = 'Woz' and words ~* 'approv' and words ~* '(#?553|v5)'
        ), owner_scope as (
          select min(user_id::text) as folder
          from public.members
          where member = 'Woz'
          having count(distinct user_id) = 1
        ), asset as (
          select
            d.id as receipt_id,
            (regexp_match(d.body, 'SHA-256 ([a-f0-9]{64})'))[1] as sha256,
            (regexp_match(d.body, '(tina-live-face/approved-master-[a-f0-9]{8}[.]png)'))[1] as asset_path,
            (regexp_match(d.body, 'Drive master ([A-Za-z0-9_-]{20,})'))[1] as drive_id
          from receipts d
          where d.id = 220
        ), receipt_nodes as (
          select format('mini.docs#%s@%s', id, version) as key,
            jsonb_build_object('key', format('mini.docs#%s@%s', id, version),
              'source', jsonb_build_object('schema', 'mini', 'table', 'docs', 'id', id),
              'type', 'receipt', 'title', title, 'version', version, 'path', path, 'body_md5', digest) as node
          from receipts
        ), rule_nodes as (
          select format('mini.rules#%s@%s', rule_no, version) as key,
            jsonb_build_object('key', format('mini.rules#%s@%s', rule_no, version),
              'source', jsonb_build_object('schema', 'mini', 'table', 'rules', 'id', rule_no),
              'type', 'rule', 'title', title, 'version', version, 'status', status, 'body_md5', digest) as node
          from rules
        ), asset_node as (
          select 'portrait:approved-original' as key,
            jsonb_build_object('key', 'portrait:approved-original', 'type', 'asset',
              'title', 'Approved private portrait original', 'sha256', a.sha256,
              'source', jsonb_build_object('schema', 'mini', 'table', 'docs', 'id', a.receipt_id, 'version', 2),
              'drive_file_id', a.drive_id, 'storage_bucket', 'tina-ryan-attachments',
              'storage_path_suffix', a.asset_path, 'catalog_match_count', storage.matches) as node
          from asset a
          cross join lateral (
            select count(*) as matches from storage.objects o
            where o.bucket_id = 'tina-ryan-attachments'
              and split_part(o.name, '/', 2) || '/' || split_part(o.name, '/', 3) = a.asset_path
              and array_length(string_to_array(o.name, '/'), 1) = 3
              and split_part(o.name, '/', 1) = (select folder from owner_scope)
          ) storage
          where a.sha256 is not null and a.asset_path like '%-' || left(a.sha256, 8) || '.png'
        ), nodes as (
          select * from rule_nodes union all select * from receipt_nodes union all select * from asset_node
        ), recorded_relationships(from_key, to_key, relationship, receipt_key, source_field) as (
          select 'mini.rules#1166@1', older.key, 'widens', 'mini.rules#1166@1', 'title'
          from rules revision
          join rule_nodes older on older.key in ('mini.rules#1125@v1', 'mini.rules#1163@1')
          where revision.rule_no = 1166 and revision.title ilike '%widens 1125 and 1163%'
          union all
          select 'mini.docs#489@1', 'mini.rules#1166@1', 'extends', 'mini.docs#489@1', 'body'
          from receipts where id = 489 and body ilike '%this extends%' and body ~ '#1166\M'
          union all
          select 'mini.docs#489@1', 'mini.docs#220@2', 'references_owner_pilot', 'mini.docs#489@1', 'body'
          from receipts where id = 489 and body ilike '%private live portrait is pinned%' and body ~ '#220\M'
          union all
          select 'mini.docs#220@2', key, 'documents_original', 'mini.docs#220@2', 'body'
          from asset_node
        ), relationships as (
          select jsonb_build_object('from', e.from_key, 'to', e.to_key, 'relationship', e.relationship,
            'receipt', e.receipt_key, 'source_field', e.source_field, 'status', 'recorded') as edge
          from recorded_relationships e
          join nodes a on a.key = e.from_key
          join nodes b on b.key = e.to_key
        ), owner_policy as (
          select jsonb_build_object('source', 'pg_policies', 'policy', p.policyname, 'operation', p.cmd,
            'role', 'authenticated', 'boundary', 'first storage path component equals auth.uid()',
            'bucket_public', b.public, 'status', 'recorded_owner_read') as permission
          from pg_policies p
          join storage.buckets b on b.id = 'tina-ryan-attachments' and b.public = false
          where p.schemaname = 'storage' and p.tablename = 'objects'
            and p.policyname = 'tina_ryan_attachment_owner_select' and p.cmd = 'SELECT'
            and p.roles = '{authenticated}'::name[]
            and p.qual = $policy$((bucket_id = 'tina-ryan-attachments'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text))$policy$
        ), unknown_edges(subject, relationship, reason) as (
          values
            ('portrait:approved-original', 'linked_screen_and_thumbnail',
              'The owner receipt identifies the original. No exact matching screen and thumbnail lineage was checked.'),
            ('portrait:approved-original', 'currently_selected_room_avatar',
              'The owner pilot records this portrait by checksum. Current room selection needs an authenticated runtime check.'),
            ('portrait:approved-original', 'external_sharing_or_provider_use',
              'The private Storage owner-read policy establishes neither Drive sharing nor permission to transmit the portrait.'),
            ('mini.rules#1166@1', 'hosted_intake_automation',
              'The local implementation receipt records a local analyzer and a then-unconnected web upload trigger. Current hosted consumption was not checked.')
        )
        select jsonb_build_object(
          'schema_version', 1,
          'scope', 'God Mode owner workspace',
          'purpose', 'Preview decision impact',
          'proposed_change', 'Revise the linked rendition requirement in rule 1166.',
          'approval_plan', 'mini.docs#553@5',
          'approval_receipt', (select receipt from approval),
          'subject', 'mini.rules#1166@1',
          'observed_at', statement_timestamp(),
          'status', case when (select count(*) from relationships) = 5 and (select count(*) from nodes) = 8
            and exists(select 1 from approval) and exists(select 1 from owner_policy)
            and exists(select 1 from asset_node where node->>'catalog_match_count' = '1')
            then 'partial' else 'source_mismatch' end,
          'nodes', coalesce((select jsonb_agg(node order by key) from nodes), '[]'::jsonb),
          'edges', coalesce((select jsonb_agg(edge order by edge->>'from', edge->>'to') from relationships), '[]'::jsonb),
          'permissions', coalesce((select jsonb_agg(permission) from owner_policy), '[]'::jsonb),
          'unknown_edges', (select jsonb_agg(jsonb_build_object('subject', subject, 'relationship', relationship,
            'reason', reason, 'status', 'unknown') order by subject, relationship) from unknown_edges),
          'impact', jsonb_build_array(
            jsonb_build_object('affected', 'Tina portrait intake and archive validation', 'basis', 'mini.docs#489@1',
              'review', 'Check any rule change against the requirement to preserve the full original and link the preview, thumbnail, and analysis to the same candidate.'),
            jsonb_build_object('affected', 'Existing approved portrait', 'basis', 'mini.docs#220@2',
              'review', 'Keep the existing original and checksum; verify replacements or additional renditions separately before activation.')))
        as impact_trace
    ) evidence;

    -- The private UI needs provenance metadata rather than object and document locators.
    select coalesce(jsonb_agg(node - array['path', 'drive_file_id', 'storage_bucket', 'storage_path_suffix']
        order by ordinal), '[]'::jsonb)
    into v_nodes
    from jsonb_array_elements(v_trace->'nodes') with ordinality as nodes(node, ordinal);

    return jsonb_set(v_trace, '{nodes}', v_nodes);
end;
$function$;

revoke all on function public.gm_tina_portrait_impact_preview(uuid) from public, anon, service_role;
grant execute on function public.gm_tina_portrait_impact_preview(uuid) to authenticated;
