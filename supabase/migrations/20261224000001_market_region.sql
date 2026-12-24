-- Hedef pazar bölgesi (additive). docs/database.md ve docs/regions.md.
--
-- ideas.market_region ve evaluation_batches.market_region: 'TR' ya da 'US'. Varsayılan 'TR':
-- mevcut satırlar TR olur (bugünkü davranış). Kullanıcı fikir / grup açarken yazabilir,
-- sonra değiştiremez (trigger; service role dahil). RLS politikaları değişmez.

-- ---------- a) Sütunlar ----------
alter table public.ideas
  add column market_region text not null default 'TR'
    constraint ideas_market_region_check check (market_region in ('TR', 'US'));

comment on column public.ideas.market_region is
  'Hedef pazar bölgesi (TR | US). Ajanların kaynak listeleri, hibe alan adları ve iletişim kurum türleri buna göre seçilir. Açıldıktan sonra değişmez';

alter table public.evaluation_batches
  add column market_region text not null default 'TR'
    constraint evaluation_batches_market_region_check check (market_region in ('TR', 'US'));

comment on column public.evaluation_batches.market_region is
  'Grubun hedef pazar bölgesi (TR | US); gruba eklenen belgelerden açılan fikirler bunu alır. Açıldıktan sonra değişmez';

-- ---------- b) Değişmezlik ----------
create function public.market_region_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.market_region is distinct from old.market_region then
    raise exception '%.market_region kayıt açıldıktan sonra değiştirilemez', tg_table_name
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger ideas_market_region_immutable
  before update of market_region on public.ideas
  for each row execute function public.market_region_immutable();

create trigger evaluation_batches_market_region_immutable
  before update of market_region on public.evaluation_batches
  for each row execute function public.market_region_immutable();

-- ---------- c) İzin ----------
-- Mevcut: ideas insert (title), update (title, status); evaluation_batches insert (name, criteria).
-- Eklenen: insert (market_region). Update izni verilmez.
grant insert (market_region) on public.ideas to authenticated;
grant insert (market_region) on public.evaluation_batches to authenticated;
