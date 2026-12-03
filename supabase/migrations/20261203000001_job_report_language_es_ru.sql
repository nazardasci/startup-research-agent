-- =====================================================================
-- 9) İŞİN RAPOR DİLİNE es / ru
-- Mobil uygulama İspanyolca ve Rusça da seçebiliyor; o dilde açılan
-- işlerin ajan ve rapor metinleri o dilde yazılır (packages/shared:
-- REPORT_LANGUAGES). Web arayüzü ve profiles.ui_language /
-- profiles.report_language tr/en olarak kalır (değişmedi).
-- Sadece jobs.report_language kontrolü genişler; mevcut satırlar etkilenmez.
-- =====================================================================
alter table public.jobs
  drop constraint if exists jobs_report_language_check;

alter table public.jobs
  add constraint jobs_report_language_check
  check (report_language in ('tr', 'en', 'es', 'ru'));
