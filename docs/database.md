# Veritabanı notu (worker için)

Eda için kısa rehber: tablolar, worker'ın neyi okuyup neyi yazacağı ve `claim_next_job()`.
SQL'in kendisi `supabase/migrations/` altında (sırayla).

## ⚠️ Migration geçmişi hakkında (önce bunu oku)

Supabase CLI bağlantısı bizim ağlarda çalışmadığı için (`db push` zaman aşımına uğradı) migration'lar
**Dashboard → SQL Editor** ile uygulandı (4 dosyanın birleşimi olan `supabase/apply_all.sql`; bu dosya git'te yok).

Bu yüzden Supabase, bu migration'ların uygulandığını **kaydetmedi**. İleride CLI çalışırsa `db push`
onları tekrar çalıştırmaya kalkar ve "already exists" hatası verir. CLI ile ilk işlemden önce:

```bash
npx supabase migration repair --remote --status applied 20261112000001 20261112000002 20261112000003 20261112000004 20261115000001 20261115000002 20261117000001 20261117000002 20261203000001 20261203000002 20261210000001 20261216000001 20261224000001 20261224000002 20261224000003
```

Yeni bir migration eklerken: `supabase/migrations/` altına yeni bir dosya yaz (zaman damgası daha büyük olsun),
eski dosyaları değiştirme. SQL Editor ile uyguladıysan yukarıdaki `repair` listesine onu da ekle.

`20261203000001_job_report_language_es_ru.sql`: `jobs.report_language` kısıtına `es` ve `ru` ekler (mobil
uygulama İspanyolca/Rusça iken işler o dilde açılır). Uygulanmadan önce es/ru iş açma isteği
`createFailed` ile döner ve web log'una "migration 20261203000001 uygulanmalı" düşer; tr/en işleri etkilenmez.
`profiles.ui_language` ve `profiles.report_language` tr/en olarak kalır (web arayüzü tr/en).

`20261203000002_idea_source_and_document_usage.sql`: belgeden fikir girişi için `ideas.source`
(`text`\|`document`, varsayılan `text`) ve `ideas.source_file_name` (sadece dosya adı) sütunlarını ve
`document_summary_usage` tablosunu (günlük belge özeti sayacı) ekler. Uygulanmadan önce belge özeti
`summarizeFailed` ile döner (sayaç okunamıyor; `SRA_QUOTA_BYPASS_USER_IDS`'teki hesaplar hariç) ve fikrin
kaynağı yazılamaz (fikir ve tarama yine açılır; log: "migration 20261203000002 uygulanmalı").

`20261210000001_evaluation_batches.sql`: toplu değerlendirme (kurumlar) için `evaluation_batches` tablosu
(`id`, `owner_id`, `name`, `created_at`; RLS: kullanıcı sadece kendi gruplarını görür ve kendi adına açar),
`ideas.batch_id` (null olabilir; grup silinirse null olur) ve `ideas.prescreen` (jsonb; belgeye dayalı, kaynaklı
olmayan ön eleme; toplamı kod hesaplar) sütunlarını ekler. Bu iki sütunu sadece sunucu (service role) yazar;
kullanıcının `ideas` izinleri değişmez, mevcut satırlar değişmez. Uygulanmadan önce toplu değerlendirme
sayfaları ve API'leri hata verir (log: "migration 20261210000001 uygulanmalı"); diğer akışlar etkilenmez.
**Web'i deploy etmeden önce uygulanmalı** (SQL Editor ile uygulandı: 2026-12-10).

`20261216000001_batch_criteria.sql` (additive): toplu değerlendirmede grubun **değerlendirme kriterleri**.
`evaluation_batches.criteria` (jsonb, null olabilir) eklenir: seçilen hazır kriterler
(`{"key":"market","importance":5}`) ve en fazla 4 özel kriter
(`{"key":"custom_1","name":"…","description":"…","importance":3}`); toplam 1-10 kriter, önem 1-5.
- **Şekil kontrolü**: `check (public.evaluation_batch_criteria_valid(criteria))` yapıyı, anahtarları, sayıları,
  önemleri, uzunlukları (ad ≤ 40, açıklama ≤ 200) ve tehlikeli karakterleri (açılı / küme / köşeli parantez,
  ters tırnak, ters bölü, `$`, `=`, `|`, kontrol karakterleri) reddeder. Asıl doğrulama sunucuda zod ile (`@sra/agents/batch-criteria`:
  `BatchCriteriaSetSchema`, harf/rakam/temel noktalama izin listesi).
- **Değişmez**: `before update of criteria` trigger'ı seti değiştirmeye izin vermez (service role dahil); aynı
  gruptaki tüm başvurular aynı kriterlerle puanlanır. Eski grubun null seti de sonradan doldurulamaz.
- **İzin**: `authenticated` insert'te artık `criteria` da yazabilir (`name` ile birlikte); update izni yok,
  RLS politikaları değişmedi (kullanıcı sadece kendi gruplarını görür / kendi adına açar).
- **null = eski grup**: bu migration'dan önce açılmış gruplar. 6 hazır kriter, eski sabit ağırlıklı formül
  (`computeScore`, sürüm 1 ağırlıkları `LEGACY_SCORE_WEIGHTS`; rapor ağırlıkları sürüm 2'de değişti, bkz.
  `docs/scoring.md`); eski grupların puanları ve gruba sonradan eklenen belgelerin ölçeği değişmez.
- Yeni gruplarda toplam puanı kod hesaplar: `Σ(önem × (puan − 1)) / Σ(önem × 4) × 100` (yuvarlanır). Ölçek eski
  formülle aynı (her kriter 1 → 0, 3 → 50, 5 → 100; her kriterden 3 alan başvuru 50), İyi/Orta/Zayıf bantları aynı.
- `ideas.prescreen` şeması değişmedi; içerik `version: 3` ile `criteria_set` (puanlandığı setin kopyası,
  adlar ve önemler dahil; eski grupta null), `formula` (`legacy_weights` \| `importance_weighted`) ve kriter
  başına `importance` taşır. Özel kriterin anahtarı `custom_1..4`, adı `criteria_set`'te.

Uygulanmadan önce: grup sayfaları ve API'leri hata verir (`criteria` sütunu okunamaz; log: "migration
20261216000001 uygulanmalı"). **Web'i deploy etmeden önce uygulanmalı.** Uyguladıktan sonra `repair` listesine ekle.

`20261224000001_market_region.sql` (additive; SQL Editor ile uygulandı: 2026-12-24): **hedef pazar bölgesi** (`TR` \| `US`;
profiller ve davranış: `docs/regions.md`).
- `ideas.market_region` ve `evaluation_batches.market_region`: `text not null default 'TR'`,
  `check (market_region in ('TR', 'US'))`. Mevcut satırlar varsayılanla `TR` olur (eski kayıtlar TR sayılır).
- **Değişmez**: `before update of market_region` trigger'ları (`public.market_region_immutable()`) fikrin ve
  grubun bölgesini açıldıktan sonra değiştirmeye izin vermez (service role dahil; hata kodu 23514).
- **İzin**: `authenticated` insert'te `market_region` yazabilir (fikir ve grup açarken); update izni yok,
  RLS politikaları değişmedi. Gruba eklenen belgelerden açılan fikirleri sunucu (service role) yazar ve
  grubun bölgesini verir.
- Web: `/api/ideas` ve `/api/batches` gövdedeki `market_region`'ı yazar (gönderilmezse `TR`; mobil göndermez).
  Worker işin bağlamını okurken `ideas.market_region`'ı alır ve ajanlara verir.

Uygulanmadan önce **her şey TR ile çalışmaya devam eder**: web yazmayı bölge sütunu olmadan tekrarlar, worker
ve grup okuması `TR` varsayar; log: "market_region sütunu yok; TR varsayıldı (migration 20261224000001
uygulanmalı)". Formda ABD seçilse bile fikir TR olarak kaydedilir. (Canlıda uygulandı; `repair` listesinde.)

Mobil uygulama şimdilik değişmedi: bölge göndermez, açtığı fikirler `TR`. Raporlarda bölge satırı yoktur
(bölge kaydı olmayan rapor TR / TRY sayılır).

`20261224000002_organizations.sql` (additive; canlıda uygulandı: 2026-12-24): pilot kurumlar, davetle kayıt, kurum
kotası, kurum bazlı Claude. Akış ve env'ler: `docs/orgs.md`.
- Tablolar: `organizations` (ad, `market_region` varsayılan `US`, aylık `monthly_scan_quota` / `monthly_deep_quota`
  / `monthly_doc_quota`, `monthly_budget_usd`, `claude_enabled` varsayılan false), `organization_members`
  (`org_id`, `user_id`, `role` owner\|member; **bir kullanıcı en fazla bir kurumda**: `unique (user_id)`),
  `invitations` (e-posta, rol, `token_hash` = sha256 hex, `expires_at` 7 gün, `claimed_at`, `accepted_at`,
  `revoked_at`, `created_by`; token düz saklanmaz), `app_settings` (tek satır, `open_signup` varsayılan false).
- `ideas.org_id` ve `evaluation_batches.org_id` (null olabilir): açılışta trigger sahibin kurumunu yazar
  (istemcinin gönderdiği değer yok sayılır, başka kurumun kotası kullanılamaz); sonra değişmez (23514).
  Mevcut satırlar null kalır (kurumsuz, bugünkü gibi sadece sahibine görünür).
- `public.my_org_id()` (security definer): oturumdaki kullanıcının kurumu; politikalarda kullanılır.
- **Kayıt kapısı**: `auth.users` üzerinde `before insert` trigger'ı (`public.signup_gate()`). `open_signup`
  true değilse yeni hesap sadece, bu e-postaya ait geçerli (kullanılmamış, iptal edilmemiş, süresi geçmemiş) ve
  web sunucusunun son 15 dakikada ayırdığı (`claimed_at`) bir davet varsa açılır. Mobil ve doğrudan Supabase
  kaydı bu yüzden reddedilir ("Database error saving new user"). Mevcut hesapların girişi etkilenmez.
  Dashboard'dan elle kullanıcı eklemek de bu kapıya takılır (önce davet oluşturun ya da geçici olarak
  `open_signup` açın).

Politika tablosu (eklenenler; mevcut "kendi ..." politikaları değişmedi, yeni politikalar onlara **OR** ile eklenir):

| Tablo | authenticated okur | authenticated yazar | Not |
|---|---|---|---|
| `organizations` | sadece kendi kurumu (`id = my_org_id()`) | yok | yazma: service role (yönetim) |
| `organization_members` | sadece kendi üyelik satırı | yok | diğer üyeleri yönetim sayfası (service role) gösterir |
| `invitations` | yok (`revoke all`) | yok | sadece service role |
| `app_settings` | yok (`revoke all`) | yok | sadece service role / SQL Editor |
| `ideas` | kendi + kurumunun (`org_id = my_org_id()`) | sadece kendi (değişmedi) | `org_id` null: sadece sahibi |
| `evaluation_batches` | kendi + kurumunun | sadece kendi (değişmedi) | |
| `idea_versions`, `jobs`, `agent_runs`, `sources`, `reports` | kendi + kurumunun fikirlerine bağlı olanlar | değişmedi | |

Kurum üyesi başka kurumun kaydını göremez (politika kullanıcının kendi `my_org_id()`'sine bağlı; kurumsuz
kullanıcıda null, hiçbir satırla eşleşmez). Uygulama tarafında "kendi" listeleri (fikirler, raporlar, Ayarlar
sayaçları, dışa aktarma, mobil listeler) artık açıkça `user_id` ile süzülür; karar ve grup yazma uçları sahibi
kontrol eder (başkasınınkine 404). Kurum grubunun başkasına ait fikri `/ideas/<id>`'de açılmaz (karar ekranı);
raporu `/reports/<id>`'de salt okunur açılır.

Uygulanmadan önce **her şey bugünkü gibi çalışır**: üyelik okunamaz (log: "kurum tabloları yok; kurumsuz sayıldı
(migration 20261224000002 uygulanmalı)"), herkes kurumsuz sayılır, günlük kota ve `SRA_CLAUDE_USER_IDS` aynen.
Ancak web'de `SRA_OPEN_SIGNUP=1` değilse kayıt formu kapanır ve davet linkleri çalışmaz (tablo yok); migration
uygulanana kadar web'de `SRA_OPEN_SIGNUP=1` tutun. (Canlıda uygulandı; `repair` listesinde.) Açık kayıt
istenirse hem `SRA_OPEN_SIGNUP=1` hem `update public.app_settings set open_signup = true;`.

`20261224000003_org_service_grants.sql` (additive; SQL Editor ile **elle** uygulandı, `repair` listesinde): önceki
migration'da unutulan `service_role` izinleri. `organizations`, `organization_members`, `invitations`: select,
insert, update, delete; `app_settings`: select, update. Bunlar olmadan sunucu ve worker "permission denied for
table organizations" hatası alır (`service_role` RLS'i atlar ama tablo GRANT'i yine gerekir).
**Kural**: `public` şemasında açılan her tabloya migration'da açık `service_role` grant'i yazın;
`web/src/lib/orgs/orgs.test.ts` bunu tüm migration'larda denetler.

## Roller ve anahtarlar

| Rol | Kim | Erişim |
|---|---|---|
| `anon` | Giriş yapmamış ziyaretçi | Hiçbir tablo |
| `authenticated` | Giriş yapmış kullanıcı (web) | Sadece kendi verisi (RLS), çoğu tabloda sadece okuma |
| `service_role` | **Worker** ve web sunucusu (`SUPABASE_SECRET_KEY`) | Tüm tablolar, RLS'i atlar |

Worker `service_role` ile çalışır. Secret key sadece sunucuda / worker'da kullanılır, asla `NEXT_PUBLIC_`
önekiyle veya tarayıcı koduna girmez (CLAUDE.md, kural 6).

## Tablolar

Sahiplik zinciri: `ideas.user_id` → `idea_versions` → `jobs` → `agent_runs`, `sources`, `reports`.
Bir fikir silinirse ona bağlı her şey silinir (`on delete cascade`).

| Tablo | Ne tutar | Kim yazar |
|---|---|---|
| `profiles` | Ad, `ui_language` / `report_language` (`tr`\|`en`), `daily_report_limit` (eski birleşik limit; artık kullanılmıyor, bkz. Günlük kota) | Kayıtta trigger açar; kullanıcı sadece ad ve dilleri değiştirebilir |
| `ideas` | `title`, `status` (`draft`\|`rejected`\|`archived`\|`accepted`), `improve_rounds`, `source` (`text`\|`document`), `source_file_name` (belgeden geldiyse sadece dosya adı) | Web (kullanıcı); `source*` sadece sunucu (service role) |
| `idea_versions` | `version_no` (1, 2, …), `definition` (= `IdeaDefinition` JSON'u), `approved_at` | Web |
| `jobs` | `type` (`scan`\|`deep`), `status`, `budget_usd`, `spent_usd`, `started_at`, `finished_at`, `error`, `report_language` (`tr`\|`en`, fikrin girildiği arayüz dili; eski işlerde null → worker `profiles.report_language`'e düşer) | Web sunucusu oluşturur (`queued`), **worker** günceller |
| `agent_runs` | Bir işteki her ajan: `agent` (`market`\|`competitors`\|`patents`\|`grants`), `status`, `output` (= `AgentOutput` JSON'u), `cost_usd`, `duration_s` | **Worker** |
| `sources` | İşte kullanılan kaynaklar: `source_key`, `url`, `title`, `accessed_at`, `snippet` | **Worker** |
| `reports` | `kind` (`preliminary`\|`full`), `score`, `score_breakdown`, `content`, `pdf_path` | Henüz kararlaştırılmadı (aşağıya bak) |
| `decisions` | Kullanıcının kararı: `choice` (`reject`\|`improve`\|`accept`), `note` | Web (kullanıcı) |
| `document_summary_usage` | Belge özeti sayacı: sadece `user_id`, `created_at` (dosya, ad, metin yok) | Web sunucusu (service role); kullanıcı erişemez |

Kullanıcı `jobs`, `agent_runs`, `sources` ve `reports` tablolarını **sadece okuyabilir**. Bu sayede
kendine yüksek bütçeli iş açamaz veya ajan sonucunu değiştiremez.

### Dikkat edilecek kurallar

- **`agent_runs`: `(job_id, agent)` benzersiz.** Her işte her ajandan bir satır olur.
- **`sources`: `(job_id, source_key)` benzersiz.** Farklı ajanlar aynı işte `s1` gibi aynı id'leri
  kullanabileceği için `source_key`'i ajan adıyla başlat: `market:s1`, `patents:s1`. `AgentOutput`
  içindeki `source_ids` ise ajanın kendi id'leri olarak kalabilir; eşleme worker'da yapılır.
- **`agent_runs.updated_at`** her güncellemede otomatik yenilenir (trigger); elle yazmana gerek yok.
- **`reports.content.plausibility`** (isteğe bağlı, migration yok): rakam makullük kontrolünün
  sonucu (`PlausibilitySchema`, `packages/shared`). Worker ön rapor ve detaylı raporu kaydetmeden
  önce yazar (`runPlausibilityStep`, `packages/agents/src/plausibility.ts`). İddiaların yeri
  `reportTextUnits()` yollarıdır (ör. `sections.0.paragraphs.1.2`). Alan yoksa (eski raporlar)
  rapor bugünkü gibi gösterilir. Kontrol puanı değiştirmez.
- **Durumlar dışındaki değerler reddedilir** (`check`). Yeni bir ajan veya durum eklenirse yeni bir migration gerekir.
- Para alanları `numeric(10,4)` (dolar, 4 ondalık). Gelen değerin tipini ilk kullanımda kontrol et; toplama
  yapmadan önce `Number(...)` ile sayıya çevirmek güvenli olur.

## `claim_next_job(job_types)`

Migration 20261115000002'den beri bir tür listesi alır (varsayılan `{scan,deep}`). Worker sadece `scan` ister;
"Kabul et" ile açılan `deep` işleri derin araştırma yazılana kadar kuyrukta bekler.

`queued` durumundaki, istenen türdeki **en eski** işi (`created_at` sırasıyla) alır, `running` yapar, `started_at = now()` yazar
ve satırı döndürür. `FOR UPDATE SKIP LOCKED` sayesinde aynı anda iki worker çalışsa bile aynı işi iki kez almazlar.
Sırada iş yoksa boş sonuç döner. Sadece `service_role` çağırabilir.

```ts
// worker (service_role istemcisiyle)
const { data, error } = await supabase.rpc("claim_next_job", { job_types: ["scan"] });
if (error) throw error;
const job = data?.[0] ?? null; // setof döndüğü için dizi gelir: [] veya [iş]
if (!job) {
  // sırada iş yok, biraz bekleyip tekrar dene
}
```

## Önerilen worker akışı

1. `claim_next_job()` ile işi al.
2. `job.idea_version_id` ile `idea_versions.definition`'ı oku ve `IdeaDefinitionSchema` ile doğrula.
3. Her ajan için `agent_runs` satırı aç (`status: "waiting"`), çalışırken `running` yap.
4. Ajan bitince: `output`'u `AgentOutputSchema` ile doğrula, `agent_runs`'a `output`, `cost_usd`, `duration_s`
   ve `status` (`done` / `partial` / `failed`) yaz; kaynakları `sources`'a ekle.
5. Her ajandan sonra `jobs.spent_usd`'yi güncelle. `spent_usd`, `budget_usd`'ye ulaşırsa yeni ajan başlatma ve
   işi `partial` bitir (CLAUDE.md, kural 4).
6. 4 ajan bitince ana ajan (`runPreliminaryAgent`, Gemini) ön raporu üretir; worker `reports`'a
   `kind = 'preliminary'`, `score` (kodun hesapladığı 0-100), `score_breakdown` (`score`, `band`, kriter
   `items`) ve `content` (`PreliminaryReport`) yazar. Ana ajan hata verirse iş `partial` olur.
7. Bitirirken `jobs.status` (`done` / `partial` / `failed`) ve `finished_at` yaz; hata varsa `error`'a kısa açıklama.

`jobs` ve `agent_runs` **Realtime** yayınında: bu tablolardaki her güncelleme, sahibinin tarayıcısındaki ilerleme
ekranına anlık gider. Gereksiz sık güncelleme yapma; durum değişikliklerinde yazman yeterli.

## Storage

Rapor PDF'leri için private **`reports`** bucket'ı var (sadece `application/pdf`, en fazla 10 MB).

- Dosya yolu kuralı: `<user_id>/<report_id>.pdf`. İlk klasör kullanıcının id'si olmalı, yoksa kullanıcı dosyayı okuyamaz.
- Yükleme `service_role` ile yapılır; kullanıcı sadece kendi klasöründeki dosyaları okuyabilir.
- Yolu `reports.pdf_path`'e yaz.

## İşin oluşturulması (web tarafı, uygulandı)

Kullanıcı tanımı onaylayınca `POST /api/ideas` (`web/src/app/api/ideas/route.ts`):

1. Günlük kota (aşağıda): tarama hakkı ve global sınır uygunsa devam eder, değilse `429` döner.
2. `ideas` (başlık) ve `idea_versions` (`version_no = 1`, `definition`) kullanıcının oturumuyla (RLS) yazılır.
3. `idea_versions.approved_at` ve `jobs` satırı `service_role` ile yazılır: `type = 'scan'`, `status = 'queued'`,
   `budget_usd = 0.25` (servisler ücretsiz katmanda; sınır kural 4 gereği yine zorunlu),
   `report_language` = isteğin `locale`'i (fikrin girildiği arayüz dili), yoksa `profiles.report_language`.
   Migration 20261115000001 uygulanmamışsa sütun yazılmadan iş açılır (log'a uyarı düşer).
4. Bir adım başarısız olursa fikir `service_role` ile silinir (versiyonlar cascade ile gider).

Worker bu `queued` işi `claim_next_job()` ile alır.

## Ön rapordan sonra karar (web tarafı)

`POST /api/ideas/[id]/decision` (`web/src/app/api/ideas/[id]/decision/route.ts`), sadece son versiyonun ön raporu
için ve bir kez (`decisions_report_id_key`):

- **reject:** `decisions` + `ideas.status = 'archived'` (kullanıcının oturumuyla).
- **improve:** seçilen pivot ya da serbest metinle tanım adımı yeni `IdeaDefinition` üretir; yeni `idea_versions`
  (`version_no + 1`) + yeni `scan` işi; `ideas.improve_rounds + 1` (en fazla 2, service role).
- **accept:** `decisions` + `ideas.status = 'accepted'` + `deep` iş kuyruğa (`budget_usd = 1`, geçici).

Günlük kota iyileştirme, yeniden tarama (retry) ve kabulde de kontrol edilir.

## Günlük kota

Kurallar `web/src/lib/ideas/quota.ts`, sayım ve son kontrol `web/src/lib/ideas/jobs.ts` (`insertJob`): kuyruğa iş
yazan tek yer olduğu için web ve mobil aynı kurala tabidir. Rotalar aynı kontrolü model çağrısı ve kayıtlardan önce de
yapar (`checkDailyQuota`). Yeni tablo yok; sayım `jobs` + `idea_versions` → `ideas.user_id` üzerinden, service role ile.

| Env (sunucu) | Varsayılan | Ne sayılır |
|---|---|---|
| `SRA_DAILY_SCAN_LIMIT` | 3 | kullanıcının `scan` işleri (ön tarama, iyileştirme, yeniden tarama) |
| `SRA_DAILY_DEEP_LIMIT` | 1 | kullanıcının `deep` işleri |
| `SRA_GLOBAL_DAILY_JOBS` (eski ad `SRA_GLOBAL_DAILY_JOB_LIMIT`) | 30 | tüm kullanıcıların işleri |
| `SRA_QUOTA_BYPASS_USER_IDS` | boş | virgülle ayrılmış user id'ler: hiçbir sınıra takılmaz |

- Gün Europe/Istanbul gece yarısında başlar. `status = 'failed'` işler sayılmaz.
- Doluysa `429`: `{ error: "dailyLimit" | "dailyDeepLimit", used, limit }` ya da `{ error: "globalLimit" }`.
- Kalan hak: `GET /api/quota` (çerez ya da Bearer) → `{ scan, deep: { used, limit, remaining }, unlimited, systemBusy, resetsAt }`.
- Kontrol ile ekleme arasında kilit yok: aynı anda gelen iki istek sınırı en fazla birkaç iş aşabilir.
- **Kurum üyesi**: kişisel günlük sınır yerine kurumun **aylık** (UTC ay) kotası ve bütçesi (`docs/orgs.md`);
  hata `{ error: "orgMonthlyLimit" | "orgMonthlyDeepLimit", used, limit }` ya da `{ error: "orgBudget" }`.
  Global sınır ve `SRA_QUOTA_BYPASS_USER_IDS` aynen. `GET /api/quota` kurum üyesine `org` alanını da döner.

### Belge özeti sınırı

"Belge yükle" sekmesi (`POST /api/ideas/document`) başvuru belgesinden (PDF/DOCX/TXT, en fazla 4 MB; Vercel gövde sınırının altında) tek
model çağrısıyla özet çıkarır. Belge sadece bellekte okunur; Storage'a ya da veritabanına yazılmaz. Özet bir
iş açmaz ve tarama kotasından düşmez; tarama kotası, kullanıcı özeti onaylayıp tanım adımına ve
`POST /api/ideas`'a geldiğinde her zamanki gibi kontrol edilir.

| Env (sunucu) | Varsayılan | Ne sayılır |
|---|---|---|
| `SRA_DAILY_DOC_LIMIT` | 10 | kullanıcının bugünkü belge özetleri (`document_summary_usage`; 0: kapalı) |
| `SRA_QUOTA_BYPASS_USER_IDS` | boş | bu sınıra da takılmaz (sayılmaz) |

- Kurallar `web/src/lib/documents/doc-quota.ts`. Hak, model çağrısından önce ayrılır; özet başarısız olursa
  geri verilir. Okunamayan dosya (metinsiz PDF, bozuk dosya) hak yemez.
- Doluysa `429`: `{ status: "error", error: "dailyDocLimit", used, limit }`.

## Henüz kararlaştırılmayanlar

Birlikte konuşmamız gerekenler:

- **Takılı kalan işler:** Worker bir işi `running` yapıp çökerse iş öyle kalır; şu an otomatik geri alma yok.
  Gerekirse "N dakikadır `running` olanları `failed` yap" gibi bir kontrol ekleyebiliriz.
