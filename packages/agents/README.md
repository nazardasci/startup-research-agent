# @sra/agents

Araştırma ajanlarının kodu. Ajanlar modeli ve web aramasını doğrudan değil,
bu paketteki iki fonksiyonla kullanır.

## Servisler (ücretsiz katmanlar)

| Görev | Servis | Paket |
|---|---|---|
| Ana ajan (`main`) | Gemini Flash | `@ai-sdk/google` |
| Alt ajanlar ve fikir tanımı (`fast`) | Groq | `@ai-sdk/groq` |
| Web araması | Tavily | `@tavily/core` |

Ortak çatı: Vercel AI SDK (`ai`). API'ler sık değiştiği için kod yazmadan önce
`node_modules/ai/docs/`, `node_modules/@ai-sdk/google/docs/`,
`node_modules/@ai-sdk/groq/docs/` ve `node_modules/@tavily/core/README.md`'ye bakın.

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

| Ajan | Kriter | Aramalar (2 x 5 sonuç) |
|---|---|---|
| `market` | `market` | pazar büyüklüğü, büyüme, hedef kitle |
| `competitors` | `competition` | rakipler; tablo: ad, url, ürün, fiyat, fiyat modeli, fark |
| `patents` | `patent_risk` | sadece `patents.google.com`; tablo: başlık, numara, url, sahip, ilişki |
| `grants` | `funding` | sadece `tubitak.gov.tr`, `kosgeb.gov.tr`; tablo: program, url, son tarih, `deadline_verified` |

- Modele kaynakların sadece kısa içeriği gider (400 karakter): Groq ücretsiz katmanı dakikada 8K token.
- Puan yönü: 5 = girişim için en olumlu (ör. `patent_risk` 5 = düşük risk). Puanı LLM verir; toplamı kod hesaplayacak.
- Kod kuralları (`scan/run.ts`, `scan/grounding.ts`): kaynaksız bulgu atılır; iddiadaki ya da
  `value`'daki sayı gösterdiği kaynakta geçmiyorsa bulgu atılır; kaynakta geçmeyen fiyat, tarih,
  patent numarası ve adres boş bırakılır. `deadline_verified` = tarih resmî kaynağın metninde geçiyor ve geçmemiş.
  Atılanlar `errors`'a yazılır. Çıktıda sadece atıf yapılan kaynaklar kalır.
- Zaman aşımı, yeniden deneme ve maliyet worker'dadır (`worker/README.md`).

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
