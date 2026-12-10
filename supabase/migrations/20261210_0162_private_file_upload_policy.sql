-- SK Team: the private bucket had select and delete policies only.
-- A signed-in member could not write an object into their own folder.

begin;

drop policy if exists sk_private_files_insert on storage.objects;
create policy sk_private_files_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'sk-private-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists sk_private_files_update on storage.objects;
create policy sk_private_files_update
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'sk-private-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'sk-private-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

commit;
