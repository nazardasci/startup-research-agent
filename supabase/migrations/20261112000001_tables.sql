-- =====================================================================
-- 1) TABLOLAR
-- Durum alanları için enum yerine "text + check" kullanıyoruz:
-- yeni bir değer eklemek gerektiğinde sadece check kuralı değişir.
-- =====================================================================

-- Kullanıcı profili: auth.users ile birebir (id aynı)
create table public.profiles (
  id                 uuid primary key references auth.users (id) on delete cascade,
  name               text,
  ui_language        text not null default 'tr' check (ui_language in ('tr', 'en')),
  report_language    text not null default 'tr' check (report_language in ('tr', 'en')),
  daily_report_limit integer not null default 3 check (daily_report_limit >= 0),
  created_at         timestamptz not null default now()
);

-- Girişim fikri (kullanıcıya ait)
create table public.ideas (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title          text not null check (length(trim(title)) > 0),
  status         text not null default 'draft'
                   check (status in ('draft', 'rejected', 'archived', 'accepted')),
  improve_rounds integer not null default 0 check (improve_rounds >= 0),
  created_at     timestamptz not null default now()
);

-- Fikrin her iyileştirmesi yeni bir versiyon (definition = IdeaDefinition JSON'u)
create table public.idea_versions (
  id          uuid primary key default gen_random_uuid(),
  idea_id     uuid not null references public.ideas (id) on delete cascade,
  version_no  integer not null check (version_no >= 1),
  definition  jsonb not null,
  approved_at timestamptz,
  created_at  timestamptz not null default now(),
  unique (idea_id, version_no)
);

-- Araştırma işi (worker bu tablodan iş çeker)
create table public.jobs (
  id              uuid primary key default gen_random_uuid(),
  idea_version_id uuid not null references public.idea_versions (id) on delete cascade,
  type            text not null check (type in ('scan', 'deep')),
  status          text not null default 'queued'
                    check (status in ('queued', 'running', 'done', 'partial', 'failed')),
  budget_usd      numeric(10, 4) not null check (budget_usd > 0),
  spent_usd       numeric(10, 4) not null default 0 check (spent_usd >= 0),
  created_at      timestamptz not null default now(),  -- "en eski iş" sıralaması için
  started_at      timestamptz,
  finished_at     timestamptz,
  error           text
);

-- Bir işin içindeki her ajan çalışması (market, competitors, patents, grants)
create table public.agent_runs (
  id         uuid primary key default gen_random_uuid(),
  job_id     uuid not null references public.jobs (id) on delete cascade,
  agent      text not null check (agent in ('market', 'competitors', 'patents', 'grants')),
  status     text not null default 'waiting'
               check (status in ('waiting', 'running', 'done', 'partial', 'failed')),
  output     jsonb,                                   -- AgentOutput JSON'u
  cost_usd   numeric(10, 4) not null default 0 check (cost_usd >= 0),
  duration_s numeric(10, 2) check (duration_s >= 0),
  updated_at timestamptz not null default now(),
  unique (job_id, agent)
);

-- Bir işte kullanılan kaynaklar. source_key = AgentOutput içindeki Source.id
create table public.sources (
  id          uuid primary key default gen_random_uuid(),
  job_id      uuid not null references public.jobs (id) on delete cascade,
  source_key  text not null,
  url         text not null,
  title       text,
  accessed_at timestamptz,
  snippet     text,
  unique (job_id, source_key)  -- aynı işte bir anahtar tek bir kaynağı gösterir
);

-- Ön rapor (tarama sonrası) veya tam rapor (derin araştırma sonrası)
create table public.reports (
  id              uuid primary key default gen_random_uuid(),
  idea_version_id uuid not null references public.idea_versions (id) on delete cascade,
  job_id          uuid references public.jobs (id) on delete set null,
  kind            text not null check (kind in ('preliminary', 'full')),
  score           numeric(5, 2),   -- kod hesaplar, LLM değil
  score_breakdown jsonb,
  content         jsonb,
  pdf_path        text,            -- Storage "reports" bucket'ındaki yol
  created_at      timestamptz not null default now()
);

-- Kullanıcının ön rapordan sonraki kararı
create table public.decisions (
  id         uuid primary key default gen_random_uuid(),
  idea_id    uuid not null references public.ideas (id) on delete cascade,
  report_id  uuid references public.reports (id) on delete set null,
  choice     text not null check (choice in ('reject', 'improve', 'accept')),
  note       text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- İndeksler: yabancı anahtarlarla yapılan aramalar ve RLS kontrolleri hızlı olsun
-- ---------------------------------------------------------------------
create index ideas_user_id_idx            on public.ideas (user_id);
create index idea_versions_idea_id_idx    on public.idea_versions (idea_id);
create index jobs_idea_version_id_idx     on public.jobs (idea_version_id);
create index jobs_queued_idx              on public.jobs (created_at) where status = 'queued';
create index agent_runs_job_id_idx        on public.agent_runs (job_id);
create index sources_job_id_idx           on public.sources (job_id);
create index reports_idea_version_id_idx  on public.reports (idea_version_id);
create index reports_job_id_idx           on public.reports (job_id);
create index decisions_idea_id_idx        on public.decisions (idea_id);
create index decisions_report_id_idx      on public.decisions (report_id);

-- ---------------------------------------------------------------------
-- agent_runs.updated_at her güncellemede otomatik yenilensin
-- ---------------------------------------------------------------------
create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger agent_runs_set_updated_at
  before update on public.agent_runs
  for each row execute function public.set_updated_at();
