// Toplu değerlendirme demosu için 6 örnek başvuru belgesi üretir.
// Çalıştırma (kök dizinden): node tests/fixtures/batch/generate.mjs
//
// Buradaki girişimler, kişiler, kurumlar ve sayılar KURGUSALDIR (CLAUDE.md kural 5):
// gerçek bir şirketi ya da başvuruyu temsil etmez; her belgenin başında da yazar.
// Kaliteleri bilerek farklıdır (ön eleme sıralamasını göstermek için):
//
//   01-guclu-akilli-sulama-tr.pdf      güçlü  · Türkçe   · PDF
//   02-strong-clinic-scheduling-en.docx güçlü · İngilizce · DOCX
//   03-orta-kafe-stok-tr.docx           orta   · Türkçe   · DOCX
//   04-medium-pet-sitting-en.pdf        orta   · İngilizce · PDF
//   05-zayif-sosyal-ag-tr.pdf           zayıf  · Türkçe   · PDF
//   06-weak-crypto-rewards-en.docx      zayıf  · İngilizce · DOCX
//
// Not: react-pdf, Noto fontunun fi / fl / ff bitişik harflerini PDF metin
// katmanına harf kaybıyla yazıyor. PDF metinlerinde bu harf çiftleri yok.

import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";

const require = createRequire(path.join(import.meta.dirname, "../../../web/package.json"));
const React = require("react");
const { Document, Page, Text, Font, StyleSheet, renderToBuffer } = await import(
  pathToFileURL(require.resolve("@react-pdf/renderer")).href
);
const JSZip = require("jszip");

const out = (name) => path.join(import.meta.dirname, name);
const h = React.createElement;

const BANNER_TR = "ÖRNEK / KURGUSAL BELGE: Gerçek bir girişim ya da başvuru değildir. Demo ve test içindir.";
const BANNER_EN = "EXAMPLE / MADE-UP DOCUMENT: not a real company or application. For demos and tests only.";

// ---------- PDF ----------

const fonts = path.join(import.meta.dirname, "../../../web/public/fonts");
Font.register({
  family: "Noto",
  fonts: [
    { src: path.join(fonts, "NotoSans-Regular.ttf") },
    { src: path.join(fonts, "NotoSans-Bold.ttf"), fontWeight: "bold" },
  ],
});
const styles = StyleSheet.create({
  page: { fontFamily: "Noto", fontSize: 10.5, padding: 48, lineHeight: 1.45 },
  banner: { fontSize: 9, color: "#a33", marginBottom: 12 },
  h1: { fontSize: 17, fontWeight: "bold", marginBottom: 12, lineHeight: 1.3 },
  h2: { fontSize: 12.5, fontWeight: "bold", marginTop: 12, marginBottom: 4 },
  p: { marginBottom: 6 },
});

/** doc: { banner, title, intro: string[], sections: [heading, paragraph][] } */
async function writePdf(name, doc) {
  const T = (key, style, text) => h(Text, { key, style }, text);
  const pdf = h(
    Document,
    { title: `${doc.title} (example)` },
    h(
      Page,
      { size: "A4", style: styles.page },
      T("banner", styles.banner, doc.banner),
      T("title", styles.h1, doc.title),
      ...doc.intro.map((p, i) => T(`i${i}`, styles.p, p)),
      ...doc.sections.flatMap(([heading, para], i) => [T(`h${i}`, styles.h2, heading), T(`p${i}`, styles.p, para)]),
    ),
  );
  await writeFile(out(name), await renderToBuffer(pdf));
}

// ---------- DOCX ----------

const escapeXml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const para = (text, style) =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;

async function writeDocx(name, doc) {
  const paragraphs = [
    ["Title", doc.title],
    [null, doc.banner],
    ...doc.intro.map((p) => [null, p]),
    ...doc.sections.flatMap(([heading, text]) => [
      ["Heading1", heading],
      [null, text],
    ]),
  ];
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs
    .map(([style, text]) => para(text, style))
    .join("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:rPr><w:b/><w:sz w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:spacing w:before="240"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>
</w:styles>`;
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`,
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
  );
  zip.file(
    "word/_rels/document.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  );
  zip.file("word/document.xml", documentXml);
  zip.file("word/styles.xml", stylesXml);
  await writeFile(out(name), await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}

// ---------- 1. Güçlü · TR · PDF ----------

await writePdf("01-guclu-akilli-sulama-tr.pdf", {
  banner: BANNER_TR,
  title: "Kuluçka Programı Başvurusu: DamlaSense",
  intro: ["Girişimin adı: DamlaSense (kurgusal)", "Başvuru türü: Erken aşama teknoloji girişimi"],
  sections: [
    ["1. Yönetici Özeti", "DamlaSense, orta ölçekli meyve bahçeleri için toprak nemi sensörleri ve sulama vanalarını tek bir mobil panelde birleştiren bir akıllı sulama sistemidir. Sistem, sensör verisi ve hava tahmini ile her parsel için sulama zamanını ve süresini otomatik ayarlar."],
    ["2. Problem", "Bahçe sahipleri sulamayı çoğunlukla takvime göre yapıyor; bu da su ve elektrik israfına, bazı parsellerde ise verim kaybına yol açıyor. Mevcut otomasyon sistemleri büyük işletmelere göre tasarlanmış ve kurulumu pahalı."],
    ["3. Hedef Müşteri", "Birincil müşteri: 20-200 dönüm arası elma, kiraz ve şeftali bahçesi işleten üreticiler. İkincil müşteri: bu üreticilere hizmet veren tarım danışmanları ve sulama birlikleri. İlk hedef bölge: Isparta ve Niğde."],
    ["4. Çözüm ve Ürün", "Güneş enerjili, düşük güç tüketen sensör düğümleri; mevcut vanalara takılan uzaktan kumandalı adaptör; Türkçe mobil uygulama. Uygulama, parsel bazında su tüketimini ve tasarruf oranını raporlar."],
    ["5. Pazar", "Hedef bölgelerde binlerce orta ölçekli meyve bahçesi bulunuyor ve kuraklık nedeniyle su kullanımına yönelik düzenlemeler sıkılaşıyor. Üreticilerle yaptığımız 40 görüşmenin 31'inde sulama maliyeti ilk üç sorun arasında sayıldı (görüşme notları ektedir; kurgusal veri)."],
    ["6. Rekabet ve Farklılaşma", "Büyük yabancı sulama otomasyonu üreticileri ve birkaç yerli sensör girişimi var. DamlaSense mevcut vanalara uyum sağlayan adaptörü sayesinde altyapı değişikliği gerektirmiyor; kurulum maliyeti rakiplere göre belirgin şekilde düşük. Türkçe destek ve yerel bayi ağı ile sahada hizmet veriyoruz."],
    ["7. Fikri Mülkiyet", "Vana adaptörünün mekanik tasarımı için faydalı model başvurusu yapıldı (kurgusal). Yazılım tarafında açık kaynak bileşenler lisanslarına uygun kullanılıyor; yakın bir patentle çakışma tespit etmedik."],
    ["8. Gelir Modeli", "Donanım tek seferlik satış (sensör ve adaptör seti) ve dönüm başına yıllık yazılım aboneliği. Bayiler üzerinden kurulum hizmetinden komisyon."],
    ["9. Ekip", "Üç kurucu (kurgusal kişiler): ziraat mühendisi ve sulama uzmanı bir kurucu, gömülü sistemler alanında beş yıllık deneyimi olan bir donanım mühendisi, tarım ürünleri satışında çalışmış bir iş geliştirme sorumlusu."],
    ["10. Mevcut Durum ve Çekiş", "MVP üç pilot bahçede bir sezon boyunca çalıştı; pilot bahçelerde su tüketiminde ölçülen azalma ve kullanıcı geri bildirimleri raporlandı. İki bahçe ücretli aboneliğe geçmek için niyet mektubu verdi."],
    ["11. Finansman İhtiyacı", "Önümüzdeki 12 ay için kamu destekli bir Ar-Ge hibe programına ve melek yatırıma başvurmayı planlıyoruz. Kaynak; üretim, saha ekibi ve bayi ağının genişletilmesi için kullanılacak."],
  ],
});

// ---------- 2. Strong · EN · DOCX ----------

await writeDocx("02-strong-clinic-scheduling-en.docx", {
  banner: BANNER_EN,
  title: "Accelerator Application: SlotWise",
  intro: ["Startup name: SlotWise (fictional)", "Programme track: Health and care software"],
  sections: [
    ["Executive Summary", "SlotWise is a scheduling and reminder platform for small physiotherapy and dental clinics. It predicts no-shows from booking history and fills gaps automatically from a waiting list via SMS and WhatsApp."],
    ["Problem", "Small clinics lose revenue to missed appointments and spend staff time on phone reminders. Existing practice-management suites are expensive and designed for hospital groups."],
    ["Target Customer", "Independent clinics with 2-15 practitioners, starting with physiotherapy and dental clinics in Istanbul and Izmir, then other EU markets with similar clinic structures."],
    ["Solution", "A web dashboard and patient messaging service that integrates with the two most common local booking tools. A no-show risk score flags risky bookings; the waiting list is offered freed slots automatically."],
    ["Market", "Thousands of small private clinics operate in our launch cities. Interviews with 25 clinic managers showed that missed appointments are a top-three operational problem (interview notes attached; made-up data)."],
    ["Competition and Differentiation", "General booking apps and large practice-management suites exist. SlotWise focuses on no-show prediction and automatic gap filling for small clinics, with a price point and setup time suited to them, and local-language messaging."],
    ["Intellectual Property and Regulation", "The risk model is built on the clinic's own booking history; no health records are processed. We are completing a data-protection assessment for patient contact data under local privacy law. No patent conflict identified in our own review."],
    ["Business Model", "Monthly subscription per practitioner, plus a small fee per SMS. Annual plans with a discount."],
    ["Team", "Two founders (fictional): a former clinic operations manager with eight years of experience, and a software engineer who built booking systems for a hospital group. A part-time data scientist advises on the risk model."],
    ["Stage and Traction", "Live MVP used by 6 paying pilot clinics for four months; pilot clinics report a measurable drop in no-shows. Monthly recurring revenue is growing month over month (figures in appendix; made-up data)."],
    ["Funding", "Seeking a pre-seed round and applying to a public innovation grant to expand sales and complete the integration with a third booking tool."],
  ],
});

// ---------- 3. Orta · TR · DOCX ----------

await writeDocx("03-orta-kafe-stok-tr.docx", {
  banner: BANNER_TR,
  title: "Kuluçka Başvurusu: StokKahve",
  intro: ["Girişimin adı: StokKahve (kurgusal)"],
  sections: [
    ["Özet", "StokKahve, bağımsız kafelerin stok ve sipariş takibini kolaylaştıran bir mobil uygulama fikridir. Kafeler süt, kahve çekirdeği ve tek kullanımlık ürünlerin stoğunu girer, uygulama azalan ürünleri hatırlatır."],
    ["Problem", "Küçük kafeler stoğu defter ya da tablo ile takip ediyor; bazı ürünler bitiyor, bazıları ise bozuluyor."],
    ["Hedef Müşteri", "Şehir merkezlerindeki bağımsız kafeler."],
    ["Çözüm", "Basit bir stok listesi, azalan ürün bildirimi ve tedarikçiye tek dokunuşla sipariş gönderme. İleride satış verisine göre talep tahmini eklenebilir."],
    ["Gelir Modeli", "Aylık abonelik. Tedarikçilerden komisyon alınması da düşünülüyor."],
    ["Ekip", "Kurucu, bir kafede iki yıl çalışmış bir bilgisayar mühendisliği öğrencisi (kurgusal). Tasarım için bir arkadaşından destek alıyor."],
    ["Mevcut Durum", "Ekran tasarımları hazır, henüz çalışan bir ürün yok. Beş kafe sahibi ile kısa görüşmeler yapıldı."],
  ],
});

// ---------- 4. Medium · EN · PDF (no fi / fl / ff letter pairs) ----------

await writePdf("04-medium-pet-sitting-en.pdf", {
  banner: BANNER_EN,
  title: "Incubator Application: PawNearby",
  intro: ["Startup name: PawNearby (made-up)"],
  sections: [
    ["Summary", "PawNearby is a mobile app that matches dog and cat owners with vetted pet sitters who live in the same neighbourhood, so short-notice care is easier to arrange."],
    ["Problem", "Pet owners struggle to arrange care at short notice, and many do not trust strangers with their pets."],
    ["Target Customers", "Working pet owners in large cities, and students or retirees who want to earn extra income as sitters."],
    ["Solution", "Neighbourhood-based matching, sitter reviews, in-app booking and payment, and photo updates during each visit."],
    ["Business Model", "A commission on each booking paid by the owner."],
    ["Team", "Two co-founders (made-up): a product designer and a backend developer, both pet owners. No operations or marketing experience yet."],
    ["Stage", "A clickable prototype has been tested with 12 pet owners. No sitters have been onboarded yet."],
  ],
});

// ---------- 5. Zayıf · TR · PDF ----------

await writePdf("05-zayif-sosyal-ag-tr.pdf", {
  banner: BANNER_TR,
  title: "Başvuru: Herkes İçin Sosyal Ağ",
  intro: ["Girişimin adı: Bağlan (kurgusal)"],
  sections: [
    ["Proje", "Herkesin kullanabileceği yeni bir sosyal ağ yapmak istiyoruz. İnsanlar mevcut sosyal ağlardan sıkıldı, biz daha iyi bir tane yapacağız."],
    ["Neden biz", "Çok istekliyiz ve sosyal medyayı çok iyi biliyoruz. Kısa sürede milyonlarca kullanıcıya ulaşacağımıza inanıyoruz."],
    ["Plan", "Önce uygulamayı yapacağız, sonra reklam ile büyüyeceğiz."],
  ],
});

// ---------- 6. Weak · EN · DOCX ----------

await writeDocx("06-weak-crypto-rewards-en.docx", {
  banner: BANNER_EN,
  title: "Application: CoinCart",
  intro: ["Startup name: CoinCart (fictional)"],
  sections: [
    ["Idea", "CoinCart will give shoppers our own crypto token as a reward for every purchase in any shop. The token will become very valuable as more people use it."],
    ["Market", "Everyone who shops is a potential user."],
    ["Next steps", "Launch the token and then sign up shops."],
  ],
});

console.log("batch fixtures yazıldı");
