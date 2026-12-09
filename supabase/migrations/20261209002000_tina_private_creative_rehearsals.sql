begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'tina-private-creative-rehearsals',
  'tina-private-creative-rehearsals',
  false,
  65536,
  array['application/json']::text[]
)
on conflict (id) do nothing;

do $check$
begin
  if not exists (
    select 1
    from storage.buckets
    where id = 'tina-private-creative-rehearsals'
      and name = id
      and public is false
      and file_size_limit = 65536
      and allowed_mime_types = array['application/json']::text[]
  ) then
    raise exception 'Unexpected configuration for the private creative rehearsal bucket.';
  end if;
end
$check$;

-- Block obsolete rehearsal UI builds from entering a bucket read by Drive sync.
drop policy if exists tina_creative_rehearsals_exclude_legacy_attachment_insert on storage.objects;
create policy tina_creative_rehearsals_exclude_legacy_attachment_insert
  on storage.objects as restrictive for insert to authenticated
  with check (
    bucket_id <> 'tina-ryan-attachments'
    or name !~ '^[^/]+/(creative-rehearsals|creative-video-candidates)(/|$)'
  );

drop policy if exists tina_creative_rehearsals_owner_insert on storage.objects;
create policy tina_creative_rehearsals_owner_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'tina-private-creative-rehearsals'
    and (select public.room_member()) = 'Woz'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and array_length(storage.foldername(name), 1) = 2
    and (storage.foldername(name))[2] in ('creative-rehearsals', 'creative-video-candidates')
    and storage.filename(name) ~ '^[0-9a-f]{64}[.]json$'
  );

drop policy if exists tina_creative_rehearsals_owner_select on storage.objects;
create policy tina_creative_rehearsals_owner_select
  on storage.objects for select to authenticated
  using (
    bucket_id = 'tina-private-creative-rehearsals'
    and (select public.room_member()) = 'Woz'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

commit;
