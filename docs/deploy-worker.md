# Worker'ı GitHub Actions'ta çalıştırma

Araştırma worker'ı iki yerde çalışabilir, ikisi aynı anda açık olabilir:

- **Laptop**: `npm run worker`. Sonsuz döngü, değişmedi.
- **GitHub Actions**: `.github/workflows/worker.yml`. Web kuyruğa iş yazınca tetiklenir, kuyruğu boşaltır ve kapanır.

`claim_next_job` atomik olduğu için bir işi tek worker alır.

## Nasıl çalışır

1. Web, kuyruğa iş yazan tek fonksiyon olan `insertJob()` (`web/src/lib/ideas/jobs.ts`) başarılı olunca `triggerWorker()` çağırır.
2. `triggerWorker()` (`web/src/lib/server/trigger-worker.ts`) yanıt gönderildikten sonra (`after()`) GitHub REST API ile `workflow_dispatch` yapar:
   `POST https://api.github.com/repos/{GITHUB_REPO}/actions/workflows/worker.yml/dispatches`, body `{ "ref": "main" }`.
   - `GITHUB_WORKER_TOKEN` veya `GITHUB_REPO` yoksa (yerel geliştirme) hiçbir şey yapmaz.
   - Hata kullanıcıya gösterilmez; sadece sunucu loguna `[trigger-worker]` önekiyle yazılır.
3. Workflow worker'ı `WORKER_MODE=drain` ile çalıştırır:
   - Kuyruk `IDLE_EXIT_SECONDS` (60) boyunca boş kalırsa çıkış kodu 0 ile çıkar.
   - `MAX_RUNTIME_MINUTES` (25) dolunca yeni iş almaz, elindeki işi bitirip çıkar.
   - Bu süre boyunca veritabanına hiç ulaşılamadıysa çıkış kodu 1 ile çıkar (çalıştırma kırmızı görünür; secret'ları kontrol edin).
4. **Yedek**: Workflow saatte bir (her saatin 17. dakikasında) zamanlanmış olarak da çalışır. Kuyrukta `queued`/`running` iş yoksa bağımlılık kurmadan birkaç saniyede biter.
5. `concurrency: sra-worker`: aynı anda tek Actions worker'ı çalışır. Çalışan iptal edilmez; bekleyen en fazla bir çalıştırma kalır.

> Not: Repo private ise Actions dakikaları ücretsiz kotadan düşer (ayda 2000 dk). Her iş ≈ iş süresi + ~1,5 dk (kurulum + 60 sn bekleme). Boş geçen zamanlanmış çalıştırmalar yaklaşık birkaç saniye sürer, ama GitHub her çalıştırmayı en az 1 dakika olarak sayar (saatlik zamanlama: günde 24 çalıştırma, ayda ≈ 720 dk). Daha sık yapmak (ör. `*/15`, ayda ≈ 2900 dk) private repoda kotayı aşar. Public repolarda Actions ücretsizdir.

## 1. GitHub Secrets

Repo > **Settings > Secrets and variables > Actions > Secrets > New repository secret**. İsimler `worker/.env.example` ile birebir aynıdır:

| Secret | Açıklama |
|---|---|
| `SUPABASE_URL` | Supabase proje adresi (web'deki `NEXT_PUBLIC_SUPABASE_URL` ile aynı değer) |
| `SUPABASE_SECRET_KEY` | Supabase secret key |
| `TAVILY_API_KEY` | Tavily |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Gemini |
| `GROQ_API_KEY` | Groq |
| `ANTHROPIC_API_KEY` | Claude API (isteğe bağlı; yoksa Gemini/Groq kullanılır, bkz. `docs/claude-api.md`) |

**İsteğe bağlı** ayarlar gizli değildir; aynı sayfada **Variables** sekmesine eklenir. Eklenmezse laptoptaki varsayılanlar geçerlidir:
`SRA_AGENTIC_AGENTS`, `SRA_AGENT_MODELS`, `SRA_SCAN_CONCURRENCY`, `SRA_LEAD_AGENT`, `SRA_LOG_QUERIES`, `MODEL_MAIN_PROVIDER`, `MODEL_FAST_PROVIDER`, `GEMINI_MODEL`, `GEMINI_LITE_MODEL`, `GROQ_MODEL`, `SRA_LLM_PROVIDER`,
`SRA_CLAUDE_MODEL_FAST`, `SRA_CLAUDE_MODEL_MAIN`, `SRA_CLAUDE_USER_IDS` (Claude'u kullanabilecek hesaplar; boşsa kimse).

Workflow sadece `main` dalında çalışır (`if: github.ref == 'refs/heads/main'`).

## 2. Fine-grained GitHub token (web → workflow tetikleme)

1. GitHub > sağ üst profil > **Settings > Developer settings > Personal access tokens > Fine-grained tokens > Generate new token**.
2. **Token name**: ör. `sra-worker-dispatch`. **Expiration**: 90 gün.
3. **Repository access**: *Only select repositories* > yalnızca `startup-research-agent`.
4. **Repository permissions > Actions: Read and write**. Başka izin vermeyin (Metadata: Read-only otomatik gelir).
5. **Generate token** ile oluşturun ve değeri bir kez kopyalayın; sadece Vercel'e girin, hiçbir yere commit etmeyin.
6. Süre dolmadan yenileyin. Token geçersiz olursa web hata göstermez; sunucu logunda `[trigger-worker] ... HTTP 401` görünür ve işler zamanlanmış çalıştırmayla (en geç 1 saat) ya da laptop worker'ıyla yine işlenir.

## 3. Vercel ortam değişkenleri

Vercel > proje > **Settings > Environment Variables** (Production; isterseniz Preview):

| Değişken | Değer |
|---|---|
| `GITHUB_WORKER_TOKEN` | 2. adımdaki token (gizli; `NEXT_PUBLIC_` öneki yok) |
| `GITHUB_REPO` | `nazardasci/startup-research-agent` |
| `ANTHROPIC_API_KEY` | Claude API anahtarı (gizli, isteğe bağlı; belge özeti, ön eleme, çeviri ve toplu değerlendirme için) |
| `SRA_LLM_PROVIDER` | `anthropic` ya da `legacy` (gizli değil; boş = legacy) |
| `SRA_CLAUDE_MODEL_FAST`, `SRA_CLAUDE_MODEL_MAIN` | Claude model adları (gizli değil; boş = varsayılan) |
| `SRA_CLAUDE_USER_IDS` | Claude'u kullanabilecek hesaplar, virgülle user id (gizli değil; boş = kimse) |

Değişkenlerden sonra yeniden deploy edin. Yerelde `web/.env.local` içine eklemeyin; yerelde laptop worker'ı yeterli.

## 4. Test

1. Workflow dosyası `main`'de olmalı (`workflow_dispatch` sadece varsayılan daldaki workflow için görünür).
2. Repo > **Actions** > soldan **worker** > **Run workflow** > `main` > **Run workflow**.
3. Log'da `worker başladı ... mode=drain` ve kuyruk boşsa ~60 sn sonra `drain: kuyruk boş, çıkılıyor` görünmeli; çalıştırma yeşil biter.
4. Uçtan uca: laptop worker'ını kapatın, web'de yeni bir fikir tarayın. Birkaç saniye içinde Actions'ta yeni bir **worker** çalıştırması başlamalı ve tarama ilerlemesi web'de görünmeli.
5. Sorun olursa:
   - Çalıştırma hiç başlamıyor: Vercel loglarında `[trigger-worker]` satırına bakın (401: token, 404: `GITHUB_REPO` ya da workflow `main`'de değil).
   - Çalıştırma kırmızı, `veritabanına ulaşılamadı`: `SUPABASE_URL` / `SUPABASE_SECRET_KEY` secret'larını kontrol edin.
   - `Eksik ortam değişkenleri: ...`: adı geçen secret eklenmemiş.

## Sınırlar

- `MAX_RUNTIME_MINUTES` (25) yeni iş almayı durdurur ama çalışan işi kesmez. İş 25. dakikaya yakın başlarsa `timeout-minutes: 30` işi yarıda kesebilir. Bu durumda iş `running` kalır ve 15 dakika sonra herhangi bir worker onu `failed` yapar (`STALE_AFTER_MS`). Bu yüzden zamanlanmış çalıştırma `running` işleri de kuyruk sayar.

## Ajan başına model (SRA_AGENT_MODELS)

Groq'un ücretsiz sınırları (8K TPM, 200K TPD) model başına ayrıdır. `SRA_AGENT_MODELS` tarama/derin ajanlarını farklı Groq modellerine dağıtır:

```
market=openai/gpt-oss-120b,competitors=openai/gpt-oss-120b,patents=openai/gpt-oss-20b,grants=qwen/qwen3.8-27b
```

- Aynı modeldeki ajanlar sırayla, farklı modeldekiler paralel çalışır; `SRA_SCAN_CONCURRENCY` üst sınırdır (bu değişken varken varsayılan 3).
- Yedek zinciri: ajanın kendi modeli (429'da bekle-tekrar dene) -> listedeki diğer Groq modelleri (beklemeden) -> `GEMINI_LITE_MODEL`. Her geçiş `model yedeğe geçti agent=... from=... to=...` olarak loglanır.
- Tempo: Groq'un `x-ratelimit-remaining-tokens` değeri 1500'ün altındaysa ajanın kendi modelinde bir sonraki istekten önce reset süresi kadar (en fazla 20 sn) beklenir.
- Geçersiz değer (bilinmeyen ajan, biçim hatası) ya da `MODEL_FAST_PROVIDER=google` ise uyarı loglanır ve eşleme kullanılmaz.
- **Geri dönüş:** Settings > Secrets and variables > Actions > Variables'tan `SRA_AGENT_MODELS`'i silin (laptopta: `worker/.env.local`'dan satırı kaldırın). Tüm ajanlar eskisi gibi `GROQ_MODEL` ile, en fazla 2 paralel çalışır; kod değişikliği gerekmez.

## Lead ajanı (SRA_LEAD_AGENT)

`SRA_LEAD_AGENT=1` iken tarama ve derin araştırmada 4 ajanı sabit havuz yerine bir lead ajanı başlatır (`packages/agents/src/lead.ts`): sırayı, aynı anda çalışanları ve ajan başına kısa bir odak ipucunu (en fazla 200 karakter) seçer.

- Model: `getTaskModel("lead")`, FAST rol (Claude'da Haiku, legacy'de fast zinciri), işin sahibine göre (Claude izin listesi aynen). Token maliyeti işin harcamasına (`spent_usd`) eklenir.
- Ajanlar aynı yoldan çalışır: zaman aşımı, yeniden deneme, `agent_runs` ve `sources` değişmez. Aynı anda en fazla `SRA_SCAN_CONCURRENCY` (derinde 2) ajan; `SRA_AGENT_MODELS` varsa aynı modeldeki ajanlar yine sırayla.
- Bütçe dolduysa lead yeni ajan başlatamaz (ajan `failed`, iş `partial`).
- Odak sadece ajanın arama/istem ipucudur; kaynak kuralları, doğrulama, puanlama ve ön rapor değişmez.
- Lead hata verirse ya da bir ajanı atlarsa kalan ajanlar kodla çalışır; iş bu yüzden `partial`/`failed` olmaz.
- Log: `lead başladı`, `lead ajan başlattı {agent, focus_chars}`, `lead bitti {started, leftover, cost_usd, error}`. Odak metni ve fikir metni loglanmaz.
- **Geri dönüş:** Variables'tan `SRA_LEAD_AGENT`'ı silin ya da `1` dışında bir değer verin (laptopta: `worker/.env.local`'dan satırı kaldırın). Eski havuz davranışı aynen döner.
