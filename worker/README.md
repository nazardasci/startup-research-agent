# worker

Araştırma işlerini (jobs) arka planda çalıştıran Node + TypeScript servisi.
Ajan kodu `packages/agents`'tadır; worker işi alır, ajanları çalıştırır, sonuçları yazar.

## Başlatma

```bash
cp worker/.env.example worker/.env.local   # değerleri doldurun, içeriğini yazdırmayın
npm run worker                             # kök dizinden; 2 sn'de bir kuyruğa bakar
npm run worker -- --once                   # kuyruktaki işleri bitirip çıkar
WORKER_MODE=drain npm run worker           # GitHub Actions modu: kuyruk 60 sn boş kalınca çıkar (docs/deploy-worker.md)
```

Gerekenler: `SUPABASE_URL` (ya da `NEXT_PUBLIC_SUPABASE_URL`), `SUPABASE_SECRET_KEY`,
`TAVILY_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY`. Eksikse worker
sadece eksik değişkenlerin adını yazıp çıkar. Ctrl+C yeni iş almayı bırakır ve
çalışan işi bitirir; ikinci Ctrl+C hemen çıkar (yarım kalan iş 15 dk kuralıyla kapanır).

## Ne yapar

1. **İş alma:** 2 sn'de bir `claim_next_job({ job_types: ["scan"] })` RPC'si (secret key / service role).
   Aynı anda tek iş çalışır (Groq dakikalık token sınırı).
2. **Hızlı tarama (`scan`):** `market`, `competitors`, `patents`, `grants` ajanları
   `Promise.allSettled` ile paralel çalışır. Her ajan için `agent_runs` satırı
   `waiting → running → done | partial | failed` olur; çıktı (`AgentOutput`), maliyet ve süre yazılır.
   - Ajan başına 180 sn zaman aşımı, başarısız olursa 1 yeniden deneme. Yeniden denemede
     başarılı aramalar tekrar yapılmaz (önbellek), Tavily kredisi harcanmaz.
   - Groq hata verirse (429 dahil) istek Gemini ile tekrarlanır (`getModel`).
   - Yazım dili: `jobs.report_language` (fikrin girildiği arayüz dili); eski işlerde boşsa
     `profiles.report_language`, o da yoksa Türkçe (`pickReportLanguage`).
   - Her ajan promptuna zorunlu dil talimatı eklenir (`languageInstruction`, packages/agents/src/language.ts);
     çıktı ağırlıkla başka dildeyse aynı modelden bir kez yeniden yazması istenir (`generateObjectInLanguage`).
     Derin araştırma ajanları da aynı yardımcıları kullanmalı.
   - Dil testi: `npm run scan-once --workspace=@sra/worker -- --title "<fikir>" --lang tr|en` fikrin
     "[Test xx]" kopyasını açıp taramayı bu süreçte çalıştırır (kuyruğa girmez) ve metinlerin dilini özetler.
3. **Kaynaklar:** çıktıdaki kaynaklar `sources` tablosuna yazılır (`source_key` = `m1`, `c1`, `p1`, `g1`...).
4. **Bütçe:** Tavily kredisi + token sayısından tahmini maliyet (`estimateCostUsd`) her ajan
   bitince `jobs.spent_usd`'ye yazılır. Bütçe dolduysa yeniden deneme yapılmaz; aşıldıysa iş `partial`.
5. **İş sonu:** hepsi başarısız → `failed`; bütçe aşıldı ya da bir ajan başarısız → `partial`;
   yoksa `done`. 4 ajan bitince ana ajan ön raporu `reports`'a yazar; hata verirse iş `partial`.
   Eski bir iş için ön rapor: `npm run preliminary --workspace=@sra/worker -- --job <id>` (ya da `--title`, `--lang`, `--force`).
6. **Takılı işler:** dakikada bir, 15 dakikadan uzun `running` kalan işler ve açık ajan satırları `failed` yapılır.
7. **`deep` işleri** henüz desteklenmiyor: `failed` olarak kapatılır.

## Loglar

Tek satır: zaman, olay, `job=<id> agent=<ad>` ve sonuç (süre, maliyet, arama sayısı,
yanıtlayan model, bulgu/kaynak sayısı). Hatalar `describeError` ile: HTTP kodu, model,
kısaltılmış yanıt. Anahtarlar, Groq hesap kimliği, istek gövdesi ve fikir metni yazılmaz.

## Test

```bash
npm test --workspace=@sra/worker      # sahte veritabanı ve ajanlarla, ağsız
npm run typecheck --workspace=@sra/worker
```
