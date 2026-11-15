-- =====================================================================
-- 6) ÖN RAPOR ve KARARLAR
--
-- a) claim_next_job(job_types): worker sadece çalıştırabildiği türdeki
--    işleri alır. Derin araştırma (deep) henüz desteklenmiyor; "Kabul et"
--    ile açılan deep işleri kuyrukta beklesin, worker onları failed yapmasın.
--    Eski worker (parametresiz çağrı) varsayılan değerle çalışmaya devam eder.
-- b) Her işin tek ön raporu, her raporun tek kararı olsun.
--
-- İzinler: yeni tablo/sütun yok. Fonksiyonu sadece service_role çağırır;
-- reports'u kullanıcı sadece okur (RLS: kendi fikri), decisions'a kendi
-- fikri için ekler (mevcut politikalar, 20261112000002).
-- =====================================================================

drop function if exists public.claim_next_job();

create function public.claim_next_job(job_types text[] default array['scan', 'deep'])
returns setof public.jobs
language sql
security invoker
set search_path = ''
as $$
  update public.jobs
  set status = 'running',
      started_at = now()
  where id = (
    select id
    from public.jobs
    where status = 'queued'
      and type = any (job_types)
    order by created_at, id
    limit 1
    for update skip locked
  )
  returning *;
$$;

revoke execute on function public.claim_next_job(text[]) from public, anon, authenticated;
grant execute on function public.claim_next_job(text[]) to service_role;

-- Bir işin tek ön raporu (worker yeniden yazarsa önce eskisini siler)
create unique index if not exists reports_job_id_kind_key
  on public.reports (job_id, kind);

-- Bir rapora tek karar (aynı anda iki tıklama iki karar yazmasın)
create unique index if not exists decisions_report_id_key
  on public.decisions (report_id)
  where report_id is not null;
