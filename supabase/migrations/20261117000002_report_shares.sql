-- =====================================================================
-- 8) RAPOR PAYLAŞIM LİNKLERİ
-- Kullanıcı detaylı raporu için giriş gerektirmeyen, salt okunur ve süreli
-- bir link oluşturur: /<dil>/share/<token>.
--   - token: sunucuda crypto ile üretilen 32 bayt rastgele değer (base64url,
--     43 karakter). Veritabanında SADECE sha256 özeti (hex) saklanır; link
--     sadece oluşturulduğu anda kullanıcıya gösterilir.
--   - Süre 1, 7 ya da 30 gün. İptal: revoked_at doldurulur (satır silinmez).
--
-- Erişim:
--   anon          : hiçbir erişim yok (paylaşım sayfası tabloyu okumaz;
--                   sunucu service role ile okur).
--   authenticated : sadece KENDİ raporlarının paylaşımlarını görür, oluşturur
--                   ve iptal eder. token_hash sütununu okuyamaz; sadece
--                   revoked_at'i (bir kez, boştan doluya) değiştirebilir.
--   service_role  : linki doğrular ve görüntülenme sayısını artırır
--                   (consume_report_share).
-- =====================================================================

create table public.report_shares (
  id          uuid primary key default gen_random_uuid(),
  report_id   uuid not null references public.reports (id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- sha256(token) hex; token'ın kendisi saklanmaz
  token_hash  text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at  timestamptz not null,
  revoked_at  timestamptz,
  created_at  timestamptz not null default now(),
  view_count  integer not null default 0 check (view_count >= 0),
  -- En fazla 30 gün (1 dakika tolerans)
  constraint report_shares_expiry check (
    expires_at > created_at and expires_at <= created_at + interval '30 days 1 minute'
  )
);

create index report_shares_report_idx on public.report_shares (report_id, created_at desc);

comment on table public.report_shares is
  'Rapor paylaşım linkleri (sadece token özeti saklanır)';

-- ---------- İzinler ----------
revoke all on public.report_shares from anon, authenticated;
grant select, insert, update, delete on public.report_shares to service_role;

-- token_hash okunamaz (sütun bazlı select)
grant select (id, report_id, user_id, expires_at, revoked_at, created_at, view_count)
  on public.report_shares to authenticated;
-- Oluştururken: rapor, özet ve bitiş (user_id varsayılan olarak auth.uid())
grant insert (report_id, token_hash, expires_at) on public.report_shares to authenticated;
-- İptal: sadece revoked_at
grant update (revoked_at) on public.report_shares to authenticated;

alter table public.report_shares enable row level security;

-- Raporun sahibi mi? (rapor -> versiyon -> fikir -> kullanıcı)
create policy "report_shares: kendi paylaşımlarını görür"
  on public.report_shares for select to authenticated
  using (user_id = (select auth.uid()));

create policy "report_shares: kendi detaylı raporu için oluşturur"
  on public.report_shares for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and revoked_at is null
    and view_count = 0
    and exists (
      select 1
      from public.reports r
      join public.idea_versions v on v.id = r.idea_version_id
      join public.ideas i on i.id = v.idea_id
      where r.id = report_shares.report_id
        and r.kind = 'full'
        and i.user_id = (select auth.uid())
    )
  );

-- İptal: sadece henüz iptal edilmemiş kendi linki; geri alınamaz
create policy "report_shares: kendi linkini iptal eder"
  on public.report_shares for update to authenticated
  using (user_id = (select auth.uid()) and revoked_at is null)
  with check (user_id = (select auth.uid()) and revoked_at is not null);

-- ---------- Linki doğrula ve görüntülenmeyi say (sadece sunucu) ----------
-- Geçerli (iptal edilmemiş, süresi dolmamış) linkin raporunu ve sahibini
-- döner, view_count'u atomik olarak 1 artırır. Geçersizse satır dönmez.
create or replace function public.consume_report_share(p_token_hash text)
returns table (report_id uuid, user_id uuid)
language sql
security invoker
set search_path = ''
as $$
  update public.report_shares s
     set view_count = s.view_count + 1
   where s.token_hash = p_token_hash
     and s.revoked_at is null
     and s.expires_at > now()
  returning s.report_id, s.user_id;
$$;

revoke execute on function public.consume_report_share(text) from public, anon, authenticated;
grant execute on function public.consume_report_share(text) to service_role;
