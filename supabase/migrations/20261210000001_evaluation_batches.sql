-- =====================================================================
-- 11) TOPLU DEĞERLENDİRME (kurumlar için): değerlendirme grupları
--
-- Değerlendirici birden çok başvuru belgesini bir grupta (batch) yükler;
-- her belge bir fikre (ideas) dönüşür ve belgeye dayalı bir ön eleme puanı
-- alır. Belgeler yine saklanmaz: sadece fikir kaydı, dosya adı
-- (ideas.source_file_name) ve ön eleme sonucu (ideas.prescreen) yazılır.
--
-- a) evaluation_batches: grup (sahibi, adı). Kullanıcı sadece kendi
--    gruplarını görür ve sadece kendi adına grup açabilir (sadece name).
-- b) ideas.batch_id: fikrin ait olduğu grup (normal fikirlerde null).
-- c) ideas.prescreen: ön eleme sonucu (jsonb; @sra/agents Prescreen tipi).
--    Toplam puanı kod hesaplar; kaynaklı DEĞİLDİR (sadece belgeye dayalı).
--
-- batch_id ve prescreen'i sadece sunucu (service_role) yazar; kullanıcının
-- ideas üzerindeki mevcut sütun bazlı izinleri (insert title; update title,
-- status) DEĞİŞMEZ. Mevcut satırlar değişmez: yeni sütunlar null kalır.
-- Grup silinirse fikirler silinmez, batch_id null olur.
-- =====================================================================

-- ---------- a) Gruplar ----------
create table public.evaluation_batches (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 120),
  created_at timestamptz not null default now()
);

create index evaluation_batches_owner_idx
  on public.evaluation_batches (owner_id, created_at desc);

comment on table public.evaluation_batches is
  'Toplu başvuru değerlendirmesi grubu (sahibi + adı; belge içeriği yok)';

revoke all on public.evaluation_batches from anon, authenticated;
grant select, insert, update, delete on public.evaluation_batches to service_role;
grant select on public.evaluation_batches to authenticated;
grant insert (name) on public.evaluation_batches to authenticated;

alter table public.evaluation_batches enable row level security;

create policy "evaluation_batches: kendi gruplarını görür"
  on public.evaluation_batches for select to authenticated
  using (owner_id = (select auth.uid()));

create policy "evaluation_batches: kendi adına grup açar"
  on public.evaluation_batches for insert to authenticated
  with check (owner_id = (select auth.uid()));

-- ---------- b, c) Fikrin grubu ve ön eleme sonucu ----------
alter table public.ideas
  add column batch_id uuid references public.evaluation_batches (id) on delete set null,
  add column prescreen jsonb
    check (prescreen is null or jsonb_typeof(prescreen) = 'object');

create index ideas_batch_id_idx on public.ideas (batch_id) where batch_id is not null;

comment on column public.ideas.batch_id is
  'Toplu değerlendirme grubu (evaluation_batches); normal fikirlerde null';
comment on column public.ideas.prescreen is
  'Belgeye dayalı ön eleme (kaynaklı değil); toplam puanı kod hesaplar';

-- Not: ideas için tablo düzeyinde select izni zaten var (kullanıcı kendi
-- fikirlerinin batch_id ve prescreen sütunlarını okuyabilir; RLS: user_id).
-- Kullanıcıya bu sütunlarda insert / update izni VERİLMEZ.
