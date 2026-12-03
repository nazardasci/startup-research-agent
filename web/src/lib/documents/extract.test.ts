import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { detectKind, extractDocumentText, MAX_DOCUMENT_BYTES, normalizeText } from "./extract.ts";

// Metin çıkarma testleri, kökteki tests/fixtures dosyalarıyla (KURGUSAL örnek
// belgeler; yeniden üretmek için: node tests/fixtures/generate.mjs).

const fixture = async (name: string) =>
  new Uint8Array(await readFile(path.join(import.meta.dirname, "../../../../tests/fixtures", name)));

test("PDF: Türkçe başvurudan metin çıkar (iki sayfa, Türkçe karakterler)", async () => {
  const result = await extractDocumentText("ornek-basvuru-tr.pdf", await fixture("ornek-basvuru-tr.pdf"));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.kind, "pdf");
  assert.match(result.text, /Kuluçka Merkezi Başvuru Formu/);
  assert.match(result.text, /Yönetici Özeti/);
  assert.match(result.text, /Gelir Modeli\nRestoranlardan aylık abonelik/);
  // 2. sayfa da okunur
  assert.match(result.text, /Programdan Beklentiler/);
  assert.doesNotMatch(result.text, /\u200c/);
});

test("DOCX: İngilizce başvurudan metin çıkar", async () => {
  const result = await extractDocumentText("sample-application-en.docx", await fixture("sample-application-en.docx"));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.kind, "docx");
  assert.match(result.text, /Accelerator Application Form/);
  assert.match(result.text, /Executive Summary\n/);
  assert.match(result.text, /Business Model/);
});

test("TXT: UTF-8 ve UTF-16 metin", async () => {
  const bytes = await fixture("sample-notes.txt");
  const result = await extractDocumentText("notlar.TXT", bytes);
  assert.equal(result.ok, true);
  if (result.ok) assert.match(result.text, /Gelir modeli: Daire başına/);

  const utf16 = new Uint8Array([0xff, 0xfe, ...new Uint8Array(Buffer.from("Örnek fikir: çiftçiler için ğüşıöç uygulama", "utf16le"))]);
  const decoded = await extractDocumentText("a.txt", utf16);
  assert.equal(decoded.ok && decoded.text, "Örnek fikir: çiftçiler için ğüşıöç uygulama");
});

test("metinsiz (taranmış) PDF: noPdfText", async () => {
  assert.deepEqual(await extractDocumentText("tarama.pdf", await fixture("scanned-no-text.pdf")), { ok: false, error: "noPdfText" });
});

test("boş ya da çok kısa DOCX/TXT: noText", async () => {
  assert.deepEqual(await extractDocumentText("a.txt", new TextEncoder().encode("  kısa \n")), { ok: false, error: "noText" });
});

test("boyut sınırı: 4 MB'ı aşan dosya okunmadan reddedilir; tam 4 MB okunur; boş dosya empty", async () => {
  assert.equal(MAX_DOCUMENT_BYTES, 4 * 1024 * 1024);
  const atLimit = new Uint8Array(MAX_DOCUMENT_BYTES).fill(0x61); // "aaa…" (TXT)
  const ok = await extractDocumentText("sinirda.txt", atLimit);
  assert.equal(ok.ok, true);
  const big = new Uint8Array(MAX_DOCUMENT_BYTES + 1);
  big.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
  assert.deepEqual(await extractDocumentText("buyuk.pdf", big), { ok: false, error: "tooLarge" });
  assert.deepEqual(await extractDocumentText("bos.pdf", new Uint8Array()), { ok: false, error: "empty" });
});

test("tür: uzantı ve imza birlikte kontrol edilir", async () => {
  const pdf = await fixture("ornek-basvuru-tr.pdf");
  const docx = await fixture("sample-application-en.docx");
  assert.equal(detectKind("a.PDF", pdf), "pdf");
  assert.equal(detectKind("a.docx", docx), "docx");
  assert.equal(detectKind("a.docx", pdf), null); // uzantı yalan söylüyor
  assert.equal(detectKind("a.pdf", docx), null);
  assert.equal(detectKind("a.txt", pdf), null);
  assert.equal(detectKind("a.doc", docx), null); // eski Word desteklenmez
  assert.equal(detectKind("dosya", pdf), null);
  assert.deepEqual(await extractDocumentText("a.png", pdf), { ok: false, error: "unsupportedType" });
});

test("bozuk dosya: unreadable (hata fırlatmaz)", async () => {
  const broken = new TextEncoder().encode("%PDF-1.7\nbu bir pdf değil");
  assert.deepEqual(await extractDocumentText("bozuk.pdf", broken), { ok: false, error: "unreadable" });
  const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(await extractDocumentText("bozuk.docx", zip), { ok: false, error: "unreadable" });
});

test("normalizeText: kontrol ve sıfır genişlikli karakterler atılır, satırlar korunur", () => {
  assert.equal(normalizeText("a\u0000b\u200c c\r\n\r\n\r\n\r\nd\t\u00a0 e "), "ab c\n\nd e");
});
