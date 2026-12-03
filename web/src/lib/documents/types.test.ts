import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanFileName, DOCUMENT_ERRORS, hasDocumentExtension, MAX_DOCUMENT_BYTES } from "./types.ts";

const webDir = join(import.meta.dirname, "..", "..", "..");
const messages = (locale: string) => JSON.parse(readFileSync(join(webDir, "messages", `${locale}.json`), "utf8"));

test("belge hata kodlarının metni tr ve en'de var (IdeaDocument.errors.*)", () => {
  for (const locale of ["tr", "en"]) {
    const errors = messages(locale).IdeaDocument.errors as Record<string, string>;
    for (const code of DOCUMENT_ERRORS) assert.equal(typeof errors[code], "string", `${locale}: ${code}`);
  }
  assert.match(messages("tr").IdeaDocument.errors.noPdfText, /^Bu PDF'te okunabilir metin yok\./);
  assert.equal(messages("tr").IdeaDocument.warning, "Şimdilik gizli veya kişisel veri içeren belge yüklemeyin.");
});

test("arayüz metinleri sunucudaki boyut sınırıyla aynı (4 MB, tr/en)", () => {
  const mb = `${MAX_DOCUMENT_BYTES / 1024 / 1024} MB`;
  assert.equal(mb, "4 MB");
  for (const locale of ["tr", "en"]) {
    const doc = messages(locale).IdeaDocument;
    assert.ok(doc.formats.includes(mb), `${locale}: formats`);
    assert.ok(doc.errors.tooLarge.includes(mb), `${locale}: errors.tooLarge`);
  }
});

test("dosya adı: yol ve kontrol karakterleri atılır, 255 karakter", () => {
  assert.equal(cleanFileName("C:\\Users\\x\\başvuru.pdf"), "başvuru.pdf");
  assert.equal(cleanFileName("../../etc/a\u0000b.txt"), "ab.txt");
  assert.equal(cleanFileName("a".repeat(300)).length, 255);
  assert.equal(cleanFileName("dir/"), "");
});

test("uzantı: pdf, docx, txt (büyük/küçük harf fark etmez)", () => {
  assert.ok(hasDocumentExtension("A.PDF"));
  assert.ok(hasDocumentExtension("b.docx"));
  assert.ok(hasDocumentExtension("c.txt"));
  assert.ok(!hasDocumentExtension("d.doc"));
  assert.ok(!hasDocumentExtension("pdf"));
});
