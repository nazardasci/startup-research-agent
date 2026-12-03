// Belge yükleme testleri ve demo için örnek dosyaları üretir.
// Çalıştırma (kök dizinden): node tests/fixtures/generate.mjs
//
// Buradaki girişimler, kişiler ve sayılar KURGUSALDIR (CLAUDE.md kural 5):
// gerçek bir şirketi ya da başvuruyu temsil etmez; belgelerin üstünde de yazar.
//
//   ornek-basvuru-tr.pdf        Türkçe kuluçka merkezi başvurusu (PDF, 2 sayfa)
//   sample-application-en.docx  İngilizce hızlandırıcı başvurusu (DOCX)
//   sample-notes.txt            Kısa düz metin fikir notu (TXT)
//   scanned-no-text.pdf         Metin katmanı olmayan PDF (taranmış belge yerine)

import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";

const require = createRequire(path.join(import.meta.dirname, "../../web/package.json"));
const React = require("react");
const { Document, Page, Text, View, Font, StyleSheet, renderToBuffer } = await import(
  pathToFileURL(require.resolve("@react-pdf/renderer")).href
);
const JSZip = require("jszip");

const out = (name) => path.join(import.meta.dirname, name);
const h = React.createElement;

// ---------- Türkçe PDF ----------

const fonts = path.join(import.meta.dirname, "../../web/public/fonts");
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

const trSections = [
  ["1. Yönetici Özeti", [
    "Hasatİz, küçük ölçekli sebze üreticilerini mahalle restoranlarına doğrudan bağlayan bir sipariş ve lojistik platformudur. Üretici hasat planını uygulamaya girer, restoranlar haftalık siparişlerini önceden verir; ortak teslimat rotaları ile ürün aynı gün mutfağa ulaşır.",
  ]],
  ["2. Problem", [
    "Küçük üreticiler ürünlerini çoğunlukla aracılar üzerinden satıyor ve satış koşulları üzerinde söz hakları az. Restoranlar ise taze ve yerel ürüne düzenli erişemiyor; tedarik zinciri uzun olduğu için ürün mutfağa geç ve kaybı yüksek ulaşıyor.",
  ]],
  ["3. Hedef Müşteri", [
    "Birincil müşteri: büyükşehirlerde günlük menü hazırlayan bağımsız restoranlar ve kafeler. İkincil taraf: şehre 150 km mesafe içindeki küçük sebze üreticileri ve üretici birlikleri.",
  ]],
  ["4. Çözüm", [
    "Web ve mobil uygulama: üretici hasat takvimi, restoran ön sipariş ekranı, sipariş eşleştirme ve ortak teslimat rotası planlama. Ödeme platform üzerinden yapılır; kalite şikâyetleri fotoğraf ile bildirilir.",
  ]],
  ["5. Gelir Modeli", [
    "Restoranlardan aylık abonelik ücreti ve her siparişten küçük bir komisyon alınır. Üreticiler için platform ücretsizdir. İleride lojistik hizmeti ayrı bir ücretle sunulabilir.",
  ]],
  ["6. Ekip", [
    "Kurucu ekip üç kişiden oluşur: tarım ekonomisi yüksek lisansı olan bir ürün yöneticisi, iki yıllık mobil uygulama deneyimi olan bir yazılım geliştirici ve restoran işletmeciliği geçmişi olan bir operasyon sorumlusu. (Kurgusal kişiler.)",
  ]],
  ["7. Mevcut Durum", [
    "Tıklanabilir bir prototip hazırlandı ve iki restoran ile görüşmeler yapıldı. Henüz satış yok; kuluçka programı süresince pilot bir mahallede deneme planlanıyor.",
  ]],
  ["8. Programdan Beklentiler", [
    "Mentorluk (özellikle lojistik ve gıda güvenliği mevzuatı), ilk pilot için çalışma alanı ve yatırımcı ağına erişim.",
  ]],
];

// Not: react-pdf, fontun fi/fl/ff bitişik harflerini (ligatür) PDF metin
// katmanına harf kaybıyla yazıyor ("fiyat" -> "fyat"). Bu yüzden Türkçe
// metinde bu harf çiftleri kullanılmadı.
const T = (props, text) => h(Text, props, text);

const trPdf = h(
  Document,
  { title: "Örnek kuluçka başvurusu (kurgusal)" },
  h(
    Page,
    { size: "A4", style: styles.page },
    T({ style: styles.banner }, "ÖRNEK / KURGUSAL BELGE: Gerçek bir girişim ya da başvuru değildir. Demo ve test içindir."),
    T({ style: styles.h1 }, "Kuluçka Merkezi Başvuru Formu"),
    T({ style: styles.p }, "Girişimin adı: Hasatİz (kurgusal)"),
    T({ style: styles.p }, "Başvuru dönemi: Örnek dönem"),
    ...trSections.flatMap(([title, paras], i) => [
      T({ key: `h${i}`, style: styles.h2, break: i === 5 }, title),
      ...paras.map((p, j) => T({ key: `p${i}-${j}`, style: styles.p }, p)),
    ]),
  ),
);
await writeFile(out("ornek-basvuru-tr.pdf"), await renderToBuffer(trPdf));

// ---------- Metinsiz PDF (taranmış belge benzeri: sadece şekiller) ----------

const scanned = h(
  Document,
  null,
  h(
    Page,
    { size: "A4", style: { padding: 48 } },
    h(View, { style: { height: 40, backgroundColor: "#ccc", marginBottom: 16 } }),
    ...Array.from({ length: 18 }, (_, i) =>
      h(View, { key: i, style: { height: 8, width: `${60 + ((i * 7) % 35)}%`, backgroundColor: "#999", marginBottom: 10 } }),
    ),
  ),
);
await writeFile(out("scanned-no-text.pdf"), await renderToBuffer(scanned));

// ---------- İngilizce DOCX ----------

const escapeXml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const para = (text, style) =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;

const enParagraphs = [
  ["Title", "Accelerator Application Form"],
  [null, "FICTIONAL EXAMPLE: not a real company or application. For demos and tests only."],
  [null, "Startup name: ReLoop Kits (fictional)"],
  ["Heading1", "Executive Summary"],
  [null, "ReLoop Kits rents reusable, sanitised packaging kits to small online clothing shops, so they can ship orders without single-use plastic mailers. Customers return the kit through any partner parcel locker and the shop is credited."],
  ["Heading1", "Problem"],
  [null, "Small e-commerce sellers want to cut packaging waste but reusable packaging systems are built for large retailers: they need high volumes, warehouse integration and upfront investment."],
  ["Heading1", "Target Customer"],
  [null, "Independent online clothing and accessories shops that ship a few hundred orders a month, starting in one metropolitan area."],
  ["Heading1", "Solution"],
  [null, "A subscription service that delivers packaging kits in batches, a simple shop dashboard and a returns flow based on QR codes on each kit. Returned kits are cleaned and redistributed."],
  ["Heading1", "Business Model"],
  [null, "Monthly subscription tiers based on the number of kits, plus a per-kit fee for lost or damaged kits."],
  ["Heading1", "Team"],
  [null, "Two founders (fictional): one with a background in supply chain operations, one full-stack developer."],
  ["Heading1", "Current Stage"],
  [null, "We have built a working MVP with a handful of pilot shops and are preparing a paid launch."],
];

const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${enParagraphs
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
await writeFile(out("sample-application-en.docx"), await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));

// ---------- TXT ----------

await writeFile(
  out("sample-notes.txt"),
  `ÖRNEK / KURGUSAL fikir notu (test için)

Problem: Apartman yöneticileri aidat ve arıza takibini kâğıtla yapıyor.
Hedef müşteri: Orta büyüklükteki sitelerin yöneticileri.
Çözüm: Aidat, duyuru ve arıza kaydını tek yerde toplayan mobil uygulama.
Gelir modeli: Daire başına aylık küçük bir ücret.
`,
);

console.log("fixtures yazıldı");
