# Startup Research Agent

**Project 10 – AI-powered startup feasibility research agent**

## 🇹🇷 Proje hakkında

Startup Research Agent, bir girişim fikrinin fizibilitesini araştıran yapay zekâ destekli bir ajan sistemidir. Kullanıcı fikrini tanımlar; ajanlar pazar büyüklüğü, rakipler, patent riski ve hibe/fon olanaklarını web üzerinden araştırır. Önce hızlı bir tarama ve ön rapor sunulur; kullanıcı fikri eler, iyileştirir veya kabul eder. Kabul edilen fikir için derin araştırma yapılır ve her iddiası kaynaklı bir fizibilite raporu (web + PDF) hazırlanır. Arayüz Türkçe ve İngilizcedir.

## 🇬🇧 About

Startup Research Agent is an AI-powered agent system that researches the feasibility of a startup idea. The user describes the idea; agents research market size, competitors, patent risk and grant/funding opportunities on the web. A quick scan and preliminary report come first; the user then drops, refines or accepts the idea. Accepted ideas get a deep research pass and a feasibility report (web + PDF) in which every claim is backed by a source. The interface is available in Turkish and English.

## Gereksinimler / Requirements

- [Node.js 24](https://nodejs.org/)
- [Git](https://git-scm.com/)
- Bir Supabase projesi (değerleri proje sahibinden alın) / A Supabase project
- Ücretsiz API anahtarları / Free API keys: [Tavily](https://app.tavily.com) (web araması / web search), [Google AI Studio](https://aistudio.google.com/apikey) (Gemini), [Groq](https://console.groq.com/keys)

## Kurulum / Setup

```bash
# 1. Repoyu klonla / Clone the repo
git clone https://github.com/nazardasci/startup-research-agent.git
cd startup-research-agent

# 2. Bağımlılıkları kur (kök dizinde, tüm paketler için) / Install dependencies
npm install

# 3. Ortam değişkenleri dosyasını oluştur / Create the env file
cp web/.env.example web/.env.local
```

`web/.env.local` dosyasını açıp Supabase değerlerini girin (Supabase Dashboard → Project Settings → API Keys):

```
NEXT_PUBLIC_SUPABASE_URL=https://<proje-kodu>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SECRET_KEY=sb_secret_...
```

> ⚠️ URL'nin sonuna `/rest/v1/` eklemeyin. `.env.local` dosyası Git'e girmez; asla commit etmeyin.

Araştırma ajanlarının anahtarlarını aynı dosyaya ve `worker/.env.local`'a ekleyin / Add the AI keys to both files:

```bash
cp worker/.env.example worker/.env.local
```

```
TAVILY_API_KEY=tvly-...
GOOGLE_GENERATIVE_AI_API_KEY=...
GROQ_API_KEY=gsk_...
```

Anahtarları denemek için (sadece "çalıştı / hata" yazar) / To test the keys (prints only "works / error"):

```bash
npm run smoke --workspace=@sra/agents
```

```bash
# 4. Uygulamayı başlat / Start the app
cd web
npm run dev
```

Araştırma işlerini çalıştırmak için ayrı bir terminalde worker'ı başlatın
(`worker/.env.local` gerekir: `SUPABASE_URL`, `SUPABASE_SECRET_KEY` ve üç AI anahtarı) /
Start the worker in a second terminal to run research jobs:

```bash
npm run worker            # 2 sn'de bir kuyruğa bakar; Ctrl+C: çalışan işi bitirip çıkar
npm run worker -- --once  # kuyruktaki işleri bitirip çıkar / process the queue and exit
```

Ayrıntı / Details: [worker/README.md](worker/README.md)

Tarayıcıda açın / Open in the browser:

- http://localhost:3000/tr (Türkçe)
- http://localhost:3000/en (English)

Değişiklikten sonra kontrol / Checks before committing (kök dizinde / from the root):

```bash
npm run lint
npm test
```

## Demo için çalıştırma / Running the demo

İki terminal gerekir / Two terminals (kök dizinde / from the root):

| Terminal | Komut / Command | Ne yapar / What it does |
|---|---|---|
| Local (2) | `npm run dev` | Web uygulaması: http://localhost:3000/tr |
| Local (4) | `npm run worker` | Araştırma işlerini (tarama, derin araştırma, rapor) kuyruktan alıp çalıştırır |

Worker çalışmıyorsa fikirler "kuyrukta" bekler; web tek başına rapor üretmez. /
Without the worker, jobs stay queued.

Gerekli anahtarlar / Required keys (değerleri `.env.example` dosyalarını kopyalayıp doldurun; içerikleri paylaşmayın, ekrana yazdırmayın):

- `web/.env.local`: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `TAVILY_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY`
- `worker/.env.local`: `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `TAVILY_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY`

Veritabanı: `supabase/migrations/` altındaki tüm SQL dosyaları Supabase SQL Editor'de sırayla çalıştırılmış olmalı. /
All migrations must be applied.

Model yedekleri / Model fallbacks (anahtar dışında ayar gerekmez):

- Ana ajan (ön rapor, detaylı rapor, rapor çevirisi): **Gemini Flash** → meşgul (503), kota dolu (429) veya zaman aşımında 2 kez yeniden dener → **Gemini Flash-Lite** → **Groq** (`openai/gpt-oss-120b`). Gemini kotası dolarsa iş durmaz, yedek modelle devam eder; kullanılan model raporun kaydına ve worker loguna yazılır.
- Alt ajanlar ve fikir tanımı: **Groq**; Groq hata verirse istek **Gemini** ile tekrarlanır.
- Yedeğe geçiş işi yavaşlatabilir (Gemini Flash meşgulken detaylı rapor birkaç dakika uzar). Modeller isteğe bağlı olarak `GEMINI_MODEL`, `GEMINI_LITE_MODEL`, `GROQ_MODEL` ile değiştirilebilir (`worker/.env.example`).

Demo sırasında / During the demo:

- Rapor arayüz dilinden farklı bir dilde üretildiyse ilk açılışta çevrilir ("Rapor Türkçeye çevriliyor…"); çeviri saklanır, ikinci açılış anında gelir.
- PDF arayüz dilinde üretilir ve dil başına bir kez saklanır.
- Derin araştırma (Kabul et) ücretsiz katmanlarda birkaç dakikadan 15 dakikaya kadar sürebilir; demoda hazır bir detaylı rapor göstermek daha güvenlidir.

## Klasör yapısı / Project structure

```
startup-research-agent/
├── web/                  # Next.js 16 uygulaması (arayüz, API, rapor, PDF)
│   ├── messages/         # tr.json, en.json — arayüz metinleri
│   └── src/
│       ├── app/[locale]/ # /tr ve /en sayfaları
│       ├── i18n/         # next-intl ayarları
│       ├── lib/supabase/ # Supabase istemcileri (browser, server, admin)
│       └── proxy.ts      # dil yönlendirmesi
├── worker/               # Araştırma işlerini çalıştıran arka plan servisi
├── mobile/               # Expo telefon uygulaması (kurulum: mobile/README.md)
├── packages/
│   ├── agents/           # Araştırma ajanları (Vercel AI SDK: Gemini + Groq, Tavily araması)
│   └── shared/           # Ortak zod şemaları ve tipler
├── supabase/             # Veritabanı şeması ve migration'lar
├── docs/                 # Proje dokümanları
└── CLAUDE.md             # Proje kuralları ve rehber
```

## Takım / Team

- **Nazar**: `web/`, `supabase/`
- **Eda**: `worker/`, `packages/agents/`
