# Eda için notlar

## Kurum linki arama servisine gidiyor (`contacts.institutions[].url`)

**Belirti:** Detaylı raporun "Kimlerle iletişime geçmeli" tablosunda bir kurumun linki kurumun sitesi yerine `tavily.com` adresine gidiyordu.

**Kök neden:** `packages/agents/src/plan.ts` içindeki `interpretContacts`, kurumun adresini modelin seçtiği kaynağın adresinden alıyor (`url: source.url`). Model kurumu, kurumun kendi sitesi olmayan bir arama sonucuna bağlarsa o sayfanın adresi "kurum sitesi" olur. Eleme yapan `NOT_OFFICIAL` listesinde sosyal ağlar, ansiklopedi ve video siteleri var, `tavily.com` gibi arama servisleri yok. Kaynağın kurumla aynı alan adında olup olmadığı da kontrol edilmiyor.

**Web tarafında yapılan geçici önlem:** `web/src/lib/reports/links.ts` arama servisi alan adlarını eliyor. Sayfada ve PDF'te link gizleniyor, yerine "Resmi site bulunamadı" yazıyor. Veritabanındaki rapor değiştirilmedi.

**Ajan tarafı için öneri:**

1. `NOT_OFFICIAL` listesine arama servisi alan adlarını (`tavily.com` vb.) ekle.
2. Kaynak kurumun kendi sitesi değilse (haber, liste, dizin sayfası) adresi resmi site gibi kaydetme. Uygun adres yoksa kurumu çıkar ya da adresi boş bırakacak şekilde şemayı güncelle (`packages/shared` iki tarafı da etkiler).
3. Bu durum için `plan.test.ts` içine örnek veriyle bir test ekle.
