# Eda için notlar

## Kurum linki arama servisine gidiyor (`contacts.institutions[].url`)

**Belirti:** Detaylı raporun "Kimlerle iletişime geçmeli" tablosunda bir kurumun linki kurumun sitesi yerine `tavily.com` adresine gidiyordu.

**Kök neden:** `packages/agents/src/plan.ts` içindeki `interpretContacts`, kurumun adresini modelin seçtiği kaynağın adresinden alıyor (`url: source.url`). Model kurumu, kurumun kendi sitesi olmayan bir arama sonucuna bağlarsa o sayfanın adresi "kurum sitesi" olur. Eleme yapan `NOT_OFFICIAL` listesinde sosyal ağlar, ansiklopedi ve video siteleri var, `tavily.com` gibi arama servisleri yok. Kaynağın kurumla aynı alan adında olup olmadığı da kontrol edilmiyor.

**Web tarafında yapılan geçici önlem:** `web/src/lib/reports/links.ts` arama servisi alan adlarını eliyor. Sayfada ve PDF'te link gizleniyor, yerine "Resmi site bulunamadı" yazıyor. Veritabanındaki rapor değiştirilmedi.

**Ajan tarafı için öneri:**

1. `NOT_OFFICIAL` listesine arama servisi alan adlarını (`tavily.com` vb.) ekle.
2. Kaynak kurumun kendi sitesi değilse (haber, liste, dizin sayfası) adresi resmi site gibi kaydetme. Uygun adres yoksa kurumu çıkar ya da adresi boş bırakacak şekilde şemayı güncelle (`packages/shared` iki tarafı da etkiler).
3. Bu durum için `plan.test.ts` içine örnek veriyle bir test ekle.

## Ajanların kendi araması (`real-subagents`): 24 Kasım 2026 testi

Ortam: `main` (`2086d9f`), `npm install` sonrası `ai@7.0.173`. Test taraması "[Test tr] Kalan Ürün İndirimi" (pazar: global), dört ajan da ajan modunda, `SRA_LOG_QUERIES=1`. Sonuç `done`, puan 69, 87 sn, $0.137.

### 1. `agentic.test.ts` içinde 4 test başarısız

**Kök neden:** Bu testlerde sahte model `"q1"`, `"q2"` sorgularını gönderiyor. `search_web` aracının şeması ise `z.string().min(3)` istiyor. 2 karakterlik sorgu şemadan geçmediği için araç hiç çalışmıyor (`calls` 0, `onSearch` boş). "Sonra hata" ve "zaman aşımı" testlerinde de bu yüzden hiç kaynak toplanmıyor ve hata fırlatılıyor. Uzun sorgu kullanan ilk test geçiyor. Testlerin bir kopyasında sorguları `"query one"`, `"query two"` yapınca 7 testin 7'si geçti.

**Öneri:** Testlerdeki sorguları en az 3 karakter yap (örn. `"query one"`). Ayrıca kısa sorgu kuralını sınayan bir test ekle: kısa sorgu aramaya gitmemeli.

### 2. Market ajanı 2023 verisi arıyor

**Belirti:** `"global cafe bakery market size 2023"`, `"global coffee shop consumers number 2023"`. Bu tarihte yıl 2026.

**Neden:** `gatherSourcesAgentically` içinde modele bugünün tarihi verilmiyor. Model yılı kendi eğitim verisine göre tahmin ediyor. Market görevi "figures with their year" istediği için sorguya bir yıl ekliyor.

**Öneri:** `instructions` içine güncel yılı ekle (`deps.now` zaten var), örneğin "Current year: 2026. Prefer the most recent data; do not put a year in the query unless needed." Bunu yıl kontrol eden bir testle güvenceye al.

### 3. Hibe ajanı tek aramada durdu

**Belirti:** grants sadece `"TÜBİTAK girişimcilik destek programı"` sorgusunu çalıştırdı. İkinci ipucu olan "Ar-Ge hibe destek programı başvuru" hiç aranmadı.

**Neden:** Talimat "When you have enough sources, reply done" diyor. `includeDomains` ile gelen 5 sonuç modele yeterli göründü. Alt sınır yok.

**Öneri:** Talimata "Run at least 2 searches" gibi bir alt sınır ekle. Ya da döngü bitince arama sayısı alt sınırın altındaysa, çalıştırılmamış sabit ipuçlarını ek sorgu olarak çalıştır.

### 4. Groq hız sınırı ve araç çağrısı hatası

**Belirti:** Tek taramada 7 kez Groq (`openai/gpt-oss-120b`) yerine Gemini'ye geçildi. 6'sı "Rate limit reached" (429), 1'i grants ajanında "Tool call validation failed" (400). Yedek modele geçiş çalıştı, tarama bozulmadı. Ama sorguların çoğunu Groq değil Gemini seçti, maliyet ve hız da buna göre değişiyor.

**Neden:** Dört ajan aynı anda çok adımlı araç döngüsü çalıştırıyor. Her adım bütün konuşmayı yeniden gönderdiği için ücretsiz katmanın dakikalık token sınırı hızla doluyor. Araç çağrısı hatasında Groq, modelin ürettiği çağrıyı şemaya uymadığı için sunucuda reddediyor. Kısa sorgu (`min(3)`) ya da bozuk JSON olabilir. Log kesik olduğu için kesin değil.

**Öneri:**
- Ajan döngülerini aynı anda en fazla 2 olacak şekilde sırala ya da araya kısa gecikme koy.
- Ajan döngüsü için doğrudan Gemini kullanmayı ya da Groq'ta daha küçük bir model denemeyi değerlendir.
- Şemayı gevşet (`min(1)`). Kısa ya da boş sorguyu `execute` içinde reddedip modele "query too short" mesajı dön, böylece istek sağlayıcıda düşmez.
- `describeError()` çıktısında hata mesajını tam logla.

### 5. `scan-once` ajan modunu iletmiyor

**Belirti:** `worker/src/scan-once.ts`, `runAgent: runScanAgent` kullanıyor. `agentic` ve `onSearch` yalnızca `worker/src/index.ts` içinde veriliyor. Bu yüzden `scan-once` sabit sorgularla çalışıyor ve `SRA_LOG_QUERIES=1` hiçbir şey yazmıyor. Bu testi index.ts'tekiyle aynı ayarları kullanan, depo dışında tek seferlik bir betikle yaptım.

**Öneri:** `SRA_AGENTIC_AGENTS` ve `SRA_LOG_QUERIES` okuyan bağımlılık kurulumunu worker'da tek bir yardımcıya taşı (örn. `makeScanDeps()`). `index.ts`, `scan-once.ts` ve `deep-once.ts` bunu kullansın.

### 6. Rakam makullük kontrolü (Nazar, feat/plausibility-check)

`scan/` klasörüne (ör. `scan/agentic.ts`) dokunulmadı. `packages/agents`'ta değişenler:

- Yeni `src/plausibility.ts` (+ test): rapor metninden rakamları (pazar büyüklüğü, büyüme oranı, kullanıcı sayısı, fiyat, yatırım) çıkarır; kural tabanlı kontroller (birim milyon/milyar, para birimi, yerel > küresel, büyüme -%50..%100 dışı, aynı metriğin çelişen değerleri, rakam kaynağın snippet'inde geçiyor mu). Sadece şüpheli olanlar (en çok 8) `getModel("fast")` ile tek kısa çağrıda gözden geçirilir; tahmini maliyet kalan bütçeyi aşarsa model adımı atlanır.
- `src/index.ts`: `export * from "./plausibility.ts"`.
- Worker: `scan-job.ts` içinde `runPlausibilityStep`, ön rapor ve detaylı rapor kaydedilmeden hemen önce; yeni isteğe bağlı bağımlılık `makeCheckModel` (index, scan-once, deep-once, preliminary-once). Model kullanımı adımın maliyetine yazılır; hata olursa rapor kontrolsüz kaydedilir.

### 7. Claude API (Nazar, feat/claude-api)

`scan/agentic.ts` ve diğer `scan/` dosyalarına dokunulmadı; döngü model bağımsız kalıyor, sadece eline gelen model nesnesi değişebiliyor. Ayrıntı: `docs/claude-api.md`.

- `src/models.ts`: `SRA_LLM_PROVIDER=anthropic` (+ `ANTHROPIC_API_KEY`) iken `getModel("fast")` Claude Haiku 5.5, `getModel("main")` Claude Sonnet 5.5 döner (`SRA_CLAUDE_MODEL_FAST/MAIN` ile değişir). Claude API hatasında istek eski zincire düşer (`withClaudeFallback`). Varsayılan `legacy`: değişken yoksa davranış aynı.
- Claude'a giden istekte efor varsayılanı (fast `low`, main `medium`) ve en az 4000 `maxOutputTokens` eklenir (düşünme token'ları sınıra dahil). Agentic döngüdeki `maxOutputTokens: 400` gibi değerler Claude'da 4000'e çıkar; yedek modele aynen gider.
- `src/agentModels.ts`: `SRA_AGENT_MODELS` eşlemesi varken de önce Claude, hatada ajanın Groq zinciri.
- `src/cost.ts`: Claude fiyat tablosu (Haiku 5.5'te 100K token üstü prompt pahalı).
- `LOW_REASONING`'e `anthropic: { effort: "low" }` eklendi.
