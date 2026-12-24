# Hedef pazar bölgesi

Her fikir ve her toplu değerlendirme grubu bir **hedef pazar bölgesi** taşır: `TR` (Türkiye) ya da `US` (ABD).
Bölge açılışta seçilir ve sonra değişmez (veritabanı trigger'ı; `docs/database.md`, migration `20261224000001`).
Eski kayıtlar ve bölge göndermeyen istemciler (mobil) `TR` sayılır.

## Bölge profili (tek yer)

`packages/shared/src/region.ts` → `REGION_PROFILES`, `regionProfile(region)`:

| Alan | TR | US |
|---|---|---|
| `currency` | TRY | USD |
| `locale_default` | tr | en |
| `source_tiers` | Bugünkü liste (TÜİK, TÜBİTAK, KOSGEB, ... `docs/scoring.md`) | Aşağıda |
| `market_sources` | TÜİK | U.S. Census Bureau, BLS, BEA, SBA Office of Advocacy |
| `patent_prefs` | ülke tercihi yok | ABD patentleri (`US` numaralı) tercih edilir |
| `grant_sources` | tubitak.gov.tr, kosgeb.gov.tr | sbir.gov, grants.gov, sba.gov, seedfund.nsf.gov, nsf.gov, nih.gov + `.gov` ile biten her adres (eyalet siteleri) |
| `contact_types` | teknopark, TTO, kuluçka, KOSGEB, melek ağı, dernek, kamu kurumu | SBDC, SCORE, üniversite TTO, kuluçka, melek ağı, sektör derneği, eyalet ekonomik kalkınma ajansı |

**TR profili bugünkü davranışın aynısıdır**: listeler buraya taşındı, TR ajan tanımları (`AGENT_SPECS`) ve
prompt'ları değişmedi. Bölge satırı prompt'lara sadece TR dışındaki bölgelerde eklenir.

### ABD kaynak sınıfları (`sourceTier(url, "US")`)

- **A (resmî)**: `.gov` ile biten her adres (census, bls, bea, sba, sbir, grants, nsf, nih, uspto, eyalet siteleri),
  patents.google.com.
- **B (araştırma)**: `.edu`, imarcgroup, statista, mordorintelligence, grandviewresearch, marketsandmarkets,
  fortunebusinessinsights, pewresearch.org.
- **C (haber)**: reuters, wsj, bloomberg, techcrunch, cnbc, apnews, forbes.
- **D (diğer)**: geri kalan her şey (g2.com, capterra.com dahil).

Puanlama (rubric v2, `docs/scoring.md`) aynıdır; sadece kaynak listeleri bölgeye göre değişir. Pazar ölçütü
metninde "Türkiye / hedef bölge" yerine "ABD / hedef bölge" geçer.

## Ajanlar (ABD)

- **Pazar**: Census/BLS/BEA/SBA Office of Advocacy ve araştırma raporlarını tercih eder; para birimi USD
  (tutarlar kaynaktaki gibi kopyalanır, çevrilmez).
- **Rakip**: g2.com ve capterra.com aranabilir (D sınıfı).
- **Patent**: ABD patentleri tercih edilir; FTO uyarısı aynı.
- **Hibe**: Tavily `includeDomains` yukarıdaki altı alan adı; kod tarafındaki adres kontrolü `.gov` ile biten
  her adresi kabul eder, diğerlerini atar. Kurallar aynı: `deadline_verified`, `rolling`, `fit`; doğrulanmamış
  tarih için "açık" denmez. Programlar arasında SBIR/STTR varsa rapora kısa bir **uygunluk notu** (kod yazar,
  sayı içermez; `region_notes`) eklenir.
- **İletişim (plan ajanı)**: SBDC, SCORE, üniversite TTO / kuluçka, melek yatırımcı ağı, sektör derneği, eyalet
  ekonomik kalkınma ajansı. Kurumlar kendi sitelerinden, kaynaklı; kişi adı yok.
- **Lead ajanı** fikir metninde hedef bölgeyi görür.

## Akış

1. Web formu (yazarak, belgeden, toplu grup) "Hedef pazar: ABD / Türkiye" seçtirir; varsayılan ABD.
2. `/api/ideas` ve `/api/batches` `market_region`'ı yazar (gönderilmezse TR). Gruba eklenen belgelerin
   fikirleri grubun bölgesini alır.
3. Worker işin bağlamından (`ideas.market_region`) bölgeyi okur, ajanlara, ana ajana ve plan ajanına verir.
4. Rapor `region: { code, currency }` taşır; web raporu ve PDF bölge ve para birimini gösterir. Bölge kaydı
   olmayan eski rapor TR / TRY sayılır.

Migration uygulanmadan önce her şey TR ile çalışır ve log'a "migration 20261224000001 uygulanmalı" düşer.

Mobil uygulama şimdilik değişmedi (bölge seçimi yok; fikirler TR).

## Yeni bölge eklemek

1. `MARKET_REGIONS` ve `REGION_PROFILES`'a profil ekle; `ReportRegionSchema` para birimine ekle.
2. Migration: iki sütunun `check` kısıtına yeni kodu ekle (yeni dosya).
3. Ajan tanımları (`packages/agents/src/scan/specs.ts`), plan aramaları, mesajlar (`MarketRegion.options`).
