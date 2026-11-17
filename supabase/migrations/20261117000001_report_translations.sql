-- =====================================================================
-- 7) RAPOR ÇEVİRİLERİ VE DİL BAŞINA PDF
-- Rapor işin dilinde (jobs.report_language) üretilir. Arayüz başka dildeyse
-- web ilk açılışta metin alanlarını çevirir ve buraya dil anahtarıyla yazar:
--   translations = { "tr": { "content": {...}, "created_at": "...",
--                            "models": [...], "translated": 40, "kept": 0 } }
-- PDF her dil için ayrı dosyadır (<user_id>/<report_id>.<dil>.pdf):
--   pdf_paths = { "tr": "<yol>", "en": "<yol>" }
-- Eski pdf_path sütunu kullanılmıyor (geriye dönük olarak duruyor).
--
-- Yazma: sadece sunucu (service role). Kullanıcının reports'a yazma izni
-- yok; okuma izni tablo düzeyinde verildiği için (2. migration:
-- grant select on public.reports) yeni sütunlar da RLS ile (kendi raporu)
-- okunur. Ek GRANT ya da politika gerekmez.
-- Worker raporu her seferinde yeni satır olarak yazar; yeniden üretilen
-- raporun çevirileri ve PDF'leri boş başlar.
-- =====================================================================
alter table public.reports
  add column if not exists translations jsonb not null default '{}'::jsonb,
  add column if not exists pdf_paths jsonb not null default '{}'::jsonb;

comment on column public.reports.translations is
  'Dil anahtarıyla rapor çevirileri (web yazar, service role)';
comment on column public.reports.pdf_paths is
  'Dil anahtarıyla Storage "reports" bucket''ındaki PDF yolları';
