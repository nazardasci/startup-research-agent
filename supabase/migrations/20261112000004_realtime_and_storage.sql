-- =====================================================================
-- 4) REALTIME ve STORAGE
-- =====================================================================

-- ---------------------------------------------------------------------
-- Realtime: jobs ve agent_runs değişince tarayıcıya anlık bildirim gitsin
-- (ilerleme ekranı için). Realtime RLS kurallarına uyar: kullanıcı sadece
-- kendi işlerinin değişikliklerini alır.
-- ---------------------------------------------------------------------
alter publication supabase_realtime add table public.jobs, public.agent_runs;

-- ---------------------------------------------------------------------
-- Storage: rapor PDF'leri için gizli (private) "reports" bucket'ı.
-- Dosya yolu kuralı: <user_id>/<report_id>.pdf
-- Yükleme sunucudan (service_role) yapılır; kullanıcı sadece kendi
-- klasöründeki dosyaları okuyabilir.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('reports', 'reports', false, 10485760, array['application/pdf'])  -- 10 MB
on conflict (id) do nothing;

create policy "reports bucket: kendi PDF'lerini okur"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'reports'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
