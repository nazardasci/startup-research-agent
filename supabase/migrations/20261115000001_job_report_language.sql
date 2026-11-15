-- =====================================================================
-- 5) İŞİN RAPOR DİLİ
-- Fikir hangi arayüz dilinde (tr/en) girildiyse ajanlar o dilde yazar.
-- Değeri sunucu (POST /api/ideas) iş oluşturulurken yazar; kullanıcının
-- jobs tablosuna yazma izni yok (2. migration).
-- Boş (null) olan eski işlerde worker profiles.report_language'e düşer.
-- claim_next_job() "returning *" kullandığı için yeni sütun worker'a
-- kendiliğinden gelir; fonksiyonu değiştirmek gerekmez.
-- =====================================================================
alter table public.jobs
  add column report_language text check (report_language in ('tr', 'en'));
