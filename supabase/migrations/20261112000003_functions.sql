-- =====================================================================
-- 3) FONKSİYONLAR
-- =====================================================================

-- ---------------------------------------------------------------------
-- Yeni kullanıcı kaydolunca profiles satırı aç.
-- Kayıt formu "name" ve "locale" bilgisini user metadata olarak gönderebilir.
-- security definer: kullanıcı profiles'a insert iznine sahip olmadığı için
-- fonksiyon, sahibinin (postgres) yetkisiyle çalışır.
-- search_path = '' : tüm adlar şemasıyla yazılır, araya başka tablo sokulamaz.
-- ---------------------------------------------------------------------
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  lang text := coalesce(new.raw_user_meta_data ->> 'locale', 'tr');
begin
  if lang not in ('tr', 'en') then
    lang := 'tr';
  end if;

  insert into public.profiles (id, name, ui_language, report_language)
  values (
    new.id,
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    lang,
    lang
  );

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Bu fonksiyon API üzerinden çağrılamasın
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.set_updated_at() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- claim_next_job(): Worker için sıradaki işi al.
--
-- - status = 'queued' olan en eski işi bulur,
-- - FOR UPDATE SKIP LOCKED: başka bir worker o anda aynı satırı kilitlediyse
--   onu atlar ve bir sonrakine bakar. Böylece iki worker aynı işi almaz.
-- - İşi 'running' yapar, started_at'i yazar ve satırı döndürür.
-- - Sırada iş yoksa boş sonuç döner (supabase-js: data = []).
--
-- Sadece service_role (worker'ın secret key'i) çağırabilir.
-- ---------------------------------------------------------------------
create function public.claim_next_job()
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
    order by created_at, id
    limit 1
    for update skip locked
  )
  returning *;
$$;

revoke execute on function public.claim_next_job() from public, anon, authenticated;
grant execute on function public.claim_next_job() to service_role;
