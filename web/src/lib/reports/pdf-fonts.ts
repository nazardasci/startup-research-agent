import { join } from "node:path";
import { Font } from "@react-pdf/renderer";

export const PDF_FONT_FAMILY = "Noto Sans";

const FONT_DIR = join(process.cwd(), "public", "fonts");
const VARIANTS = [
  { file: "NotoSans-Regular.ttf", fontWeight: 400, fontStyle: "normal" },
  { file: "NotoSans-Bold.ttf", fontWeight: 700, fontStyle: "normal" },
  { file: "NotoSans-Italic.ttf", fontWeight: 400, fontStyle: "italic" },
  { file: "NotoSans-BoldItalic.ttf", fontWeight: 700, fontStyle: "italic" },
] as const;

Font.register({
  family: PDF_FONT_FAMILY,
  fonts: VARIANTS.map(({ file, fontWeight, fontStyle }) => ({
    src: join(FONT_DIR, file),
    fontWeight,
    fontStyle,
  })),
});
// Sözcükleri bölme (Türkçe için yanlış tirelemeyi önler)
Font.registerHyphenationCallback((word) => [word]);

type GlyphFont = { characterSet: number[]; glyphForCodePoint(codePoint: number): unknown };
const primed = new WeakSet<object>();
// Latin, Latin Extended ve Kiril (ru raporlar: "Й" = И + breve, "ё" = е + iki nokta):
// bileşik harflerin tabanları bunlardır. Kontrol karakterleri boşluk glifini,
// U+FB01 gibi hazır bağlı harfler "fi" ligatürünü paylaşır; onlar önce yüklenirse
// satırlar sözcük ortasından kırılır, bu yüzden aralık dışında kalırlar.
const isBaseLetter = (codePoint: number) =>
  (codePoint >= 0x20 && codePoint <= 0x24f && !(codePoint >= 0x7f && codePoint <= 0x9f)) ||
  (codePoint >= 0x400 && codePoint <= 0x4ff);

/**
 * Her PDF üretiminden önce çağrılır. fontkit glifleri önbelleğe alır: "İ" gibi
 * bileşik bir glif önce çizilirse bileşeni "I" karakter kodu boş olarak
 * önbelleğe girer ve PDF'te görünür ama kopyalanamaz/aranamaz. Tüm glifleri
 * önce karakter koduyla yüklemek bunu önler. Küçükten büyüğe gidilir ki
 * paylaşılan gliflerde Latin karakter öncelikli olsun.
 */
export async function preparePdfFonts(): Promise<void> {
  for (const { fontWeight, fontStyle } of VARIANTS) {
    const descriptor = { fontFamily: PDF_FONT_FAMILY, fontWeight, fontStyle };
    await Font.load(descriptor);
    const font = (Font.getFont(descriptor) as unknown as { data: GlyphFont | null }).data;
    if (!font || primed.has(font)) continue;
    for (const codePoint of [...font.characterSet].filter(isBaseLetter).sort((a, b) => a - b)) {
      font.glyphForCodePoint(codePoint);
    }
    primed.add(font);
  }
}
