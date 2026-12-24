# Claude API ile araştırma hattı

Araştırma hattı (tarama ajanları, ön rapor, detaylı rapor, makullük kontrolü ve
web'deki belge özeti, ön eleme, çeviri, toplu değerlendirme) Claude API ile
çalışabilir. Mevcut Gemini/Groq zinciri ("legacy") yedek olarak kalır. Kod
yapısı değişmedi: tüm modeller `packages/agents` içindeki `getModel("fast" | "main")`
ile alınır, sağlayıcı Vercel AI SDK'nın `@ai-sdk/anthropic` paketidir.
Tavily web araması aynen kullanılır.

## Ortam değişkenleri

| Değişken | Tür | Açıklama |
|---|---|---|
| `ANTHROPIC_API_KEY` | **gizli** | Claude API anahtarı. Sadece ortamdan okunur; kodda, logda yok. |
| `SRA_LLM_PROVIDER` | normal | `anthropic` ya da `legacy` (varsayılan `legacy`). |
| `SRA_CLAUDE_MODEL_FAST` | normal | Tarama ajanları, ön eleme, belge özeti, makullük kontrolü, tanım çıkarma, çeviri. Varsayılan `claude-haiku-5-5`. |
| `SRA_CLAUDE_USER_IDS` | normal | Claude'u kullanabilecek hesaplar: virgülle ayrılmış Supabase kullanıcı id'leri. **Boş/yoksa Claude kimse için kullanılmaz.** |
| `SRA_CLAUDE_MODEL_MAIN` | normal | Ana ajan: ön rapor, detaylı rapor (plan, strateji). Varsayılan `claude-sonnet-5-5`. |

- **İzinli hesaplar:** Claude sadece `SRA_CLAUDE_USER_IDS` listesindeki hesaplar için
  kullanılır (`selectLlmForUser`); diğer herkes legacy. Worker'da işin sahibi
  (`ideas.user_id`), web'de oturum kullanıcısı (belge özeti, toplu özet ve ön eleme,
  çeviri, PDF çevirisi, tanım adımı) bakılır. Paylaşım linkinde oturum olmadığı
  için legacy. Makullük kontrolü worker'da, işin sahibine göre. Seçim loglanır:
  worker `model sağlayıcı seçildi {job, user, provider, reason}`, web
  `[document|batch-summarize|batch-prescreen|translate|define] model sağlayıcı`;
  `user` id'nin sadece ilk 8 karakteridir. Bu yoldan geçmeyen bir model çağrısı
  (ör. `*-once` geliştirme betikleri) her zaman legacy kullanır.
- `SRA_LLM_PROVIDER=anthropic` ama `ANTHROPIC_API_KEY` yoksa legacy kullanılır ve
  süreç başına bir kez uyarı yazılır (anahtar yazılmaz).
- Legacy anahtarları (`GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY`) yedek için
  gerekli olmaya devam eder.
- Worker başlarken `llm_provider` ve seçilen Claude model adlarını loglar.

## Hangi adım hangi model

Tablo kodda: `MODEL_TASKS` (`packages/agents/src/models.ts`); adımlar modeli
`getTaskModel(task)` ile alır. Legacy sütunu eski davranıştır (değişmedi) ve
Claude hata verirse düşülen zincirdir.

| Adım | Claude | Legacy |
|---|---|---|
| Tarama ajanları (`scan`), tanım çıkarma (`define`), makullük kontrolü (`plausibility`) | FAST (Haiku) | fast (Groq -> Flash-Lite) |
| Lead ajanı (`lead`, sadece `SRA_LEAD_AGENT=1`): ajanları sıralar ve odak verir | FAST (Haiku) | fast (Groq -> Flash-Lite) |
| Belge özeti (`document_summary`), ön eleme (`prescreen`, toplu dahil), çeviri (`translation`) | FAST (Haiku) | main (Gemini zinciri) |
| Ön rapor (`preliminary`), detaylı rapor (`full_report`, `plan`, `strategy`) | MAIN (Sonnet) | main (Gemini zinciri) |

## Model seçimi ve gerekçe

Fiyatlar ve model adları Anthropic'in resmî sayfalarından doğrulandı (2026-12-16):
[Pricing](https://platform.claude.com/docs/en/about-claude/pricing),
[Models overview](https://platform.claude.com/docs/en/models/overview).

| Rol | Model | Girdi / çıktı (1M token) | Neden |
|---|---|---|---|
| fast | `claude-haiku-5-5` | 0.10 / 0.50 USD; prompt 100.000 token'ı aşarsa o istek 0.50 / 2.50 USD | Güncel listedeki en ucuz ve en hızlı model; sınıflandırma, çıkarma ve kısa araç döngüleri için tasarlanmış. Tarama ajanları çok sayıda kısa çağrı yapıyor. |
| main | `claude-sonnet-5-5` | 2 / 10 USD | Orta sınıf (Haiku ile Opus arasında). Kaynaklı, uzun rapor yazımında Haiku'dan daha tutarlı; Opus 5.5'in (4 / 20) yarı fiyatı. Detaylı rapor bütçesi (1 USD) içinde kalır: ör. 150K girdi + 50K çıktı ≈ 0.80 USD. |

Model adları tarihsiz kimliklerdir (`claude-haiku-5-5`), Anthropic'in belirttiği
biçimde. Başka bir model `SRA_CLAUDE_MODEL_*` ile seçilebilir; fiyat tablosunda
yoksa maliyet en pahalı genel Claude fiyatıyla (10 / 50 USD) hesaplanır ki bütçe
küçük görünmesin. Yeni model eklenirse `packages/agents/src/cost.ts` güncellenmeli.

### İstek ayarları

- **Efor** (`effort`): çağıran belirtmezse fast `low`, main `medium`. Haiku 5.5'in
  API varsayılanı `medium`, Sonnet 5.5'inki `high`; düşük efor daha az düşünme
  token'ı, daha düşük maliyet ve gecikme demek. Kullanıcı beklerken yapılan
  çağrılar (`LOW_REASONING`) zaten `low` gönderir.
- **Çıktı sınırı**: Claude'da düşünme (thinking) çıktı sınırına dahil ve Sonnet
  5.5'te kapatılamıyor. Bu yüzden Claude'a giden istekte `maxOutputTokens` en az
  4000 olur (`CLAUDE_MIN_OUTPUT_TOKENS`); kullanılmayan sınır ücretlendirilmez.
  Yedek modele çağıranın sınırı aynen gider.
- **Yapılandırılmış çıktı**: AI SDK, Sonnet 5.5'te yerel `output_config.format`
  kullanır (bu modelde zorunlu araç seçimi yok); kodda değişiklik gerekmedi.
- `temperature` kullanılmıyor (Claude 5 modelleri kabul etmiyor).

## Yedeğe düşme

`withClaudeFallback` (`packages/agents/src/models.ts`):

1. İstek önce rolün Claude modeline gider.
2. Claude **herhangi bir API hatası** verirse (kredi bitti, aylık harcama limiti,
   429, 5xx, 529 overloaded, bağlantı hatası) aynı istek rolün eski
   modeline/zincirine gider: main için Gemini Flash -> Flash-Lite -> Groq, fast
   için Groq -> Flash-Lite (ya da `SRA_AGENT_MODELS` eşlemesi). Geçiş worker
   logunda `model yedeğe geçti` (from/to model adı, `describeError` özeti) olarak görünür.
3. Kalıcı hata (401/403, kredi bitti, kullanım/harcama limiti, uzun hız sınırı)
   sonrası o model nesnesi (bir iş adımı) Claude'u bir daha denemez; geçici
   hatalarda her çağrıda yeniden denenir.
4. İptal ve kod hataları yedeğe düşmez, aynen fırlatılır.

## Maliyet ve bütçe

- `jobs.spent_usd` aynı hesaptan gelir: `estimateCostUsd` (tüm fiyatlar
  `packages/agents/src/cost.ts` içinde). Claude kullanımı model adına göre
  fiyatlanır; Haiku 5.5'te her istek kendi prompt uzunluğuna göre (100K eşiği).
- Düşünme token'ları çıktı token'ı olarak sayılır (API böyle faturalar).
- Prompt önbelleği kullanılmıyor; tüm girdi taban fiyattan hesaplanır.
- İş başına bütçeler aynen geçerli (tarama 0.25 USD, detaylı rapor 1 USD); aşılınca
  iş `partial` olur.

## Riskler

- Claude yanıt biçimi Gemini/Groq'tan farklı olabilir; ajan çıktıları yine zod
  şemalarıyla doğrulanır, uymayan çıktı eskisi gibi hata/yedek yoluna düşer.
- Sonnet 5.5 güvenlik sınıflandırıcıları nadiren `refusal` ile durabilir; bu bir
  API hatası değildir, yedeğe düşmez (boş/eksik çıktı olarak ajan hatasına düşer).
- Groq'a özgü tempo (`withPacing`) Claude'a uygulanmaz; Anthropic hız sınırı
  aşılırsa (429) istek yedeğe gider.
