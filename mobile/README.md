# Mobil uygulama (Expo)

Startup Research Agent'ın telefon uygulaması: giriş/kayıt, fikir girişi ve canlı tarama, ön rapor ve kararlar (ele / iyileştir / kabul et), sürüm geçmişi ve karşılaştırma, detaylı rapor, PDF ve paylaşım linki.
Expo SDK 58 (React Native 0.88, React 19.3), TypeScript ve expo-router kullanır.

- Ekranlar `src/app/` altında: `(auth)/login`, `(auth)/signup`, `(tabs)/ideas`, `(tabs)/reports`, `(tabs)/settings`, `idea/new` (tanım akışı), `idea/[id]` (canlı ilerleme, ön rapor, kararlar, sürümler), `report/[id]` (detaylı rapor ya da ön rapor).
- Kayıt: açık kayıt kapalıyken (varsayılan) mobil kayıt veritabanında reddedilir ve "Kayıt sadece davetle" gösterilir. Davetli kullanıcı linki telefonun tarayıcısında açıp web'den kayıt olur, sonra mobilde giriş yapar (`docs/orgs.md`). Listeler (fikirler, raporlar) sadece kullanıcının kendi kayıtlarını gösterir; kurum kayıtları web'de.
- Fikir akışı web API'sini kullanır (`EXPO_PUBLIC_API_URL`): `POST /api/ideas/define` (tanım adımı) ve `POST /api/ideas` (onay, iş kuyruğa). İstekler kullanıcının Supabase oturum token'ıyla gider (`Authorization: Bearer`). Bu yüzden telefonda fikir girerken bilgisayarda web uygulaması (`npm run dev`) açık olmalı. Taramayı worker (`npm run worker`) çalıştırır.
- Kararlar, çeviri, PDF ve paylaşım da web API'sinden, aynı Bearer token'la: `POST /api/ideas/[id]/decision` (ele / iyileştir / kabul et / yeniden tara), `POST /api/reports/[id]/translate` (rapor arayüz dilinde değilse), `POST /api/reports/[id]/pdf` (60 sn geçerli imzalı adres; dosya `expo-file-system` ile indirilir, `expo-sharing` ile paylaşım menüsü açılır), `POST /api/reports/[id]/share` (1 / 7 / 30 günlük link; telefonun paylaşım menüsü açılır).
- Paylaşım linki `EXPO_PUBLIC_API_URL` adresini kullanır. Bu yerel IP ise link sadece aynı Wi-Fi ağında açılır; web yayına alınınca herkes için çalışır.
- Günlük tarama sınırı tanım adımında da kontrol edilir: sınır doluysa model çağrılmaz, soru sorulmaz, mesaj gösterilir.
- İlerleme ekranı Supabase Realtime ile `jobs` ve `agent_runs`'ı dinler. Bağlantı koparsa 3 sn'de bir yeniler; uygulama arka plandan dönünce durumu yeniden okur. Satır biçimleri ve kurallar web ile ortak: `web/src/lib/jobs/progress.ts`, `web/src/lib/ideas/{answers,versions,decision}.ts`, `web/src/lib/reports/{localize,highlights,links}.ts` doğrudan içe aktarılır (React'siz saf dosyalar).
- Veri Supabase'ten publishable key ile okunur; RLS sayesinde kullanıcı sadece kendi raporlarını görür. Oturum `expo-secure-store` içinde saklanır.
- Ortak şemalar `packages/shared`'den gelir (giriş/kayıt doğrulaması dahil). Puan bandı `@sra/agents/score`'dan alınır.
- Metinler web ile aynıdır: `web/messages/*.json` doğrudan kullanılır. Sadece mobile özgü metinler `mobile/messages/*.json` içinde, `Mobile` alanındadır. Yeni metin eklerken iki dili birlikte güncelleyin.
- **Mobilde asla secret key, Tavily, Gemini veya Groq anahtarı olmaz.** `EXPO_PUBLIC_` değerleri uygulamanın içine gömülür ve okunabilir. Ağır işler web API'sinde ve worker'da kalır.

## Telefonda çalıştırma (Windows)

### 1. Bir kez yapılacaklar

1. Telefona **Expo Go** uygulamasını kurun (App Store / Google Play). Expo Go'nun SDK 58'i desteklemesi gerekir. Uygulama mağazadaki en güncel sürüm olmalı.
2. Expo hesabı açın (https://expo.dev/signup). Expo Go artık projeyi açmak için giriş istiyor. Bilgisayarda ve telefonda **aynı hesapla** giriş yapın:
   ```powershell
   npx expo login
   ```
   Telefonda: Expo Go → Profil → Giriş.
3. Kök dizinde bağımlılıkları kurun: `npm install`.
4. Ortam dosyasını hazırlayın: `mobile/.env.example` dosyasını `mobile/.env` olarak kopyalayın ve doldurun:
   - `EXPO_PUBLIC_SUPABASE_URL`: `web/.env.local` içindeki `NEXT_PUBLIC_SUPABASE_URL` ile aynı.
   - `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: `web/.env.local` içindeki `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` ile aynı.
   - `EXPO_PUBLIC_API_URL`: bilgisayarın yerel IP'si ve web portu, örneğin `http://192.168.1.20:3000`. IP'yi bulmak için PowerShell'de `ipconfig` çalıştırın ve **Wi-Fi** bağdaştırıcısının "IPv4 Address" satırına bakın.

   `mobile/.env` git'e girmez.
5. Kayıt onayı için (isteğe bağlı): Supabase Dashboard → Authentication → URL Configuration → **Redirect URLs** listesine `http://<IP>:3000/**` ekleyin. Eklenmezse onay e-postasındaki bağlantı web'in Site URL'sine döner. Hesap yine onaylanır, ama telefonda açılan sayfa yüklenmeyebilir.

### 2. Her seferinde

1. Telefon ve bilgisayar **aynı Wi-Fi ağında** olmalı.
2. Kök dizinde:
   ```powershell
   npm run mobile
   ```
3. Terminalde bir QR kod çıkar:
   - **Android**: Expo Go → "Scan QR code".
   - **iPhone**: Kamera uygulamasıyla QR'ı okutun, açılan bağlantıya dokunun.
4. İlk açılış biraz sürer (JavaScript paketi hazırlanır). Değişiklikler kaydedince uygulama kendini yeniler. `.env` değiştiyse Expo'yu durdurup yeniden başlatın.

### 3. Bağlanamıyorsa

- **Windows Güvenlik Duvarı**: İlk çalıştırmada "Node.js'e izin ver" penceresi çıkarsa **Özel ağlar** için izin verin. Wi-Fi bağlantınızın ağ profili "Özel" olmalı (Ayarlar → Ağ ve İnternet → Wi-Fi → bağlantı → Ağ profili türü).
- **Okul / kafe / misafir ağları** cihazların birbirini görmesini engelleyebilir. Tünel kullanın:
  ```powershell
  npm run mobile -- --tunnel
  ```
  İlk seferde `@expo/ngrok` kurmayı sorar, onaylayın. Tünel daha yavaştır ama ağ engeline takılmaz.
- **Önbellek**: Garip hatalarda `npm run mobile -- --clear`.
- **"Ayarlar eksik" ekranı**: `mobile/.env` eksik veya yanlış yerde. Expo'yu yeniden başlatın.
- **SDK uyumsuz hatası**: Expo Go'yu mağazadan güncelleyin.

## Komutlar (`mobile/` içinde)

```bash
npx expo install <paket>  # paket eklerken npm install yerine (SDK ile uyumlu sürüm seçer)
npm run lint              # expo lint
npm run typecheck         # tsc --noEmit
npm test                  # node --test (çeviri anahtarları, çoğul metinler, API, sürüm/karar modeli, rapor)
npx expo export --platform android   # paketin derlendiğini doğrular (dist/ oluşturur)
npx expo-doctor           # bağımlılık / ayar kontrolü
```

Expo Go sadece kendi içindeki yerel (native) modülleri çalıştırır. Yerel kodlu yeni bir kütüphane eklenirse development build gerekir (`npx expo run:android` veya EAS).

## Monorepo notları

- Metro ayarı gerekmez: SDK 52+ npm workspaces'ı kendisi tanır (`metro.config.js` yok). Paketler kökte kurulur.
- `react` ve `react-native` monorepoda **tek kopya** olmalı. Web de React 19.3.0 kullanıyor. Sürüm yükseltirken `npm why react-native` ile kontrol edin.

## Android APK (EAS Build)

- Profil: `eas.json` içindeki `preview` (`buildType: "apk"`, `distribution: "internal"`, `environment: "preview"`). Paket adı `com.nazardasci.sra`, sürüm `app.json`'dan (`appVersionSource: "local"`): yeni APK'da `android.versionCode`'u bir artırın.
- `EXPO_PUBLIC_API_URL` canlı site olarak `eas.json`'da sabit. `EXPO_PUBLIC_SUPABASE_URL` ve `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` EAS'e `eas env:set --environment preview --visibility plaintext` ile bir kez verilir (`.env` git'e girmediği için EAS'e yüklenmez). Bunlar zaten public değerlerdir; secret / AI anahtarları mobil uygulamaya hiçbir şekilde verilmez.
- Derleme (`mobile/` içinde): `npx eas-cli@latest build -p android --profile preview`
- İkonlar ve splash `node mobile/scripts/generate-icons.mjs` ile üretilir (koyu zemin, turkuaz "i" işareti; uygulamadaki `IdeonMark` ile aynı geometri).

## EAS Update (APK'yı yeniden kurmadan güncelleme)

- `expo-updates` kurulu; `app.json`: `runtimeVersion.policy = "appVersion"`, `updates.checkAutomatically = "ON_LOAD"`, `fallbackToCacheTimeout = 0`. Uygulama açılışta beklemeden arka planda güncellemeyi kontrol edip indirir, **bir sonraki açılışta** uygular.
- `preview` profili `preview` kanalına bağlı (`eas.json`). Sadece JS/metin/görsel değişikliği yayınlamak için (`mobile/` içinde):
  `npx eas-cli@latest update --channel preview --environment preview --message "kısa açıklama"`
- Runtime sürümü `version`'dan gelir (şu an 1.1.0). Yerel modül eklendiğinde veya `version` artırıldığında yeni APK gerekir; eski APK'lar yeni sürümün güncellemelerini almaz.

## Hedef pazar bölgesi

Mobil uygulama şimdilik bölge seçimi sunmaz ve `market_region` göndermez: açtığı fikirler `TR` (Türkiye)
sayılır. Web'deki ABD / Türkiye seçimi için bkz. [`docs/regions.md`](../docs/regions.md).

## Dil ve ilk açılış

- Diller: Türkçe, English, Español, Русский. İlk açılışta dil seçimi (telefonun dili desteklenen dillerden biriyse önceden seçili), sonra 3 ekranlık tanıtım (bir kez; Ayarlar → "Tanıtımı tekrar izle"), sonra giriş.
- Metinler: `web/messages/{tr,en}.json` + `mobile/messages/*.json`. `web/messages/es.json` ve `ru.json` sadece mobilin ve PDF'in kullandığı alanları içerir; web arayüzü tr/en kalır (`routing.locales`).
- Arayüz es/ru iken yeni tarama, iyileştirme ve derin araştırma o dilde yazılır (istekte `locale`). Web bu raporları kendi dilinde (tr/en) çeviri önbelleğiyle gösterir.
