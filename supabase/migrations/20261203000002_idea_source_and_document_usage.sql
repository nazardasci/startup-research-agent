-- =====================================================================
-- 10) BELGEDEN FİKİR: fikrin kaynağı ve günlük belge özeti sayacı
--
-- Web'de fikir, yazarak ya da bir başvuru belgesi (PDF / DOCX / TXT)
-- yüklenerek girilebilir. Belge sunucuda sadece bellekte okunur ve atılır:
-- dosya Storage'a yazılmaz, metni veritabanında saklanmaz.
--
-- a) ideas.source / ideas.source_file_name
--    Fikrin nereden geldiği ('text' ya da 'document') ve belgenin sadece
--    DOSYA ADI. Mevcut satırlar 'text' olur. Bu sütunları sadece sunucu
--    (service_role) yazar; kullanıcının mevcut sütun bazlı insert/update
--    izinleri (title, status) değişmez. Kullanıcı kendi fikirlerinde
--    okuyabilir (ideas için tablo düzeyinde select izni zaten var).
--
-- b) document_summary_usage
--    Kullanıcı başına günlük belge özeti sınırı (SRA_DAILY_DOC_LIMIT) için
--    sayaç. Satırda sadece kullanıcı ve zaman var: dosya, dosya adı ya da
--    metin yok. Sadece service_role erişir (anon / authenticated: hiçbir şey).
--    Kullanıcı silinince satırları da silinir.
-- =====================================================================

-- ---------- a) Fikrin kaynağı ----------
alter table public.ideas
  add column source text not null default 'text'
    check (source in ('text', 'document')),
  add column source_file_name text
    check (
      source_file_name is null
      or (source = 'document' and length(trim(source_file_name)) between 1 and 255)
    );

comment on column public.ideas.source is
  'Fikrin girişi: text (yazarak) ya da document (belge yükleyerek)';
comment on column public.ideas.source_file_name is
  'Yüklenen belgenin sadece dosya adı (içerik saklanmaz)';

-- ---------- b) Günlük belge özeti sayacı ----------
create table public.document_summary_usage (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- "Bu kullanıcının bugünkü özetleri" sorgusu için
create index document_summary_usage_user_day_idx
  on public.document_summary_usage (user_id, created_at desc);

comment on table public.document_summary_usage is
  'Belge özeti kullanım kaydı (günlük sınır için; belge içeriği yok)';

revoke all on public.document_summary_usage from anon, authenticated;
grant select, insert, delete on public.document_summary_usage to service_role;

-- RLS açık ve politika yok: service_role dışında kimse satır göremez
alter table public.document_summary_usage enable row level security;
