# Kurumlar, davet ve kurum kotası

Pilot kurumlar için kapalı (davetli) kullanım. Migration: `supabase/migrations/20261224000002_organizations.sql`
ve `20261224000003_org_service_grants.sql` (service_role izinleri)
(politika tablosu ve uygulanmadan önceki davranış: `docs/database.md`). Kurumsuz kullanıcılar ve bugünkü
davranış değişmez.

## Env (web, sadece sunucu)

| Env | Varsayılan | Ne yapar |
|---|---|---|
| `SRA_OPEN_SIGNUP` | boş (kapalı) | `1`: herkese açık kayıt. Veritabanında `app_settings.open_signup` da `true` olmalı (ikisi birlikte) |
| `SRA_ADMIN_USER_IDS` | boş | `/admin` sayfasını ve `/api/admin/*` uçlarını kullanabilen hesaplar (virgülle user id) |
| `SRA_GLOBAL_DAILY_JOBS` | 30 | tüm sistemin günlük iş sınırı (eski ad `SRA_GLOBAL_DAILY_JOB_LIMIT` hâlâ okunur) |
| `SRA_CLAUDE_USER_IDS` | boş | değişmedi; ayrıca `claude_enabled` kurumların üyeleri Claude kullanır |
| `SRA_QUOTA_BYPASS_USER_IDS` | boş | değişmedi: hiçbir sınıra (kurum kotası ve bütçesi dahil) takılmaz |

## Kayıt

- Açık kayıt **varsayılan kapalı**. Kapalıyken `/signup` form göstermez, "sadece davetle" der; sunucu eylemi de
  davet tokenı olmadan `signupClosed` döner.
- Kayıt yolu: yöneticinin verdiği `/<dil>/invite/<token>` linki. Sayfa davetin kurumunu ve e-postasını gösterir;
  e-posta alanı sabittir. Sunucu: token biçimi → sha256 → davet; geçerlilik ve e-posta eşleşmesi → daveti ayırır
  (`claimed_at`, koşullu güncelleme: aynı anda iki istekten biri geçer) → `auth.admin.createUser` (e-posta onaylı,
  çünkü link elden verildi) → üyelik + `accepted_at` (tek kullanımlık) → oturum açılır. Üyelik yazılamazsa açılan
  hesap silinir.
- Geçersiz / süresi geçmiş / kullanılmış / iptal edilmiş davet ayırt edilmeden "geçersiz" denir.
- **Mobil ve doğrudan Supabase kaydı** veritabanında reddedilir (`auth.users` trigger'ı `signup_gate`): mobil
  "Kayıt sadece davetle" gösterir. Davet linki telefonun tarayıcısında açılıp web'den kayıt olunur; sonra mobilde giriş.
- Mevcut hesaplar girişe devam eder. Giriş yapmış ve e-postası davettekiyle aynı olan kullanıcı `/invite/<token>`'da
  "Kuruma katıl" ile katılır. Bir kullanıcı en fazla bir kurumda (`alreadyMember`).
- E-posta gönderilmez: yönetici linki kopyalayıp iletir. Link sadece oluşturulduğu anda görünür (veritabanında özet).
- Hız sınırı: davet sayfası ve kayıt / katılım IP başına 10 dakikada 20 (sunucu belleğinde; birden çok örnekte
  örnek başına).

## Yönetim (`/admin`)

Sadece `SRA_ADMIN_USER_IDS`. Diğerlerine sayfa ve uçlar **404** (varlığı belli olmaz). Tüm işlemler sunucuda,
yönetici kontrolünden sonra service role ile; uçlar kullanıcı başına dakikada 60 istekle sınırlı.

| Uç | Ne yapar |
|---|---|
| `POST /api/admin/orgs` | kurum oluştur (ad, bölge, aylık tarama / derin / toplu belge kotası, aylık bütçe USD, `claude_enabled`) |
| `PATCH /api/admin/orgs/<id>` | kurum ayarlarını değiştir |
| `POST /api/admin/orgs/<id>/invitations` | davet oluştur `{ email, role, locale }` → `{ id, link }` (7 gün geçerli) |
| `DELETE /api/admin/invitations/<id>` | daveti iptal et (`revoked_at`; kullanılmış davet iptal edilmez) |

Sayfa: kurumlar, üyeler (ad, e-posta, rol), davetler (bekliyor / kullanıldı / iptal / süresi doldu) ve kurumun bu
ayki kullanımı (tarama, derin, belge, harcanan USD).

## Kota ve maliyet

- Kurum üyesinde kişisel **günlük** kota yerine kurumun **aylık** kotası (UTC takvim ayı) uygulanır:
  `scan` işleri `monthly_scan_quota`, `deep` işleri `monthly_deep_quota`, toplu yüklemeyle açılan fikirler
  `monthly_doc_quota`. Sayım kurumun fikirlerine (`ideas.org_id`) bağlı işlerden; başarısız işler sayılmaz.
- **Bütçe**: kurumun bu ayki işlerinin `jobs.spent_usd` toplamı (başarısızlar dahil) `monthly_budget_usd`'ye
  ulaşınca yeni iş açılmaz (`orgBudget`). İş başı bütçeler ($0.25 tarama / $1 derin) aynen.
- Toplu değerlendirmede kişisel sınır atlanır ama kurum kotası ve global sınır uygulanır.
- Kurumsuz kullanıcı: bugünkü günlük kota aynen. `SRA_QUOTA_BYPASS_USER_IDS` hiçbir sınıra takılmaz.
- Kalan hak: Ayarlar "Kurum: X. Bu ay kalan: …" gösterir; `GET /api/quota` kurum üyesine `org` alanını ekler ve
  `scan` / `deep` sayıları kurumun aylık hakkıdır (mobil ve web göstergesi aynı alanları okur).

## Claude

Sağlayıcı `anthropic` olur: kullanıcı `SRA_CLAUDE_USER_IDS`'teyse (`reason=allowed_user`) ya da kurumu
`claude_enabled` ise (`reason=allowed_org`); değilse legacy (`reason=not_allowed`). `SRA_LLM_PROVIDER=anthropic` ve
anahtar yine gerekli (`legacy_selected` / `no_key`). Web oturum kullanıcısının kurumunu, worker işin sahibinin
kurumunu okur (kurum okunamazsa legacy).

## Arayüz

- Kurum üyeleri "Toplu değerlendirme"yi görür; listede kurumun grupları ve başkasının açtığı grupta "Açan: <ad>".
  Başkasının grubu salt okunurdur (tarama, belge ekleme, kabul yok; sadece raporlar açılır).
- Yeni fikir ve yeni grup formunda varsayılan pazar bölgesi kurumunki.
- Kişisel veri olarak sadece e-posta saklanır (davette; hesap e-postası zaten Supabase Auth'ta).

## Bilinen sınırlar

- Hız sınırları sunucu belleğinde: birden çok sunucu örneğinde toplam sınır örnek sayısıyla çarpılır.
- Kota kontrolü ile iş ekleme arasında kilit yok: aynı anda gelen istekler sınırı birkaç iş aşabilir (günlük kota ile aynı).
- Kurumdan çıkarma ve kurum silme arayüzü yok (SQL Editor ile; kurumun fikri varsa kurum silinemez: `on delete restrict`).
