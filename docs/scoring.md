# Puanlama kuralları (sürüm 2)

Fizibilite puanı 6 kriterden hesaplanır. Her kriter 1-5 arası bir tam sayıdır (5 = girişim için en olumlu). Toplamı model değil **kod** hesaplar (CLAUDE.md kural 3). Bazı kriterleri tamamen kod hesaplar; diğerlerini model önerir ama kod bir üst sınır uygular.

Kod: `packages/shared/src/source-tiers.ts` (kaynak sınıfları), `packages/agents/src/rubric.ts` (ölçüt metinleri ve kod kuralları), `packages/agents/src/score.ts` (ağırlıklar ve formül).

## A) Kaynak sınıfları

Sınıfı kod belirler, model belirlemez. Sınıf kaynağın adresinden (hostname, gerekirse yol) hesaplanır; veritabanında ayrı bir alan yoktur (migration gerekmez). Hostname ya listedeki alan adının kendisi ya da onun alt alanı olmalıdır (`www.` dahil). Kullanıcı adı/parola içeren ya da http(s) olmayan adresler zaten kaynak olamaz (`isSafeSourceUrl`); sınıf hesabında da D sayılır.

| Sınıf | Etiket (tr / en) | Alan adları |
|---|---|---|
| A | Resmî / Official | `*.gov.tr` (ör. `tuik.gov.tr`, `tcmb.gov.tr`, `tubitak.gov.tr`, `kosgeb.gov.tr`), `europa.eu/eurostat` (Eurostat sayfaları), `worldbank.org`, `oecd.org`, `patents.google.com` |
| B | Araştırma / Research | `dergipark.org.tr`, `tez.yok.gov.tr`, `*.edu.tr`, `*.edu`, `imarcgroup.com`, `statista.com`, `mordorintelligence.com`, `grandviewresearch.com`, `marketsandmarkets.com`, `fortunebusinessinsights.com` |
| C | Haber / News | `aa.com.tr`, `dunya.com`, `bloomberght.com`, `hurriyet.com.tr`, `milliyet.com.tr`, `sozcu.com.tr`, `ntv.com.tr`, `reuters.com`, `bloomberg.com` |
| D | Diğer / Other | Listede olmayan her şey |

Not: `tez.yok.gov.tr` bir `*.gov.tr` adresi olmasına rağmen tez arşivi olduğu için B sayılır. Daha özel kural önce gelir.

Kullanım:

| Nerede | Ne yapılır |
|---|---|
| Tarama ajanları ve ana ajan | Kaynak listesinde her kaynağın türü okunur adla yazılır ("official source", "research report", "news", "other source"). Kural: aynı konuda A/B kaynaklı bir rakam varsa o kullanılır; C/D rakamı ikinci sırada verilir. |
| Rapor metni | Sınıf harfi ve iç terim ("kademe A", "tier B") **yazılmaz**; "resmî kaynak", "araştırma raporu", "haber", "diğer kaynak" (en: official source, research report, news, other source) denir. Prompt kuralı + kodla son düzeltme (`fixTierTerms`): tarama bulguları, tablo açıklamaları, model gerekçeleri, ön rapor ve detaylı rapor metinleri. Düzeltme yapıldıysa `errors`'a not düşülür. |
| Web raporu ve PDF | Her kaynağın yanında küçük bir sınıf etiketi (Resmî / Araştırma / Haber / Diğer). |
| Pazar üst sınırı | Pazar bulgularında A/B kaynak yoksa pazar puanı en fazla 3. |

## B) Kriter ölçütleri

| Kriter | Kim puanlar | 5 | 4 | 3 | 2 | 1 |
|---|---|---|---|---|---|---|
| Pazar (`market`) | Model + kod üst sınırı | A/B kaynakla hedef pazarın büyüklüğü, yıllık büyüme > %10 ve hedef müşteride talep kanıtı | A/B kaynakla büyüyen pazar (%5-10) ya da talep kanıtı dolaylı | Rakamlar sadece C/D kaynaktan ya da pazar durgun | Sadece küresel/dolaylı veri; Türkiye/hedef bölge için yok | Küçülen pazar ya da talep kanıtı yok |
| Rekabet (`competition`) | Kod | — | n = 0 (uyarı: "rakip bulunamadı, doğrulanmalı") ya da n = 1-2 | n = 3-5 | n = 6-10 | n > 10 |
| Farklılaşma (`differentiation`) | Model + kod üst sınırı | Rakiplerin hiçbirinde olmayan, müşteri için önemli bir özellik | Rakiplerde de olan bir özellik belirgin şekilde daha iyi (fiyat, hız, kalite) | Farklı segment, bölge ya da fiyat modeli | Sadece küçük farklar ("daha iyi hizmet" iddiası) | Mevcut teklifle aynı |
| Patent riski (`patent_risk`) | Kod | Hiç ilgili patent yok | Sadece `loose` (uzaktan ilgili) | En az 1 `similar` (benzer çözüm) | 1 `same` (aynı çözüm) | 2 ya da daha fazla `same` |
| Fon (`funding`) | Kod | 2+ güvenilir uygun program | 1 güvenilir uygun program | Uygun program var ama tarihleri doğrulanmamış | Sadece `loose` program | Hiç program yok |
| Uygulanabilirlik (`feasibility`) | Model + kod üst sınırı | Gelir modeli kaynakla kanıtlanmış, aşama ve ekip yeterli, ciddi mevzuat/sermaye engeli yok | Bilinmeyenler küçük | Makul ama önemli bilinmeyenler var (ekip, maliyet) | Ciddi engel (lisans, yüksek sermaye) | Yasal/teknik olarak gerçekçi değil |

### Kod kuralları

| Kriter | Kural |
|---|---|
| Pazar | Pazar ajanının bulgularında A/B sınıfı kaynak yoksa puan en fazla 3. |
| Rekabet | Rakip ajanı her rakip satırına `direct: true/false` yazar (aynı çözüm ve aynı hedef müşteri). n = `direct: true` satır sayısı. Pazar ve rakip ajanları, hedef pazarda AYNI hizmeti veren sağlayıcıların sayısını veren bulguya ("200+ hizmet firması", "yaklaşık 20 firma") `provider_count: true` etiketi koyar. Hangi ajanın bulgusunda olursa olsun n = max(doğrudan rakip sayısı, provider_count). Etiket sadece bulguda sağlayıcı sayısı varsa kalır; sayı kaynak metninde geçmelidir (mevcut grounding kuralı). Etiketsiz bulgu sayılmaz. Gerekçe hangisinin kullanıldığını yazar (ör. "2 doğrudan rakip; pazar bulgusunda kaynakta 200 sağlayıcı geçiyor. Sağlayıcı sayısı kullanıldı → 1/5"). |
| Farklılaşma | Doğrudan (`direct: true`) rakip bulunmadıysa puan en fazla 4. |
| Patent riski | Patent ajanı her patente `relation: same / similar / loose` ve tek cümlelik `relation_reason` yazar. **`same`** SADECE patent fikrin sunduğu çözümün kendisini kapsıyorsa (hizmetin yöntemi/iş modeli ya da ürünün ana işlevi). Hazır bir cihazı kullanan bir hizmet için cihazın donanım/tasarım patentleri en fazla **`similar`**; sadece aynı alandaki genel teknoloji **`loose`**. Belirsizse düşük ilişki seçilir. Prompt'ta 3 örnek var (ör. drone ilaçlama HİZMETİ için "Drone for agriculture" donanım patenti = `similar`). Kod: gerekçesi olmayan ya da gerekçesi kaynakta olmayan sayı içeren (boşaltılan) `same` satırı `similar` sayılır. Raporda "bu hukuki bir serbest kullanım (FTO) analizi değildir" notu yer alır. |
| Fon | Hibe ajanı her programa `fit: direct / general / loose` yazar. Resmî kaynak başvuruların yıl boyu açık olduğunu söylüyorsa `rolling: true` olur; bu ifade kaynak metninde geçmelidir, yoksa kod `rolling`'i siler. **Güvenilir uygun program** = `fit` ≠ `loose` VE (`deadline_verified: true` VEYA `rolling: true`). |
| Uygulanabilirlik | Fikir tanımında ekip ("Ekip ve kaynaklar") boşsa ya da "Belirtilmedi" ise puan en fazla 4. |

- Kodun hesapladığı kriterlerde (rekabet, patent riski, fon) modelin önerisi yok sayılır. Gerekçe metnini kod yazar (ör. "7 doğrudan rakip bulundu → 2/5"). Kaynak id'leri karara giren satırların kaynaklarıdır.
- Üst sınır uygulandıysa gerekçeye kısa bir not eklenir (ör. "üst sınır 3: A/B kaynak yok").
- İlgili ajan sonuç üretemediyse (ör. hibe ajanı başarısız) kod hesaplı kriter için modelin önerisi kullanılır ve bu durum `errors`'a yazılır.
- Ölçüt metinleri tek yerdedir (`rubric.ts`). Tarama ajanları, ana ajan ve toplu ön eleme aynı metni kullanır.

## C) Ağırlıklar ve formül

```
Puan = Σ ağırlık × (kriter puanı − 1) / 4 × 100      (yuvarlanır, 0-100)
Bant: 0-49 zayıf, 50-69 orta, 70-100 iyi
```

| Kriter | Sürüm 1 (eski) | Sürüm 2 (yeni) |
|---|---|---|
| Pazar | 0.20 | 0.20 |
| Rekabet | 0.20 | 0.15 |
| Farklılaşma | 0.15 | 0.15 |
| Patent riski | 0.15 | 0.15 |
| Fon | 0.10 | 0.10 |
| Uygulanabilirlik | 0.20 | 0.25 |

### Sürüm kaydı

| Nerede | Ne yazılır |
|---|---|
| `reports.score_breakdown` | `scoring_version: 2`, `weights` (kullanılan ağırlıklar) ve kriter dökümü |
| `reports.content.scoring` | `{ version: 2, weights }` (web, PDF ve mobil buradan okur) |

- Sürümsüz (eski) raporlar sürüm 1 ağırlıklarıyla gösterilir ve yeniden hesaplanmaz. Bu ağırlıklar o raporların üretildiği ağırlıklardır.
- Web ve PDF'teki "Ağırlık %x" etiketi rapordaki kayıttan okunur, sabitten değil.

### Toplu değerlendirme

| Grup | Puan |
|---|---|
| Kriter seti olmayan eski grup (`criteria` null), sonradan eklenen belgeler dahil | Sürüm 1 ağırlıkları (`LEGACY_SCORE_WEIGHTS`), aynı formül |
| Kurumun kriter seçtiği grup | Değişmedi: `Σ(önem × (puan − 1)) / Σ(önem × 4) × 100` |

Toplu ön elemede web araması olmadığı için kod hesaplı kurallar (rakip sayısı, patent ilişkisi, program tarihleri, üst sınırlar) orada uygulanmaz; sadece ölçüt metinleri ortaktır.

## D) Karşılaştırma betiği

```bash
npm run rescore-compare --workspace=@sra/worker -- --limit 10
```

Son 10 tamamlanmış taramanın kayıtlı ajan çıktılarından kod hesaplı kriterleri (rekabet, patent riski, fon, pazar üst sınırı) yeni kurallarla hesaplar ve eski/yeni tabloyu yazdırır. Model çağırmaz, veritabanına yazmaz. Eski çıktılarda `direct` / `relation` / `fit` etiketleri yoksa "etiket yok", bulgularda `provider_count` yoksa "provider_count yok" yazar.

"dayanak" sütunu: rekabette doğrudan rakip sayısı mı sağlayıcı sayısı mı kullanıldı (ve hangi ajanın bulgusu); patentte gerekçeli satır sayısı ve gerekçesiz olduğu için `similar` sayılan `same` satırları; pazarda üst sınır uygulandı mı.
