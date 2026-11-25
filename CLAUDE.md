# CLAUDE.md

Bu dosya, bu repoda çalışan Claude Code oturumları ve takım üyeleri için proje rehberidir.

## Proje özeti

**Startup Research Agent** (Project 10): Kullanıcının girişim fikrini alıp pazar, rakip, patent ve hibe/fon araştırması yapan, kaynaklı bir fizibilite raporu (web + PDF) üreten yapay zekâ ajan sistemi. 2 kişilik ders projesi. Arayüz Türkçe ve İngilizce.

## Akış

1. **Tanım**: Kullanıcı fikrini `IdeaDefinition` şemasına göre girer.
2. **Hızlı tarama** (`mode: "scan"`): Ajanlar (market, competitors, patents, grants) kısa bir ön araştırma yapar.
3. **Ön rapor**: Tarama bulguları ve ön puanlar kullanıcıya gösterilir.
4. **Karar**: Kullanıcı fikri **eler**, **iyileştirir** (tanımı güncelleyip taramaya döner) veya **kabul eder**.
5. **Derin araştırma** (`mode: "deep"`): Kabul edilen fikir için ayrıntılı araştırma.
6. **Rapor + PDF**: Kaynaklı nihai rapor web'de gösterilir ve PDF olarak indirilir.

## Klasörler ve sorumlular

| Klasör | İçerik | Sorumlu |
|---|---|---|
| `web/` | Next.js uygulaması (arayüz, API, rapor sayfaları, PDF) | Nazar |
| `supabase/` | Veritabanı şeması, migration'lar, RLS kuralları | Nazar |
| `mobile/` | Expo (React Native) telefon uygulaması: giriş, raporlar (`mobile/README.md`) | Nazar |
| `worker/` | Araştırma işlerini (job) arka planda çalıştıran servis | Eda |
| `packages/agents/` | Araştırma ajanlarının kodu ve prompt'ları | Eda |
| `packages/shared/` | Ortak zod şemaları ve tipler (`IdeaDefinition`, `Source`, `Finding`, `CriterionScore`, `AgentOutput`) | Ortak |
| `docs/` | Proje dokümanları | Ortak |

Başkasının klasöründe büyük değişiklik yapmadan önce ona haber verin. `packages/shared` şemalarındaki değişiklikler iki tarafı da etkiler.

## Teknoloji

- **Next.js 16** (App Router, Turbopack, `cacheComponents` açık): `web/AGENTS.md` dosyasına bakın. Bu sürümde API'ler eğitim verisinden farklı olabilir; kod yazmadan önce `node_modules/next/dist/docs/` içindeki ilgili rehberi okuyun. Middleware dosyasının adı `proxy.ts`.
- **next-intl**: `/tr` ve `/en` rotaları, varsayılan dil Türkçe. Metinler `web/messages/tr.json` ve `en.json` içinde; kodda sabit metin yazılmaz. Yeni metin eklerken iki dosyayı birlikte güncelleyin.
- **Supabase**: Veritabanı ve kimlik doğrulama. İstemciler `web/src/lib/supabase/` içinde (`client.ts` tarayıcı, `server.ts` sunucu, `admin.ts` secret key ile, sadece sunucu).
- **Yapay zekâ servisleri (ücretsiz katmanlar)**: ana ajan **Gemini Flash**, alt ajanlar ve fikir tanımı **Groq**, web araması **Tavily**. Kod tarafında **Vercel AI SDK** (`ai`, `@ai-sdk/google`, `@ai-sdk/groq`) ve `@tavily/core`. Ajanlar modeli doğrudan oluşturmaz; `packages/agents` içindeki `getModel("main" | "fast")` ve `searchWeb()` kullanılır (ayrıntı: `packages/agents/README.md`). Groq bir API hatası verirse (429, 400 `json_validate_failed`, 5xx) istek otomatik Gemini ile tekrarlanır; hataları `describeError()` ile logla (anahtar yazmaz). Bu paketlerin API'leri sık değişir; kod yazmadan önce `node_modules/ai/docs/` ve sağlayıcıların `docs/` klasörlerine bakın.
- **react-pdf**: Rapor PDF'i.
- **zod**: Ajan çıktıları ve form verisi `packages/shared` şemalarıyla doğrulanır.
- npm workspaces (`web`, `worker`, `mobile`, `packages/*`), Node.js 24.

## Değişmez kurallar

1. **Her iddia kaynaklı.** Her `Finding` en az bir `source_id` taşır ve bu id aynı `AgentOutput.sources` listesinde bulunur (şema bunu zorunlu kılar).
2. **Rapordaki sayılar sadece `findings`'ten gelir.** Rapor metnine bulgularda olmayan bir sayı yazılmaz; LLM rapor yazarken yeni sayı üretmez.
3. **Fizibilite puanını kod hesaplar.** LLM sadece kriter bazında `CriterionScore` (1-5, gerekçe, kaynak) üretir; toplam puan deterministik kodla hesaplanır.
4. **Her rapora bütçe limiti.** Her araştırma işinin bir maliyet üst sınırı vardır; ajanlar `cost_usd` raporlar ve limit aşılınca iş durur (`status: "partial"`).
5. **Uydurma veri yasak.** Bilgi bulunamazsa uydurulmaz; boş bırakılır, `confidence: "low"` verilir veya `errors`'a yazılır. Test ve örneklerdeki sahte veriler açıkça örnek olarak işaretlenir.
6. **`.env` dosyaları asla commit edilmez.** Sadece `.env.example` (boş değerlerle) repoda tutulur. Anahtarlar `web/.env.local` ve `worker/.env.local` içindedir; bu dosyaların içeriği ekrana yazdırılmaz, loglanmaz. Secret key (`SUPABASE_SECRET_KEY` vb.) asla `NEXT_PUBLIC_` önekiyle kullanılmaz ve tarayıcı koduna girmez; secret kullanan dosyalar `import "server-only"` ile başlar.

## Komutlar (kök dizinden)

```bash
npm install          # tüm workspace bağımlılıkları
npm run dev          # web uygulaması (localhost:3000)
npm run build        # web production build
npm run lint         # web ESLint
npm test             # tüm paketlerin testleri (node --test)
npm run typecheck    # paketlerin TypeScript kontrolü
npm run worker       # araştırma worker'ı (kuyruktaki işleri çalıştırır; --once: bitirip çık)
npm run mobile       # Expo geliştirme sunucusu (telefonda Expo Go ile QR; --tunnel: ağ engellerse)
```

## Çalışma notları

- Commit'ten önce `npm run lint` ve `npm test` çalıştırın.
- Windows'ta arka planda başlatılan `npm run dev` durdurulduğunda Node süreci 3000 portunda açık kalabilir. Bu durumda tüm sayfalarda "Jest worker encountered 2 child process exceptions" hatası görülür. Sunucuyu durdurduktan sonra portu kontrol edin.
