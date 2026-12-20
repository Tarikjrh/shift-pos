-- =============================================================================
-- Shift POS: storage bucket for branding (logos)
--
-- Public read (the sign-in page and receipts show the logo). Uploads need
-- settings.manage. No delete policy: a new logo is a new file, old files stay.
-- SVG is not allowed (it can carry scripts).
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('branding', 'branding', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy branding_read on storage.objects
  for select
  using (bucket_id = 'branding');

create policy branding_upload on storage.objects
  for insert to authenticated
  with check (bucket_id = 'branding' and private.has_permission('settings.manage'));

create policy branding_update on storage.objects
  for update to authenticated
  using (bucket_id = 'branding' and private.has_permission('settings.manage'))
  with check (bucket_id = 'branding' and private.has_permission('settings.manage'));
