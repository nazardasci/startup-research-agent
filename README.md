# Startup Research Agent

**Project 10 – AI-powered startup feasibility research agent**

Canlı / Live: **https://startup-research-agent-pi.vercel.app**

## 🇹🇷 Proje hakkında

Startup Research Agent, bir girişim fikrinin fizibilitesini araştıran yapay zekâ destekli bir ajan sistemidir. Kullanıcı fikrini tanımlar; ajanlar pazar büyüklüğü, rakipler, patent riski ve hibe/fon olanaklarını web üzerinden araştırır. Önce hızlı bir tarama ve ön rapor sunulur; kullanıcı fikri eler, iyileştirir veya kabul eder. Kabul edilen fikir için derin araştırma yapılır ve her iddiası kaynaklı bir detaylı fizibilite raporu (web + PDF) hazırlanır: yol haritası, iletişim önerileri, Lean Canvas ve SWOT dahil. Web arayüzü Türkçe ve İngilizcedir; raporlar Türkçe, İngilizce, İspanyolca ve Rusça yazılabilir.

## 🇬🇧 About

Startup Research Agent is an AI-powered agent system that researches the feasibility of a startup idea. The user describes the idea; agents research market size, competitors, patent risk and grant/funding opportunities on the web. A quick scan and preliminary report come first; the user then drops, refines or accepts the idea. Accepted ideas get a deep research pass and a detailed feasibility report (web + PDF) in which every claim is backed by a source, including a roadmap, contact suggestions, a Lean Canvas and a SWOT. The web interface is in Turkish and English; reports can be written in Turkish, English, Spanish and Russian.

## Nasıl çalışır / How it works

1. **Fikir:** Kullanıcı fikrini serbest metinle yazar ya da bir başvuru belgesi (PDF/DOCX/TXT) yükler; belgeden kısa bir özet çıkarılır.
2. **Tanım:** Fikir tanımı modeli metinden `IdeaDefinition` çıkarır. Eksik alanlar için en fazla 2 turda soru sorar. Yasa dışı ya da girişim olmayan fikirler reddedilir. Bilinmeyen alanlar uydurulmaz, "Belirtilmedi" olarak bırakılır.
3. **Tarama (4 ajan):** Worker `market`, `competitors`, `patents` ve `grants` ajanlarını çalıştırır. Her ajan Tavily ile web'de arama yapar: patent ajanı sadece `patents.google.com`'da, hibe ajanı Türkiye için sadece `tubitak.gov.tr` ve `kosgeb.gov.tr`'de, ABD için SBIR/grants.gov/SBA/NSF/NIH ve `.gov` sitelerinde arar. Kaynak listeleri ve para birimi fikrin **hedef pazar bölgesine** (ABD / Türkiye, ayrıntı: [`docs/regions.md`](docs/regions.md)) göre değişir. Ardından bulgu, tablo ve kriter puanı üretir. Ajanlar aynı anda en fazla 2 tane çalışır (ayarlanabilir). İsteğe bağlı lead ajanı sıralamayı ve odak ipuçlarını seçer.
4. **Kaynak kuralları:** Bunları kod uygular, modele bırakılmaz:
   - Her bulgu, aynı çıktının kaynak listesindeki en az bir kaynağa dayanır; kaynaksız bulgu atılır.
   - Bulgudaki sayı gösterdiği kaynakta geçmiyorsa bulgu atılır. Kaynakta olmayan fiyat, tarih, patent numarası ve adres boş bırakılır.
   - Rapor metinleri ajan bulgularında olmayan bir sayı içeremez.
   - Bilgi bulunamazsa uydurulmaz; alan boş kalır ya da güven düzeyi "düşük" olarak işaretlenir.
5. **Puan** (puanlama sürüm 2, ayrıntı: [`docs/scoring.md`](docs/scoring.md)): Her kriter 1-5 (5 = girişim için en iyi).
   - Pazar, farklılaşma ve uygulanabilirlik puanını model önerir (ortak ölçüt metniyle). Kod bunlara üst sınır uygular: pazar bulgularında resmî/araştırma kaynağı yoksa pazar en fazla 3; doğrudan rakip yoksa farklılaşma en fazla 4; ekip belirtilmemişse uygulanabilirlik en fazla 4.
   - Rekabet, patent riski ve fon puanını kod ajan tablolarındaki etiketlerden hesaplar (doğrudan rakip sayısı; aynı/benzer/uzak patent; uygun ve tarihi doğrulanmış ya da yıl boyu açık program). Modelin önerisi yok sayılır; gerekçeyi kod yazar.
   - Kaynak sınıfı (Resmî / Araştırma / Haber / Diğer) adresten kodla belirlenir ve raporda her kaynağın yanında gösterilir.

   Toplamı deterministik kod hesaplar (`packages/agents/src/score.ts`):

   ```
   Puan = Σ ağırlık × (puan − 1) / 4 × 100     (0-100, yuvarlanır)
   ```

   | Kriter | Ağırlık (sürüm 2) | Sürüm 1 (eski raporlar) |
   |---|---|---|
   | Pazar (`market`) | 0.20 | 0.20 |
   | Rekabet (`competition`) | 0.15 | 0.20 |
   | Farklılaşma (`differentiation`) | 0.15 | 0.15 |
   | Patent riski (`patent_risk`, 5 = düşük risk) | 0.15 | 0.15 |
   | Fon olanakları (`funding`) | 0.10 | 0.10 |
   | Uygulanabilirlik (`feasibility`) | 0.25 | 0.20 |

   Bant: 0-49 zayıf, 50-69 orta, 70-100 iyi. Yeni raporlar kullandıkları ağırlıkları kaydeder (`scoring: {version: 2, weights}`); kaydı olmayan eski raporlar sürüm 1 ağırlıklarıyla gösterilir, yeniden hesaplanmaz. Toplu değerlendirmede kriter seti olmayan eski gruplar da sürüm 1 ağırlıklarında kalır.
6. **Ön rapor:** Ana ajan dört ajanın çıktısından kısa bir özet, ilk rakipleri, 6 kriter puanını, bayrakları, öneriyi ve pivot önerilerini yazar. Kaydedilmeden önce rakam makullük kontrolünden geçer.
7. **Karar:** Kullanıcı fikri **eler**, **iyileştirir** (tanımı güncelleyip yeniden taratır; sürümler karşılaştırılabilir) ya da **kabul eder**.
8. **Detaylı rapor:** Kabul edilen fikir için ajanlar derin modda (daha fazla arama, tarama çıktısı girdi olarak) tekrar çalışır. Ana ajan yönetici özeti ve bölümlerle kaynaklı detaylı raporu yazar. Ardından şu ek bölümler eklenir:
   - yol haritası (0-3 / 3-6 / 6-12 ay)
   - iletişim önerileri (kurumlar ve görüşme soruları)
   - Lean Canvas
   - SWOT

   Rapor web'de gösterilir ve PDF olarak indirilir.

Her işin bir bütçe üst sınırı vardır (tarama 0.25 USD, derin araştırma 1 USD). Ajanlar maliyetlerini raporlar. Sınır aşılınca iş durur ve `partial` olarak kapanır.

## Özellikler / Features

- **Model katmanı:** Varsayılan legacy zincirde ana ajan Gemini Flash, alt ajanlar ve fikir tanımı Groq ile çalışır; Gemini ile Groq birbirinin yedeğidir. `SRA_LLM_PROVIDER=anthropic` ve `ANTHROPIC_API_KEY` verilirse Claude kullanılır: FAST rol Haiku, MAIN rol Sonnet. Claude sadece `SRA_CLAUDE_USER_IDS` izin listesindeki hesaplar için seçilir; Claude hata verirse istek Gemini/Groq zincirine düşer. Ayrıntı: [docs/claude-api.md](docs/claude-api.md).
- **Lead ajanı** (`SRA_LEAD_AGENT=1`, isteğe bağlı): Ucuz bir FAST model 4 ajanın sırasını, aynı anda çalışanları ve her ajan için kısa bir odak ipucunu seçer. Odak sadece arama ve istem ipucudur; kaynak kuralları ve puanlama değişmez. Lead hata verirse tüm ajanlar yine çalışır.
- **Rakam makullük kontrolü:** Ön rapor ve detaylı rapor kaydedilmeden önce kod rapordaki sayısal iddiaları kontrol eder: büyüme oranı makul mü, yerel pazar küresel pazardan büyük mü, milyon/milyar karışıklığı var mı. Sadece şüpheli rakamlar ucuz bir modelle ayrıca gözden geçirilir. Kontrol puanı değiştirmez; bulgular raporda işaretlenir.
- **Belge yükleme:** PDF, DOCX ya da TXT (en fazla 4 MB) yüklenebilir. Tek bir model çağrısıyla özet çıkarılır; kullanıcı özeti düzenler, özet tanım adımının girdisi olur. Belgede olmayan bilgi boş bırakılır.
- **Toplu değerlendirme (kurumlar):** Sadece `SRA_BATCH_USER_IDS` listesindeki hesaplara açıktır. Kurum bir grup açarken kriterlerini seçer: 6 hazır kriterden istediklerini ve en fazla 4 özel kriter, her birinin önemi 1-5. Kriter seti grup açıldıktan sonra değişmez. Başvuru belgeleri yüklenir ve her belge web araması yapılmadan, sadece belge metnine göre ön elemeden geçer. Bu puanlar "kaynaklı" değildir ve arayüzde öyle etiketlenir. Toplamı kod hesaplar: `Σ(önem × (puan − 1)) / Σ(önem × 4) × 100`. Seçilen fikirler normal taramaya gönderilir.
- **Günlük kota:** Sınırlar kullanıcı başınadır; günlük toplam iş sınırı tüm kullanıcılar içindir:

  | Ne | Varsayılan |
  |---|---|
  | Tarama / yeniden tarama | 3 |
  | Derin araştırma | 1 |
  | Belge özeti | 10 |
  | Tüm kullanıcıların toplam işi | 30 |

  Gün Türkiye saatiyle gece yarısı yenilenir. `failed` işler kotadan düşer. Sınırlar ortam değişkenleriyle değiştirilebilir (`web/.env.example`).
- **Paylaşım linki:** Bir rapor için 1, 7 ya da 30 gün geçerli bir link oluşturulabilir. Link giriş yapmadan salt okunur açılır.
- **PDF:** Rapor react-pdf ile arayüz dilinde üretilir. Dosya dil başına bir kez Storage'da saklanır ve kısa süreli imzalı adresle indirilir.
- **Çeviri:** Rapor arayüz dilinden farklı bir dilde üretildiyse ilk açılışta çevrilir; çeviri saklanır. Özel isimler, URL'ler, kaynaklar ve puanlar modele gitmez. Çevrilen metindeki sayılar ve `[sN]` etiketleri orijinaliyle aynı değilse o metin orijinal haliyle kalır.
- **Mobil uygulama (Ideon):** Expo ile yazılmış telefon uygulamasıdır. Giriş/kayıt, fikir girişi ve canlı tarama ilerlemesi, ön rapor ve kararlar, sürüm karşılaştırma, detaylı rapor, PDF ve paylaşım linki içerir. Ağır işler web API'si ve worker'da kalır. Kurulum: [mobile/README.md](mobile/README.md).
- **Worker GitHub Actions'ta:** Web kuyruğa iş yazınca GitHub Actions'taki worker'ı tetikler. Worker drain modunda kuyruğu boşaltıp kapanır; saatlik zamanlanmış çalıştırma yedektir. Laptop worker'ı da aynı anda çalışabilir. Ayrıntı: [docs/deploy-worker.md](docs/deploy-worker.md).

## Gereksinimler / Requirements

- [Node.js 24](https://nodejs.org/)
- [Git](https://git-scm.com/)
- Bir Supabase projesi (değerleri proje sahibinden alın) / A Supabase project
- Ücretsiz API anahtarları / Free API keys: [Tavily](https://app.tavily.com) (web araması / web search), [Google AI Studio](https://aistudio.google.com/apikey) (Gemini), [Groq](https://console.groq.com/keys)
- İsteğe bağlı / Optional: [Claude API](https://platform.claude.com/) anahtarı (bkz. [docs/claude-api.md](docs/claude-api.md))

## Kurulum / Setup

```bash
# 1. Repoyu klonla / Clone the repo
git clone https://github.com/nazardasci/startup-research-agent.git
cd startup-research-agent

# 2. Bağımlılıkları kur (kök dizinde, tüm paketler için) / Install dependencies
npm install

# 3. Ortam değişkeni dosyalarını oluştur / Create the env files
cp web/.env.example web/.env.local
cp worker/.env.example worker/.env.local
```

Dosyaları açıp değerleri girin. Supabase değerleri: Dashboard → Project Settings → API Keys. URL'nin sonuna `/rest/v1/` eklemeyin. `.env.local` dosyaları Git'e girmez; asla commit etmeyin, içeriklerini ekrana yazdırmayın.

**`web/.env.local`** (`web/.env.example`):

| Değişken | Gerekli mi |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Evet |
| `SUPABASE_SECRET_KEY` | Evet (sadece sunucu) |
| `TAVILY_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY` | Evet (sadece sunucu) |
| `ANTHROPIC_API_KEY`, `SRA_LLM_PROVIDER`, `SRA_CLAUDE_MODEL_FAST`, `SRA_CLAUDE_MODEL_MAIN`, `SRA_CLAUDE_USER_IDS` | İsteğe bağlı: Claude |
| `GITHUB_WORKER_TOKEN`, `GITHUB_REPO` | İsteğe bağlı: GitHub Actions worker'ını tetikleme |
| `SRA_DAILY_SCAN_LIMIT`, `SRA_DAILY_DEEP_LIMIT`, `SRA_GLOBAL_DAILY_JOB_LIMIT`, `SRA_DAILY_DOC_LIMIT`, `SRA_QUOTA_BYPASS_USER_IDS` | İsteğe bağlı: günlük kota |
| `SRA_BATCH_USER_IDS` | İsteğe bağlı: toplu değerlendirmeyi açan hesaplar |

**`worker/.env.local`** (`worker/.env.example`):

| Değişken | Gerekli mi |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Evet |
| `TAVILY_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY` | Evet |
| `ANTHROPIC_API_KEY`, `SRA_LLM_PROVIDER`, `SRA_CLAUDE_MODEL_FAST`, `SRA_CLAUDE_MODEL_MAIN`, `SRA_CLAUDE_USER_IDS` | İsteğe bağlı: Claude |
| `MODEL_MAIN_PROVIDER`, `MODEL_FAST_PROVIDER`, `GEMINI_MODEL`, `GEMINI_LITE_MODEL`, `GROQ_MODEL` | İsteğe bağlı: model seçimi |
| `SRA_AGENTIC_AGENTS`, `SRA_SCAN_CONCURRENCY`, `SRA_LEAD_AGENT`, `SRA_AGENT_MODELS` | İsteğe bağlı: worker davranışı |
| `WORKER_MODE`, `IDLE_EXIT_SECONDS`, `MAX_RUNTIME_MINUTES` | İsteğe bağlı: drain modu (GitHub Actions) |

Mobil uygulamanın değişkenleri `mobile/.env.example` içindedir. Bunlar sadece herkese açık değerlerdir (`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `EXPO_PUBLIC_API_URL`).

Anahtarları denemek için (sadece "çalıştı / hata" yazar) / To test the keys (prints only "works / error"):

```bash
npm run smoke --workspace=@sra/agents
```

Veritabanı: `supabase/migrations/` altındaki tüm SQL dosyaları Supabase SQL Editor'de sırayla çalıştırılmış olmalı (bkz. [docs/database.md](docs/database.md)). / All migrations must be applied.

## Çalıştırma / Running

İki terminal gerekir / Two terminals (kök dizinde / from the root):

| Komut / Command | Ne yapar / What it does |
|---|---|
| `npm run dev` | Web uygulaması: http://localhost:3000/tr, http://localhost:3000/en |
| `npm run worker` | Araştırma işlerini (tarama, derin araştırma) kuyruktan alıp çalıştırır; `-- --once`: kuyruğu bitirip çıkar |
| `npm run mobile` | İsteğe bağlı: Expo geliştirme sunucusu (telefonda Expo Go ile QR) |

Worker çalışmıyorsa ve GitHub Actions tetiklemesi ayarlı değilse işler "kuyrukta" bekler; web tek başına rapor üretmez. / Without a worker, jobs stay queued. Worker ayrıntıları / Worker details: [worker/README.md](worker/README.md).

Demo notları / Demo notes:

- Derin araştırma (Kabul et) ücretsiz katmanlarda birkaç dakikadan 15 dakikaya kadar sürebilir. Demoda hazır bir detaylı rapor göstermek daha güvenlidir.
- Model yedeğe geçerse iş yavaşlayabilir ama durmaz. Kullanılan model raporun kaydına ve worker loguna yazılır.

Değişiklikten sonra kontrol / Checks before committing (kök dizinde / from the root):

```bash
npm run lint
npm test
npm run typecheck
```

## Klasör yapısı / Project structure

```
startup-research-agent/
├── web/                  # Next.js 16 uygulaması (arayüz, API, rapor sayfaları, PDF)
│   ├── messages/         # tr.json, en.json (+ es.json, ru.json: rapor/mobil metinleri)
│   └── src/
│       ├── app/[locale]/ # /tr ve /en sayfaları
│       ├── app/api/      # fikir, rapor, toplu değerlendirme, paylaşım, kota API'leri
│       ├── i18n/         # next-intl ayarları
│       ├── lib/          # supabase istemcileri, iş kuyruğu, kota, rapor, PDF, belge
│       └── proxy.ts      # dil yönlendirmesi
├── worker/               # Araştırma işlerini çalıştıran arka plan servisi
├── mobile/               # Expo telefon uygulaması: Ideon (kurulum: mobile/README.md)
├── packages/
│   ├── agents/           # Araştırma ajanları, model katmanı, Tavily araması
│   └── shared/           # Ortak zod şemaları ve tipler
├── supabase/             # Veritabanı şeması ve migration'lar
├── docs/                 # claude-api.md, deploy-worker.md, database.md
├── .github/workflows/    # worker.yml (GitHub Actions worker'ı)
└── CLAUDE.md             # Proje kuralları ve rehber
```

## Takım / Team

- Nazar Daşcı
- Eda Altuner
