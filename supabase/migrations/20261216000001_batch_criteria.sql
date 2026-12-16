-- =====================================================================
-- 12) TOPLU DEĞERLENDİRME: grubun değerlendirme kriterleri (additive)
--
-- Kurum grubu açarken kriterlerini seçer: 6 hazır kriterden istedikleri +
-- en fazla 4 özel kriter (ad ≤ 40, açıklama ≤ 200 karakter), her birinin
-- önemi 1-5. Toplamda 1-10 kriter. Ön eleme bu kriterlerle yapılır; toplam
-- puanı kod hesaplar: Σ(önem × (puan − 1)) / Σ(önem × 4) × 100 (her kriter
-- 1 → 0, 3 → 50, 5 → 100; eski ölçek ve İyi/Orta/Zayıf bantları korunur).
--
-- a) evaluation_batches.criteria (jsonb, null olabilir):
--      [{"key":"market","importance":5},
--       {"key":"custom_1","name":"…","description":"…","importance":3}, …]
--    null = bu migration'dan önce açılmış ESKİ grup: 6 hazır kriter, eski
--    ağırlıklı formül. Mevcut satırlar DEĞİŞMEZ (sütun null kalır), eski
--    grupların puanları değişmez.
-- b) Şekil kontrolü (check): asıl doğrulama sunucuda zod ile yapılır
--    (@sra/agents/batch-criteria: BatchCriteriaSetSchema; karakter sınırları
--    dahil); veritabanı yine de yapıyı, sayıları ve uzunlukları reddeder.
-- c) Kriter seti grup açıldıktan sonra DEĞİŞMEZ (trigger): aynı gruptaki tüm
--    başvurular aynı kriterlerle puanlanır. Sunucu (service role) da değiştiremez.
-- d) İzin: authenticated insert'te criteria da yazabilir (name ile birlikte).
--    Update izni yine YOK. RLS politikaları değişmez: kullanıcı sadece kendi
--    gruplarını görür ve sadece kendi adına açar (owner_id = auth.uid()).
--
-- ideas.prescreen (jsonb) için şema değişikliği yok: ön eleme sonucu artık
-- hangi kriter seti ve önemlerle puanlandığını da içerir (criteria_set,
-- formula, kriter başına importance; PRESCREEN_VERSION 3).
-- =====================================================================

-- ---------- b) Şekil kontrolü ----------
-- immutable + search_path '': check kısıtında kullanılabilir, araya başka
-- tablo / fonksiyon sokulamaz. Sadece gelen jsonb'ye bakar, tablo okumaz.
create function public.evaluation_batch_criteria_valid(criteria jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  item jsonb;
  item_key text;
  importance jsonb;
  keys text[] := '{}';
  custom_count int := 0;
begin
  if criteria is null then
    return true;
  end if;
  if jsonb_typeof(criteria) <> 'array'
     or jsonb_array_length(criteria) < 1
     or jsonb_array_length(criteria) > 10 then
    return false;
  end if;

  for item in select value from jsonb_array_elements(criteria) loop
    if jsonb_typeof(item) <> 'object' then
      return false;
    end if;
    item_key := item ->> 'key';
    importance := item -> 'importance';
    if item_key is null or item_key = any (keys) then
      return false;
    end if;
    keys := keys || item_key;
    if importance is null
       or jsonb_typeof(importance) <> 'number'
       or (importance #>> '{}')::numeric not in (1, 2, 3, 4, 5) then
      return false;
    end if;

    if item_key in ('market', 'competition', 'differentiation', 'patent_risk', 'funding', 'feasibility') then
      -- Hazır kriter: sadece key ve importance
      if (select count(*) from jsonb_object_keys(item)) <> 2 then
        return false;
      end if;
    elsif item_key in ('custom_1', 'custom_2', 'custom_3', 'custom_4') then
      custom_count := custom_count + 1;
      if (select count(*) from jsonb_object_keys(item)) <> 4
         or jsonb_typeof(item -> 'name') is distinct from 'string'
         or jsonb_typeof(item -> 'description') is distinct from 'string'
         or length(trim(item ->> 'name')) not between 1 and 40
         or length(trim(item ->> 'description')) not between 1 and 200
         or (item ->> 'name') ~ '[<>{}\[\]`\\$=|[:cntrl:]]'
         or (item ->> 'description') ~ '[<>{}\[\]`\\$=|[:cntrl:]]' then
        return false;
      end if;
    else
      return false;
    end if;
  end loop;

  return custom_count <= 4;
end;
$$;

comment on function public.evaluation_batch_criteria_valid(jsonb) is
  'evaluation_batches.criteria şekil kontrolü (1-10 kriter, en fazla 4 özel, önem 1-5)';

-- ---------- a) Sütun ----------
alter table public.evaluation_batches
  add column criteria jsonb
    constraint evaluation_batches_criteria_shape
    check (public.evaluation_batch_criteria_valid(criteria));

comment on column public.evaluation_batches.criteria is
  'Değerlendirme kriterleri ve önemleri (jsonb dizi); null = eski grup (6 hazır kriter, eski formül). Açıldıktan sonra değişmez';

-- ---------- c) Değişmezlik ----------
create function public.evaluation_batches_criteria_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.criteria is distinct from old.criteria then
    raise exception 'evaluation_batches.criteria grup açıldıktan sonra değiştirilemez'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger evaluation_batches_criteria_immutable
  before update of criteria on public.evaluation_batches
  for each row execute function public.evaluation_batches_criteria_immutable();

-- ---------- d) İzin ----------
-- Mevcut: grant select; grant insert (name). Eklenen: insert (criteria).
-- RLS politikaları (select / insert: owner_id = auth.uid()) aynen geçerli.
grant insert (criteria) on public.evaluation_batches to authenticated;
