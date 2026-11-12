-- =====================================================================
-- 2) İZİNLER (GRANT) ve SATIR GÜVENLİĞİ (RLS)
--
-- İki katman var:
--   GRANT: Bir rol tabloya / sütuna hangi işlemi yapabilir? (kaba izin)
--   RLS  : O işlemi HANGİ SATIRLAR için yapabilir? (ince izin)
-- İkisinin de izin vermesi gerekir.
--
-- Roller:
--   anon          : giriş yapmamış ziyaretçi -> hiçbir tabloya erişimi yok
--   authenticated : giriş yapmış kullanıcı  -> sadece kendi verisi
--   service_role  : secret key (worker, sunucu) -> RLS'i atlar, her şeye erişir
--
-- Kullanıcının bütçeyi, günlük limiti veya ajan sonuçlarını değiştirmesini
-- istemiyoruz. Bu yüzden bazı tablolarda sadece okuma, bazı tablolarda sadece
-- belirli sütunlara yazma izni var. Bu alanları sunucu (service_role) yazar.
-- =====================================================================

-- ---------- Önce varsayılan izinleri temizle (güvenli başlangıç) ----------
revoke all on public.profiles, public.ideas, public.idea_versions, public.jobs,
              public.agent_runs, public.sources, public.reports, public.decisions
  from anon, authenticated;

-- ---------- service_role: tam yetki ----------
grant select, insert, update, delete on
  public.profiles, public.ideas, public.idea_versions, public.jobs,
  public.agent_runs, public.sources, public.reports, public.decisions
  to service_role;

-- ---------- authenticated: ihtiyaç kadar ----------
-- profiles: okuyabilir; sadece ad ve dil tercihlerini değiştirebilir
-- (daily_report_limit'i kullanıcı değiştiremez)
grant select on public.profiles to authenticated;
grant update (name, ui_language, report_language) on public.profiles to authenticated;

-- ideas: oluşturabilir (sadece başlık; user_id, status otomatik), başlık ve durumu değiştirebilir
-- (improve_rounds sunucu tarafından artırılır)
grant select on public.ideas to authenticated;
grant insert (title) on public.ideas to authenticated;
grant update (title, status) on public.ideas to authenticated;

-- idea_versions: yeni versiyon ekleyebilir; approved_at'i sunucu yazar
grant select on public.idea_versions to authenticated;
grant insert (idea_id, version_no, definition) on public.idea_versions to authenticated;

-- decisions: karar ekleyebilir ve okuyabilir
grant select on public.decisions to authenticated;
grant insert (idea_id, report_id, choice, note) on public.decisions to authenticated;

-- jobs, agent_runs, sources, reports: sadece okuma
-- (işi sunucu oluşturur, worker doldurur)
grant select on public.jobs, public.agent_runs, public.sources, public.reports to authenticated;

-- ---------- RLS'i aç ----------
alter table public.profiles      enable row level security;
alter table public.ideas         enable row level security;
alter table public.idea_versions enable row level security;
alter table public.jobs          enable row level security;
alter table public.agent_runs    enable row level security;
alter table public.sources       enable row level security;
alter table public.reports       enable row level security;
alter table public.decisions     enable row level security;

-- Not: "(select auth.uid())" yazımı, auth.uid()'nin her satır için değil
-- sorgu başına bir kez çalışmasını sağlar (Supabase önerisi, daha hızlı).

-- ---------- profiles ----------
create policy "profiles: kendi profilini görür"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()));

create policy "profiles: kendi profilini günceller"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- ---------- ideas ----------
create policy "ideas: kendi fikirlerini görür"
  on public.ideas for select to authenticated
  using (user_id = (select auth.uid()));

create policy "ideas: kendi adına fikir ekler"
  on public.ideas for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "ideas: kendi fikirlerini günceller"
  on public.ideas for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------- idea_versions (fikir üzerinden sahiplik) ----------
create policy "idea_versions: kendi fikirlerinin versiyonlarını görür"
  on public.idea_versions for select to authenticated
  using (exists (
    select 1 from public.ideas i
    where i.id = idea_versions.idea_id and i.user_id = (select auth.uid())
  ));

create policy "idea_versions: kendi fikrine versiyon ekler"
  on public.idea_versions for insert to authenticated
  with check (exists (
    select 1 from public.ideas i
    where i.id = idea_versions.idea_id and i.user_id = (select auth.uid())
  ));

-- ---------- jobs (versiyon -> fikir) ----------
create policy "jobs: kendi işlerini görür"
  on public.jobs for select to authenticated
  using (exists (
    select 1
    from public.idea_versions v
    join public.ideas i on i.id = v.idea_id
    where v.id = jobs.idea_version_id and i.user_id = (select auth.uid())
  ));

-- ---------- agent_runs (iş -> versiyon -> fikir) ----------
create policy "agent_runs: kendi işlerinin ajanlarını görür"
  on public.agent_runs for select to authenticated
  using (exists (
    select 1
    from public.jobs j
    join public.idea_versions v on v.id = j.idea_version_id
    join public.ideas i on i.id = v.idea_id
    where j.id = agent_runs.job_id and i.user_id = (select auth.uid())
  ));

-- ---------- sources (iş -> versiyon -> fikir) ----------
create policy "sources: kendi işlerinin kaynaklarını görür"
  on public.sources for select to authenticated
  using (exists (
    select 1
    from public.jobs j
    join public.idea_versions v on v.id = j.idea_version_id
    join public.ideas i on i.id = v.idea_id
    where j.id = sources.job_id and i.user_id = (select auth.uid())
  ));

-- ---------- reports (versiyon -> fikir) ----------
create policy "reports: kendi raporlarını görür"
  on public.reports for select to authenticated
  using (exists (
    select 1
    from public.idea_versions v
    join public.ideas i on i.id = v.idea_id
    where v.id = reports.idea_version_id and i.user_id = (select auth.uid())
  ));

-- ---------- decisions (fikir üzerinden) ----------
create policy "decisions: kendi kararlarını görür"
  on public.decisions for select to authenticated
  using (exists (
    select 1 from public.ideas i
    where i.id = decisions.idea_id and i.user_id = (select auth.uid())
  ));

-- Karar eklerken: fikir kendisinin olmalı ve rapor verildiyse o fikre ait olmalı
create policy "decisions: kendi fikrine karar ekler"
  on public.decisions for insert to authenticated
  with check (
    exists (
      select 1 from public.ideas i
      where i.id = decisions.idea_id and i.user_id = (select auth.uid())
    )
    and (
      report_id is null
      or exists (
        select 1
        from public.reports r
        join public.idea_versions v on v.id = r.idea_version_id
        where r.id = decisions.report_id and v.idea_id = decisions.idea_id
      )
    )
  );
