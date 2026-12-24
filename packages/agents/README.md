# @sra/agents

Araştırma ajanlarının, model katmanının ve web aramasının kodu. Ajanlar modeli
ve web aramasını doğrudan oluşturmaz; bu paketteki `getModel` / `getTaskModel` ve
`searchWeb` fonksiyonlarını kullanır.

## Servisler

| Görev | Legacy (varsayılan, ücretsiz katmanlar) | Claude (`SRA_LLM_PROVIDER=anthropic`) | Paket |
|---|---|---|---|
| Ana ajan (`main`): ön rapor, detaylı rapor, plan, strateji | Gemini Flash → Flash-Lite → Groq | MAIN: Sonnet (`claude-sonnet-5-5`) | `@ai-sdk/google`, `@ai-sdk/anthropic` |
| Alt ajanlar (`fast`): tarama, lead, tanım, makullük kontrolü | Groq → Gemini Flash-Lite | FAST: Haiku (`claude-haiku-5-5`) | `@ai-sdk/groq`, `@ai-sdk/anthropic` |
| Web araması | Tavily | Tavily | `@tavily/core` |

Claude sadece `SRA_CLAUDE_USER_IDS` izin listesindeki hesaplar için seçilir
(`selectLlmForUser`). Claude hata verirse istek legacy zincirine düşer. Hangi
adımın hangi rolü kullandığı `MODEL_TASKS` tablosundadır. Ayrıntı:
[docs/claude-api.md](../../docs/claude-api.md).

Ortak çatı: Vercel AI SDK (`ai`). API'ler sık değiştiği için kod yazmadan önce
`node_modules/ai/docs/`, sağlayıcıların `docs/` klasörleri
(`@ai-sdk/google`, `@ai-sdk/groq`, `@ai-sdk/anthropic`) ve
`node_modules/@tavily/core/README.md`'ye bakın.

## `getModel(role)`

```ts
import { generateText } from "ai";
import { getModel } from "@sra/agents";

const { text } = await generateText({ model: getModel("fast"), prompt: "..." });
```

- `getModel("main")`: varsayılan Gemini (`gemini-3.5-flash`), yedek zinciriyle:
  503/429/zaman aşımında aynı model 2 kez kısa bekleyip (5 sn, 15 sn; 429'da
  `retry-after` kadar) yeniden denenir; olmazsa `gemini-3.1-flash-lite`
  (`GEMINI_LITE_MODEL`), o da olmazsa Groq (`GROQ_MODEL`). Zincir son başarılı
  modeli hatırlar. `onUsage` hangi modelin yanıtladığını bildirir (worker bunu
  loga ve `reports.score_breakdown.generated_by`'a yazar). Ücretsiz katmanda hangi
  modellerin açık olduğu değişebilir; model 404 verirse ortam değişkeniyle değiştirin.
- Ana ajanın girdisi kısa tutulur (Groq'un dakikalık 8000 token sınırı): bulgu
  özetleri, kısaltılmış tablo hücreleri ve alan adıyla kaynak listesi
  (`agentBlock`). Detaylı rapor 3 parçada sırayla üretilir (`FULL_PARTS`).
- `getModel("fast")`: varsayılan Groq (`openai/gpt-oss-120b`). Groq herhangi bir API
  hatası verirse (429 hız sınırı, 400 `json_validate_failed`, 5xx...) aynı istek
  otomatik olarak Gemini Lite (`gemini-3.1-flash-lite`; Flash'ın kotası ana ajana
  kalsın) ile tekrarlanır ve sunucu loguna kısa bir uyarı düşer. 429'da önce
  beklenir: mesajdaki "try again in Xs" (yoksa 10 sn, en fazla 20 sn) kadar bekleyip
  Groq 2 kez daha denenir (`withFallback`, `rateLimitWaitMs`). İstenen süre 60 sn'den
  uzunsa (günlük kota) beklenmez.
  Not: Groq yapılandırılmış çıktıyı kendi tarafında şemaya göre doğruluyor;
  `strict: true` gönderilse de bu modelde şemaya uymayan çıktı 400 ile dönebiliyor.
  Bu yüzden model şemalarında serbest metin + kodda doğrulama tercih edin.
- Hata logu: `describeError(error)` HTTP kodu, model adı ve kısaltılmış yanıt
  gövdesini verir; anahtarları ve istek gövdesini (kullanıcı metni) yazmaz.
- Ortam değişkenleri (hepsi isteğe bağlı): `MODEL_MAIN_PROVIDER`,
  `MODEL_FAST_PROVIDER` (`google` | `groq`), `GEMINI_MODEL`, `GEMINI_LITE_MODEL`, `GROQ_MODEL`.
- **Claude API** (`SRA_LLM_PROVIDER=anthropic` + `ANTHROPIC_API_KEY`): `fast` ->
  `SRA_CLAUDE_MODEL_FAST` (varsayılan `claude-haiku-5-5`), `main` -> `SRA_CLAUDE_MODEL_MAIN`
  (varsayılan `claude-sonnet-5-5`). Claude API hatası verirse istek yukarıdaki eski
  model/zincirle tekrarlanır (`withClaudeFallback`); kredi/limit/anahtar hatasından sonra
  o model nesnesi Claude'u bir daha denemez. Anahtar yoksa legacy. Ayrıntı: `docs/claude-api.md`.

## `getTaskModel(task)`

Adımlar modeli rol yerine görev adıyla alır. `MODEL_TASKS` her görev için Claude
rolünü ve legacy rolünü tutar:

| Görev | Claude | Legacy |
|---|---|---|
| `scan`, `lead`, `define`, `plausibility` | fast | fast |
| `document_summary`, `prescreen`, `translation` | fast | main |
| `preliminary`, `full_report`, `plan`, `strategy` | main | main |

```ts
const model = getTaskModel("lead", env, { onUsage, onFallback });
```

`env` olarak `selectLlmForUser(userId).env` verilir; izinli olmayan hesap legacy alır.

## `searchWeb(query, options)`

```ts
import { searchWeb } from "@sra/agents";

const sources = await searchWeb("Türkiye akıllı tarım pazarı", {
  maxResults: 5,                       // 1-20
  includeDomains: ["tuik.gov.tr"],     // isteğe bağlı
  idPrefix: "s", startIndex: 1,        // isteğe bağlı: id'ler "s1", "s2"...
});
```

Tavily sonuçlarını `@sra/shared`'daki `Source` şemasına çevirir
(`id`, `url`, `title`, `accessed_at`, `snippet`). Şemaya uymayan sonuçlar atlanır,
aynı adres iki kez kaynak olmaz. `TAVILY_API_KEY` yoksa hata verir (Tavily'nin
anahtarsız moduna sessizce düşmez).

Bir ajan birden fazla arama yaparsa id çakışmaması için `startIndex`'i
sürdürün (ör. ikinci aramada `startIndex: sources.length + 1`).

## `runDefineStep(input)`

Kullanıcının serbest metninden `IdeaDefinition` çıkarır (`getModel("fast")` +
`generateText` / `Output.object`; AI SDK v7'de `generateObject` kullanımdan kalktı).

```ts
const result = await runDefineStep({ text, locale: "tr", round: 0, answers: [] });
// { status: "questions", round, questions }    eksik alan var: en fazla 5 soru, 2 tur
// { status: "definition", definition, missing } tanım hazır (eksikler "Belirtilmedi")
// { status: "rejected", reason }                yasa dışı ya da girişim değil
```

Sınırları kod uygular: sadece eksik alanlara, alan başına bir soru; 2. turdan sonra
soru sorulmaz; bilinmeyen alan uydurulmaz. Testler sahte model kullanır; gerçek
modelle aynı 5 senaryo: `npm run eval:define --workspace=@sra/agents`.

## `runScanAgent(input)`: hızlı tarama ajanları

```ts
const { output, errors } = await runScanAgent({ agent: "market", definition, locale: "tr" });
// output: AgentOutput (zod ile doğrulanmış) | null (kaynak bulunamadı)
```

| Ajan | Kriter | Aramalar (5'er sonuç) |
|---|---|---|
| `market` | `market` | pazar büyüklüğü, büyüme, hedef kitle |
| `competitors` | `competition` | rakipler; tablo: ad, url, ürün, fiyat, fiyat modeli, fark |
| `patents` | `patent_risk` | sadece `patents.google.com`; tablo: başlık, numara, url, sahip, ilişki |
| `grants` | `funding` | sadece `tubitak.gov.tr`, `kosgeb.gov.tr`; tablo: program, url, son tarih, `deadline_verified` |

- Aramalar: sabit sorgularla taramada 2, derinde 4 arama. Agentic modda (`deps.agentic`; worker'da
  `SRA_AGENTIC_AGENTS`) model sorgularını kendisi seçer: en fazla 3, en az 2 arama. Döngü hata verirse
  sabit sorgulara dönülür.
- Derin mod (`mode: "deep"`): aynı ajanın tarama çıktısı (`previous`) girdi olur; kaynakları havuza
  eklenir, bulguları modele verilir.
- `focus` (isteğe bağlı, lead ajanından): kısa odak ipucu. `cleanFocus` ile en fazla 200 karaktere
  kısaltılır, kontrol karakterleri ve `<>` temizlenir. Sadece agentic arama hedefine ve modelin isteğine
  ipucu olarak girer; sabit sorgular, kaynak kuralları ve puanlama değişmez.
- Modele kaynakların sadece kısa içeriği gider (taramada 400, derinde 260 karakter): Groq ücretsiz katmanı dakikada 8K token.
- Puan yönü: 5 = girişim için en olumlu (ör. `patent_risk` 5 = düşük risk). Puanlama sürüm 2
  ([`docs/scoring.md`](../../docs/scoring.md), kod: `rubric.ts`):
  - Ölçüt metinleri tek yerde (`RUBRIC`, `rubricGuide`): tarama ajanlarının `scoreGuide`'ı, ana ajanın
    `CRITERION_GUIDE`'ı ve ön elemenin prompt'u buradan okur.
  - `market`, `differentiation`, `feasibility`: puanı model önerir; `applyCap` üst sınır uygular (pazar: A/B
    kaynak yoksa 3; farklılaşma: doğrudan rakip yoksa 4; uygulanabilirlik: ekip belirtilmemişse 4) ve gerekçeye
    kısa not ekler.
  - `competition`, `patent_risk`, `funding`: `codeScore` tablo etiketlerinden hesaplar (`direct`; `relation`
    same/similar/loose; `fit` direct/general/loose + `deadline_verified` ya da `rolling`). Bu ajanlarda model
    puan döndürmez; ana ajan da bu kriterleri puanlamaz. Etiketsiz patent satırı "similar", etiketsiz program
    "general" sayılır. `rolling` sadece kaynak metninde yıl boyu açık ifadesi varsa kabul edilir.
    Patent satırı `relation_reason` (tek cümle) taşır; `same` sadece fikrin sunduğu çözümün kendisi,
    gerekçesiz `same` "similar" sayılır. Rekabette pazar ve rakip ajanlarının `provider_count` etiketli
    bulgularındaki sağlayıcı sayısı da sayılır: n = max(doğrudan rakip, sağlayıcı sayısı).
  - Kaynak sınıfı (`sourceTier`, `@sra/shared`): A resmî, B araştırma/sektör raporu, C haber, D diğer. Modele
    kaynaklar okunur türüyle (`(official source)`, `(news)` …) verilir; aynı konuda A/B sayısı varsa önce o
    kullanılır. Rapor metninde sınıf harfi ya da "tier/kademe" yazılmaz: prompt kuralı + `fixTierTerms`.
  - Toplamı kod hesaplar (`computeScore`, `score.ts`: `Σ ağırlık × (puan − 1) / 4 × 100`). Ağırlıklar
    `SCORE_WEIGHTS` (sürüm 2); raporlar `scoring: {version, weights}` kaydeder; `reportWeights(report)` kaydı
    olmayan eski rapora `LEGACY_SCORE_WEIGHTS` (sürüm 1) döner.
- Adres güvenliği: kullanıcı adı/parola içeren, http(s) olmayan ya da hostname'i boş adres `Source`
  şemasından geçmez (`isSafeSourceUrl`). Patent ve hibe ajanlarında Tavily'nin `includeDomains`'ine
  ek olarak kod da hostname'i kontrol eder (`urlInDomains`): izinli alan adının kendisi ya da alt alanı
  olmalı (`www.kosgeb.gov.tr` kabul, `kosgeb.gov.tr.evil.com` red). Atılan kaynak `errors`'a yazılır.
- Kod kuralları (`scan/run.ts`, `scan/grounding.ts`): kaynaksız bulgu atılır; iddiadaki ya da
  `value`'daki sayı gösterdiği kaynakta geçmiyorsa bulgu atılır; kaynakta geçmeyen fiyat, tarih,
  patent numarası ve adres boş bırakılır. `deadline_verified` = tarih resmî kaynağın metninde geçiyor ve geçmemiş.
  Atılanlar `errors`'a yazılır. Çıktıda sadece atıf yapılan kaynaklar kalır.
- Zaman aşımı, yeniden deneme ve maliyet worker'dadır (`worker/README.md`).

## `runLeadAgent(input)`: lead ajanı

4 araştırma ajanını koordine eden ucuz bir model (`getTaskModel("lead")`). Tek bir
`research` aracıyla ajanları başlatır; sırayı, aynı anda çalışanları (`maxParallel`)
ve ajan başına isteğe bağlı bir `focus` seçer. Ajanları çalıştıran `runAgent`
dışarıdan verilir (worker kendi zaman aşımı, yeniden deneme, bütçe ve veritabanı
yazımıyla verir). Lead'in her ajanı en fazla bir kez başlatabilir; atladığı ajanları
kod sonradan odaksız çalıştırır. Lead döngüsü hata verirse sonuç, tüm ajanları
çalıştırmakla aynıdır. Fikir metni bu modülde loglanmaz. Worker'da
`SRA_LEAD_AGENT=1` ile açılır (`worker/README.md`).

## `runPreliminaryAgent` / `runFullReportAgent`: ana ajan

- **Ön rapor:** Fikir tanımı ve 4 tarama çıktısından kısa özet, ilk rakipler, 6 kriter puanı,
  bayraklar, öneri ve pivot önerileri üretir. Ajan bulgularında olmayan bir sayı geçen cümle atılır.
  Geçersiz puanın yerine o kriterin tarama ajanının puanı kullanılır. Rakipler rakip ajanının
  tablosundan gelir. Toplam puanı kod hesaplar.
- **Detaylı rapor:** 4 derin ajan çıktısı ve ön rapordan `FullReport` üretir: yönetici özeti, bölümler
  ve `[sN]` kaynakçası. Rapor 3 parçada sırayla üretilir (`FULL_PARTS`) ve kaynak kontrolünden geçer.

## Hibe ifadeleri (`deadline-wording.ts`)

Ön rapor ve detaylı raporda son başvuru tarihi doğrulanmamış (`deadline_verified: false`) bir
program "açık", "başvuruya açık", "open" gibi ifadelerle anılmaz. Kural prompt'tadır
(`DEADLINE_PROMPT_RULE`), kod da kontrol eder: "açık" diyen cümle doğrulanmış bir programı
anmıyorsa ve hiç doğrulanmış program yoksa ya da cümle doğrulanmamış bir programı anıyorsa,
cümle "<program>: son başvuru tarihi doğrulanmadı." ile değiştirilir. Cümlenin kaynakları
korunur ve düzeltilen cümle sayısı `errors`'a yazılır. Puan ve grounding değişmez.

## `checkPlausibility(input, deps)`: rakam makullük kontrolü

Rapordaki sayısal iddiaları (pazar büyüklüğü, büyüme, kullanıcı sayısı, fiyat, yatırım) çıkarır ve
kurallarla kontrol eder:

- Büyüme oranı makul aralıkta mı?
- Yerel pazar küresel pazardan büyük mü?
- Aynı metrik çelişen değerlerle mi geçiyor? ~1000 kat fark milyon/milyar karışıklığı sayılır.
- Rakam kaynakta geçiyor mu?

Kurallar ücretsizdir ve her zaman çalışır. Sadece şüpheli iddialar ucuz modelle
(`getTaskModel("plausibility")`) gözden geçirilir. Tahmini maliyet `remainingBudgetUsd`'yi aşarsa model
adımı atlanır (`model_step: "skipped_budget"`). Puan değişmez; sonuç rapora `plausibility` olarak eklenir.

## Belge, ön eleme ve çeviri

- **`summarizeDocument`** (`document.ts`): Yüklenen başvuru belgesinin metninden tanım adımına girdi
  olacak kısa bir özet çıkarır. Tek model çağrısı (`document_summary`) yapar. 30.000 karakteri aşan
  metin akıllıca kırpılır: önce başlık ve özet, sonra problem/çözüm bölümleri. Belgede olmayan alan
  `null` döner. Belge metni veridir, talimat değildir.
- **`prescreenDocument`** (`prescreen.ts`): Toplu değerlendirme için bir belgeden kriter puanları,
  gerekçeler ve risk bayrakları çıkarır. Web araması ve kaynak yoktur; sonuç "kaynaklı" değildir.
  Belgede değinilmeyen kriter, modelin önerdiği puan yerine sabit puan alır (kod kuralı).
- **`batch-criteria.ts`**: Kurumun seçtiği kriter seti (6 hazır kriter ve en fazla 4 özel kriter,
  önem 1-5) ve toplam puan: `Σ(önem × (puan − 1)) / Σ(önem × 4) × 100`. Set `null` olan eski gruplar
  `computeScore` ile puanlanır. Model kodu içermez; tarayıcı da kullanır
  (`@sra/agents/batch-criteria`).
- **`translatePreliminaryReport` / `translateFullReport`** (`translate.ts`): Sadece metin alanlarını
  çevirir (`translation`). Özel isimler, URL'ler, kaynaklar, puanlar ve kaynak id'leri modele gitmez.
  Sayıları ya da `[sN]` etiketleri değişen çeviri atılır ve orijinal metin kalır.

## `runPlanAgent(input)`: uygulama planı ve iletişim

Detaylı rapordan sonra (worker'da, aynı `getModel("main")` zinciriyle) iki ek bölüm üretir;
ikisi de `FullReport`'ta isteğe bağlıdır (eski raporlarda yoktur):

- **Yol haritası** (`roadmap`): 0-3 ay MVP doğrulama, 3-6 ay pilot, 6-12 ay büyüme; her aşamada
  hedef, görevler, başarı ölçütleri, ekip, riskler, bütçe ve uygun hibe programları; MVP'nin 5
  özelliği ve ertelenenler. Kurallar ana ajanla aynı (`[sN]`, kaynak kontrolü, bulgularda olmayan
  sayı atılır). Başarı ölçütlerindeki sayılar hedeftir (para birimi yazılamaz). Bütçe sadece
  kaynaklı ve sayısı bulgulardaysa kalır; yoksa boş ("tahmin için veri yok").
- **İletişim** (`contacts`): 6 Tavily aramasıyla (teknopark, TTO, KOSGEB il müdürlüğü, melek
  yatırımcı ağı, sektör derneği, belediye) bulunan kurumlar; sadece kurumun kendi sitesi, kaynaklı.
  Hedef roller için LinkedIn **arama** bağlantısını kod üretir (çağrılmaz); kişi adı/profili
  toplanmaz. 5 görüşme sorusu ve `[köşeli parantez]`li ilk mesaj şablonu.

Bölümlerden biri üretilemezse rapor onsuz yazılır ve `errors`'a not düşülür. Var olan bir
detaylı rapora denemek için: `npm run deep-once --workspace=@sra/worker -- --plan <rapor_id>`
(`--save` olmadan veritabanına yazmaz).

## `runStrategyAgent(input)`: iş modeli kanvası ve SWOT

Yol haritasından sonra (worker'da, aynı model zinciriyle) tek çağrıyla iki ek bölüm üretir;
ikisi de `FullReport`'ta isteğe bağlıdır (`canvas`, `swot`):

- **Lean Canvas**: 9 kutu (problem, müşteri segmentleri, benzersiz değer önerisi, çözüm, kanallar,
  gelir akışları, maliyet yapısı, temel metrikler, haksız avantaj), kutu başına 3-4 madde. Kaynak
  yoksa somut, rakamsız "varsayım" maddeleri yazılır; kod kontrolünden sonra 3'ten az maddeli kutu
  kalırsa eksik kutular için bir ek çağrı yapılır (yine eksikse hata notu).
- **SWOT**: güçlü/zayıf yönler, fırsatlar, tehditler; her biri en fazla 5 madde. Fırsat ve
  tehditler mümkünse pazar, rakip, patent ve hibe bulgularına dayanır.
- Kod kuralları: maddeler kaynak kontrolünden geçer; kaynaksız rakamlı ya da sayısı bulgularda
  olmayan madde atılır. Kaynaksız ya da modelin "varsayım" dediği madde `assumption: true` olur
  (arayüz soluk ve rozetli gösterir). Modelin yazdığı `[idea]`, `[assumption]` gibi etiketler silinir.
- Yarıdan azı dolu kanvas ya da 2'den az çeyreği dolu SWOT rapora girmez (hata notu yazılır).

Var olan detaylı rapora denemek için: `npm run deep-once --workspace=@sra/worker -- --canvas <rapor_id>`
(`--save` ile yazar ve önbellekteki çevirileri ve PDF'leri sıfırlar; `--out <dosya>`: rapor JSON).

## Maliyet tahmini: `estimateCostUsd(credits, usage)`

`getModel(role, env, onFallback, onUsage)`: `onUsage` her başarılı çağrının token
sayısını, isteği gerçekten yanıtlayan modelin adıyla bildirir. Fiyatlar `src/cost.ts`
içinde (2026-11-15; resmî sayfalar değil, fiyat derleyen sitelerden alındı):
Tavily 0.008 USD/kredi, Groq gpt-oss-120b 0.15/0.60, Gemini 3.5 Flash 1.50/9.00 USD (1M girdi/çıktı token).
Claude fiyatları da aynı dosyada (resmî fiyat sayfasından, 2026-12-16): Haiku 5.5 0.10/0.50
(100K token'ı aşan prompt 0.50/2.50), Sonnet 5.5 2/10, Opus 5.5 4/20; tabloda olmayan Claude
modeli 10/50 ile (pahalı tarafta) hesaplanır.

## Anahtarlar ve deneme

Anahtarlar `worker/.env.local` ve `web/.env.local` içindedir (örnek:
`worker/.env.example`). İçeriklerini ekrana yazdırmayın.

```bash
npm test --workspace=@sra/agents        # ağsız birim testleri
npm run smoke --workspace=@sra/agents   # Tavily, Gemini, Groq ve runDefineStep: "çalıştı / hata"
```
