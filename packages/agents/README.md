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

- `getModel("main")`: varsayılan Gemini (`gemini-3.5-flash`). Ücretsiz katmanda hangi modellerin açık
  olduğu değişebilir; model 404 veya zaman aşımı verirse `GEMINI_MODEL` ile değiştirin.
- `getModel("fast")`: varsayılan Groq (`openai/gpt-oss-120b`). Groq hız sınırına
  takılırsa (HTTP 429) aynı istek otomatik olarak Gemini ile tekrarlanır.
- Ortam değişkenleri (hepsi isteğe bağlı): `MODEL_MAIN_PROVIDER`,
  `MODEL_FAST_PROVIDER` (`google` | `groq`), `GEMINI_MODEL`, `GROQ_MODEL`.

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

## Anahtarlar ve deneme

Anahtarlar `worker/.env.local` ve `web/.env.local` içindedir (örnek:
`worker/.env.example`). İçeriklerini ekrana yazdırmayın.

```bash
npm test --workspace=@sra/agents        # ağsız birim testleri
npm run smoke --workspace=@sra/agents   # üç servisi birer kez dener: "çalıştı / hata"
```
