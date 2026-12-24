-- Pilot kurumlar: kurum, üyelik, davet, kurum kotası, kurum bazlı Claude (additive).
-- docs/database.md "20261224000002" ve docs/orgs.md.
--
-- Mevcut kullanıcılar ve kayıtlar değişmez: kurumsuz kayıtlar (org_id null) bugünkü gibi
-- sadece sahibine görünür; mevcut politikalar silinmez, sadece OKUMA politikaları eklenir.
-- Yazma (kurum, üyelik, davet) sadece service role (sunucu, admin kontrolünden sonra).

-- ---------- a) Kurumlar ----------
create table public.organizations (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null check (length(trim(name)) between 1 and 120),
  market_region      text not null default 'US' check (market_region in ('TR', 'US')),
  monthly_scan_quota integer not null default 0 check (monthly_scan_quota >= 0),
  monthly_deep_quota integer not null default 0 check (monthly_deep_quota >= 0),
  monthly_doc_quota  integer not null default 0 check (monthly_doc_quota >= 0),
  monthly_budget_usd numeric(10, 2) not null default 0 check (monthly_budget_usd >= 0),
  claude_enabled     boolean not null default false,
  created_at         timestamptz not null default now()
);

comment on table public.organizations is
  'Pilot kurum. Kotalar aylık (UTC ay); toplu belge kotası monthly_doc_quota. Yazma sadece service role';

create table public.organization_members (
  org_id     uuid not null references public.organizations (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       text not null default 'member' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id),
  -- Bir kullanıcı en fazla bir kuruma üye
  constraint organization_members_user_unique unique (user_id)
);

-- ---------- b) Davetler ----------
-- Token düz metin saklanmaz (sadece sha256 özeti); tek kullanımlık, 7 gün geçerli.
-- claimed_at: sunucu daveti kayıt için ayırdığında (kısa süre); auth.users trigger'ı buna bakar.
create table public.invitations (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  email       text not null check (email = lower(trim(email)) and length(email) between 3 and 320),
  role        text not null default 'member' check (role in ('owner', 'member')),
  token_hash  text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at  timestamptz not null default (now() + interval '7 days'),
  claimed_at  timestamptz,
  accepted_at timestamptz,
  revoked_at  timestamptz,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);

create index invitations_org_idx on public.invitations (org_id);
create index invitations_email_idx on public.invitations (email);

-- ---------- c) Kayıt ayarı ----------
-- Tek satır. open_signup: herkese açık kayıt (web'de SRA_OPEN_SIGNUP=1 ile birlikte açılır).
-- Varsayılan KAPALI: kayıt sadece geçerli davetle (mobil dahil; aşağıdaki auth.users trigger'ı).
create table public.app_settings (
  id          boolean primary key default true check (id),
  open_signup boolean not null default false
);
insert into public.app_settings (id, open_signup) values (true, false);

-- ---------- d) Yardımcı: oturumdaki kullanıcının kurumu ----------
-- security definer: organization_members RLS'ine takılmadan (politikalarda özyineleme olmasın).
create function public.my_org_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.org_id from public.organization_members m where m.user_id = (select auth.uid())
$$;

revoke all on function public.my_org_id() from public;
grant execute on function public.my_org_id() to authenticated;

-- ---------- e) Fikrin ve grubun kurumu ----------
alter table public.ideas
  add column org_id uuid references public.organizations (id) on delete restrict;
alter table public.evaluation_batches
  add column org_id uuid references public.organizations (id) on delete restrict;

create index ideas_org_idx on public.ideas (org_id) where org_id is not null;
create index evaluation_batches_org_idx on public.evaluation_batches (org_id) where org_id is not null;

comment on column public.ideas.org_id is
  'Sahibinin açılıştaki kurumu (trigger yazar, istemci değeri yok sayılır). Sonra değişmez';
comment on column public.evaluation_batches.org_id is
  'Sahibinin açılıştaki kurumu (trigger yazar, istemci değeri yok sayılır). Sonra değişmez';

-- Açılışta: sahibinin kurumu (istemcinin gönderdiği değer yok sayılır; service role dahil)
create function public.set_owner_org_id()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner uuid;
begin
  -- IF şart: CASE ifadesi tek sorgu olarak hazırlanır, iki alan da çözülür ve tabloda olmayan alan
  -- 'record "new" has no field' hatası verir
  if tg_table_name = 'ideas' then owner := new.user_id; else owner := new.owner_id; end if;
  new.org_id := (select m.org_id from public.organization_members m where m.user_id = owner);
  return new;
end;
$$;

create trigger ideas_set_org_id
  before insert on public.ideas
  for each row execute function public.set_owner_org_id();

create trigger evaluation_batches_set_org_id
  before insert on public.evaluation_batches
  for each row execute function public.set_owner_org_id();

-- Sonra değişmez (service role dahil)
create function public.org_id_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.org_id is distinct from old.org_id then
    raise exception '%.org_id kayıt açıldıktan sonra değiştirilemez', tg_table_name
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger ideas_org_id_immutable
  before update of org_id on public.ideas
  for each row execute function public.org_id_immutable();

create trigger evaluation_batches_org_id_immutable
  before update of org_id on public.evaluation_batches
  for each row execute function public.org_id_immutable();

-- ---------- f) RLS ----------
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.invitations enable row level security;
alter table public.app_settings enable row level security;

-- Kurumlar / üyelik: kullanıcı sadece kendi kurumunu ve kendi üyelik satırını OKUR. Yazma yok.
grant select on public.organizations to authenticated;
grant select on public.organization_members to authenticated;

create policy "organizations: üyesi kendi kurumunu görür"
  on public.organizations for select to authenticated
  using (id = (select public.my_org_id()));

create policy "organization_members: kendi üyeliğini görür"
  on public.organization_members for select to authenticated
  using (user_id = (select auth.uid()));

-- invitations ve app_settings: authenticated / anon için izin ve politika YOK (sadece service role)
revoke all on public.invitations from anon, authenticated;
revoke all on public.app_settings from anon, authenticated;

-- Kurum üyesi kurumunun fikirlerini ve gruplarını OKUR (mevcut "kendi ..." politikalarına ek; OR).
-- Yazma / silme politikaları değişmez: sadece sahibi.
create policy "ideas: kurum üyesi kurumun fikirlerini görür"
  on public.ideas for select to authenticated
  using (org_id is not null and org_id = (select public.my_org_id()));

create policy "evaluation_batches: kurum üyesi kurumun gruplarını görür"
  on public.evaluation_batches for select to authenticated
  using (org_id is not null and org_id = (select public.my_org_id()));

create policy "idea_versions: kurum üyesi kurumun versiyonlarını görür"
  on public.idea_versions for select to authenticated
  using (exists (
    select 1 from public.ideas i
    where i.id = idea_versions.idea_id and i.org_id is not null and i.org_id = (select public.my_org_id())
  ));

create policy "jobs: kurum üyesi kurumun işlerini görür"
  on public.jobs for select to authenticated
  using (exists (
    select 1
    from public.idea_versions v
    join public.ideas i on i.id = v.idea_id
    where v.id = jobs.idea_version_id and i.org_id is not null and i.org_id = (select public.my_org_id())
  ));

create policy "agent_runs: kurum üyesi kurumun ajanlarını görür"
  on public.agent_runs for select to authenticated
  using (exists (
    select 1
    from public.jobs j
    join public.idea_versions v on v.id = j.idea_version_id
    join public.ideas i on i.id = v.idea_id
    where j.id = agent_runs.job_id and i.org_id is not null and i.org_id = (select public.my_org_id())
  ));

create policy "sources: kurum üyesi kurumun işlerinin kaynaklarını görür"
  on public.sources for select to authenticated
  using (exists (
    select 1
    from public.jobs j
    join public.idea_versions v on v.id = j.idea_version_id
    join public.ideas i on i.id = v.idea_id
    where j.id = sources.job_id and i.org_id is not null and i.org_id = (select public.my_org_id())
  ));

create policy "reports: kurum üyesi kurumun raporlarını görür"
  on public.reports for select to authenticated
  using (exists (
    select 1
    from public.idea_versions v
    join public.ideas i on i.id = v.idea_id
    where v.id = reports.idea_version_id and i.org_id is not null and i.org_id = (select public.my_org_id())
  ));

-- ---------- g) Kayıt kapısı (mobil dahil, sunucu tarafında) ----------
-- Yeni hesap SADECE şu durumlarda açılır:
--   - app_settings.open_signup = true (herkese açık kayıt), ya da
--   - bu e-postaya ait, süresi geçmemiş, kullanılmamış, iptal edilmemiş ve sunucunun son
--     15 dakikada ayırdığı (claimed_at) bir davet var. Daveti sadece web sunucusu, token
--     doğrulandıktan sonra ayırır; mobil / doğrudan Supabase kaydı bu yüzden reddedilir.
create function public.signup_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce((select s.open_signup from public.app_settings s where s.id), false) then
    return new;
  end if;
  if exists (
    select 1 from public.invitations i
    where i.email = lower(trim(new.email))
      and i.accepted_at is null
      and i.revoked_at is null
      and i.expires_at > now()
      and i.claimed_at > now() - interval '15 minutes'
  ) then
    return new;
  end if;
  raise exception 'signup_closed: kayıt sadece davetle'
    using errcode = '42501';
end;
$$;

create trigger signup_gate
  before insert on auth.users
  for each row execute function public.signup_gate();
