# worker

Araştırma işlerini (jobs) arka planda çalıştıran Node + TypeScript servisi.
Ajan kodu `packages/agents`'tadır; worker işi alır, ajanları çalıştırır, sonuçları yazar.

## Başlatma

```bash
cp worker/.env.example worker/.env.local   # değerleri doldurun, içeriğini yazdırmayın
npm run worker                             # kök dizinden; 2 sn'de bir kuyruğa bakar
npm run worker -- --once                   # kuyruktaki işleri bitirip çıkar
WORKER_MODE=drain npm run worker           # GitHub Actions modu (aşağıda)
```

Ctrl+C yeni iş almayı bırakır ve çalışan işi bitirir. İkinci Ctrl+C hemen çıkar; yarım kalan iş 15 dk kuralıyla kapanır.

### Ortam değişkenleri (`worker/.env.example`)

| Değişken | Açıklama |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Gerekli. `SUPABASE_URL` yoksa `NEXT_PUBLIC_SUPABASE_URL` kullanılır. |
| `TAVILY_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY` | Gerekli. Claude seçiliyken de yedek zincir için gerekir. |
| `ANTHROPIC_API_KEY`, `SRA_LLM_PROVIDER`, `SRA_CLAUDE_MODEL_FAST`, `SRA_CLAUDE_MODEL_MAIN`, `SRA_CLAUDE_USER_IDS` | İsteğe bağlı: Claude ([docs/claude-api.md](../docs/claude-api.md)). |
| `MODEL_MAIN_PROVIDER`, `MODEL_FAST_PROVIDER`, `GEMINI_MODEL`, `GEMINI_LITE_MODEL`, `GROQ_MODEL` | İsteğe bağlı: legacy model seçimi. |
| `SRA_AGENTIC_AGENTS` | Arama sorgularını modelin kendisinin seçtiği ajanlar. Varsayılan: dördü de. |
| `SRA_SCAN_CONCURRENCY` | Taramada aynı anda çalışan ajan sayısı (1-4). Varsayılan 2; `SRA_AGENT_MODELS` varken 3. |
| `SRA_LEAD_AGENT` | `1`: ajanları lead ajanı başlatır. Yoksa ya da başka bir değerse sabit havuz kullanılır. |
| `SRA_AGENT_MODELS` | Ajan başına Groq modeli. Aynı modeldeki ajanlar sırayla çalışır. |
| `WORKER_MODE`, `IDLE_EXIT_SECONDS`, `MAX_RUNTIME_MINUTES` | Drain modu: varsayılan 60 sn ve 25 dk. |

Eksik gerekli değişken varsa worker sadece eksik değişkenlerin adını yazıp çıkar; değerler hiçbir zaman yazdırılmaz.

## Ne yapar

1. **İş alma:** Worker 2 sn'de bir `claim_next_job({ job_types: ["scan", "deep"] })` RPC'sini çağırır (secret key / service role). Aynı anda tek iş çalışır. Dakikada bir, 15 dakikadan uzun `running` kalan işler ve açık ajan satırları `failed` yapılır.
2. **Model seçimi:** Model işin sahibine göre seçilir (`ideas.user_id`). Claude sadece `SRA_LLM_PROVIDER=anthropic`, `ANTHROPIC_API_KEY` var ve sahip `SRA_CLAUDE_USER_IDS` listesindeyse kullanılır; yoksa legacy zincir (Gemini/Groq). Seçim loglanır: `model sağlayıcı seçildi {job, user, provider, reason}`. Burada `user` id'nin ilk 8 karakteridir.
3. **Hızlı tarama (`scan`):** `market`, `competitors`, `patents` ve `grants` ajanları aynı anda en fazla `SRA_SCAN_CONCURRENCY` kadar çalışır.
   - Her ajanın `agent_runs` satırı `waiting → running → done | partial | failed` olur. Çıktı (`AgentOutput`), maliyet ve süre yazılır; kaynaklar `sources` tablosuna gider (`m1`, `c1`, `p1`, `g1`...).
   - Ajan başına 180 sn zaman aşımı vardır. Başarısız olursa bütçe kaldıysa 1 kez yeniden denenir. Yeniden denemede başarılı aramalar önbellekten gelir; Tavily kredisi harcanmaz.
   - Rapor dili: `jobs.report_language` (tr, en, es, ru). Boşsa `profiles.report_language`, o da yoksa Türkçe (`pickReportLanguage`).
   - 4 ajan bitince ana ajan ön raporu yazar (`reports`, kind `preliminary`).
4. **Derin araştırma (`deep`, "Kabul et"):**
   - Aynı versiyonun son tarama işinin ajan çıktıları ve ön raporu girdi olur.
   - Ajanlar derin modda çalışır: ajan başına daha fazla arama, 240 sn zaman aşımı, aynı anda en fazla 2 ajan.
   - Ana ajan detaylı raporu (`FullReport`) yazar. Ardından yol haritası ve iletişim (`runPlanAgent`), sonra Lean Canvas ve SWOT (`runStrategyAgent`) eklenir. Ek bölümlerden biri üretilemezse rapor onsuz yazılır.
   - Raporun kaynakçası (`s1`, `s2`...) `sources` tablosuna yazılır (`reports`, kind `full`).
5. **Lead ajanı (`SRA_LEAD_AGENT=1`, tarama ve derin):**
   - Ajanları sabit havuz yerine `getTaskModel("lead")` başlatır: FAST rol, işin sahibine göre. Lead sırayı, aynı anda çalışanları (en fazla aynı eşzamanlılık) ve ajan başına en fazla 200 karakterlik bir odak ipucunu seçer.
   - Her ajan yine aynı yoldan çalışır: zaman aşımı, yeniden deneme, `agent_runs`, `sources`.
   - Bütçe dolduysa yeni ajan başlatılmaz. Lead'in token maliyeti `spent_usd`'ye eklenir.
   - Lead hata verirse ya da bir ajanı atlarsa kalan ajanlar kodla çalıştırılır; iş bu yüzden `partial`/`failed` olmaz.
6. **Rakam makullük kontrolü:** Ön rapor ve detaylı rapor kaydedilmeden hemen önce çalışır. Kurallar kodda ve ücretsizdir; sadece şüpheli rakamlar ucuz modelle (`getTaskModel("plausibility")`) gözden geçirilir. Tahmini maliyet kalan bütçeyi aşacaksa model adımı atlanır. Kontrol puanı değiştirmez; hata verirse rapor kontrolsüz yazılır.
7. **Bütçe:** Tahmini maliyet (`estimateCostUsd`: Tavily kredisi + token) her ajan bitince `jobs.spent_usd`'ye yazılır. Bütçe sınırı işin `budget_usd`'sidir (web: tarama 0.25, derin 1 USD). Bütçe dolduysa yeniden deneme yapılmaz ve ana ajan çalıştırılmaz.
8. **İş sonu:**
   - Tüm ajanlar başarısızsa `failed`.
   - Bütçe aşıldıysa, bir ajan başarısızsa ya da rapor üretilemediyse `partial`.
   - Diğer durumlarda `done`.

## GitHub Actions (drain modu)

Web kuyruğa iş yazınca `.github/workflows/worker.yml`'i tetikler (`workflow_dispatch`); saatlik zamanlanmış çalıştırma yedektir. `WORKER_MODE=drain` iken worker iki durumda çıkar:

- Kuyruk `IDLE_EXIT_SECONDS` boyunca boş kalırsa.
- `MAX_RUNTIME_MINUTES` dolarsa: yeni iş almaz, elindeki işi bitirip çıkar.

Veritabanına hiç ulaşılamazsa çıkış kodu 1 olur. Laptop worker'ı ile aynı anda çalışabilir; `claim_next_job` atomiktir. Kurulum, secret'lar ve variables: [docs/deploy-worker.md](../docs/deploy-worker.md).

## Geliştirme betikleri

```bash
# Fikrin "[Test xx]" kopyasını açıp taramayı bu süreçte çalıştırır (kuyruğa girmez), metinlerin dilini özetler
npm run scan-once --workspace=@sra/worker -- --title "<fikir>" --lang tr|en
# Eski bir iş için ön rapor (ya da --title, --lang, --force)
npm run preliminary --workspace=@sra/worker -- --job <id>
# Var olan detaylı rapora yol haritası / kanvas denemesi (--save olmadan veritabanına yazmaz)
npm run deep-once --workspace=@sra/worker -- --plan <rapor_id>
npm run deep-once --workspace=@sra/worker -- --canvas <rapor_id>
# Puanlama sürüm 2 karşılaştırması: son N taramanın kayıtlı ajan çıktılarından eski/yeni tablo
npm run rescore-compare --workspace=@sra/worker -- --limit 10
```

Bu betikler her zaman legacy model kullanır (işin sahibine göre seçim yapılmaz). `rescore-compare` hiç model
çağırmaz ve veritabanına yazmaz: rekabet, patent riski, fon ve pazar üst sınırını yeni kurallarla hesaplar
(`docs/scoring.md`); etiketi olmayan eski çıktılarda "etiket yok" (bulgularda `provider_count` yoksa
"provider_count yok") yazar. "dayanak" sütunu rekabette doğrudan rakip mi sağlayıcı sayısı mı kullanıldığını,
patentte gerekçeli satırları gösterir.

`reports.score_breakdown` alanına puanlama sürümü (`scoring_version: 2`) ve kullanılan ağırlıklar (`weights`) da yazılır.

## Loglar

Her olay tek satırdır: zaman, olay, `job=<id> agent=<ad>` ve sonuç (süre, maliyet, arama sayısı, yanıtlayan model, bulgu/kaynak sayısı). Lead açıksa şu satırlar da yazılır:

- `lead başladı`
- `lead ajan başlattı {agent, focus_chars}`
- `lead bitti {started, leftover, cost_usd, error}`

Hatalar `describeError` ile yazılır: HTTP kodu, model ve kısaltılmış yanıt. Anahtarlar, Groq hesap kimliği, istek gövdesi, fikir metni ve odak metni yazılmaz. `SRA_LOG_QUERIES=1` sadece hata ayıklama için arama sorgularını loglar.

## Test

```bash
npm test --workspace=@sra/worker      # sahte veritabanı ve ajanlarla, ağsız
npm run typecheck --workspace=@sra/worker
```
