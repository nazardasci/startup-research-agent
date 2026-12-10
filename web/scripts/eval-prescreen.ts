// Toplu değerlendirmenin ön elemesini GERÇEK modelle 6 demo belgede ölçer
// (tests/fixtures/batch; KURGUSAL belgeler). Birim testleri sahte model kullanır;
// bu script modelin puanlarını, "belirtilmemiş" kararlarını ve süreleri gösterir.
// Web'deki gibi: özet ve ön eleme AYNI ANDA, ikisi de Lite ile başlayan zincirde, düşük
// akıl yürütme, belgeler sırayla.
//
//   npm run eval:prescreen --workspace=web
//
// Gerçek API çağrısı yapar (belge başına 2 çağrı, toplam 12). Anahtar, belge
// metni ya da istek içeriği yazdırmaz; sadece dosya, puanlar, süre ve model adı.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { getModel, prescreenDocument, summarizeDocument } from "@sra/agents";
// Web'in kendi metin çıkarma kodu (unpdf, mammoth) ve script'lerin ortam yükleyicisi
import { extractDocumentText } from "../src/lib/documents/extract.ts";
import { loadEnv } from "../../packages/agents/scripts/env.ts";

loadEnv(process.argv[2]);

const dir = path.join(import.meta.dirname, "../../tests/fixtures/batch");
const expected: [string, string, [number, number]][] = [
  ["01-guclu-akilli-sulama-tr.pdf", "güçlü", [70, 100]],
  ["02-strong-clinic-scheduling-en.docx", "güçlü", [70, 100]],
  ["03-orta-kafe-stok-tr.docx", "orta", [40, 60]],
  ["04-medium-pet-sitting-en.pdf", "orta", [40, 60]],
  ["05-zayif-sosyal-ag-tr.pdf", "zayıf", [0, 39]],
  ["06-weak-crypto-rewards-en.docx", "zayıf", [0, 39]],
];

const used = { summary: "", prescreen: "" };
const model = (key: keyof typeof used, liteFirst: boolean) =>
  getModel("main", process.env, undefined, (u) => (used[key] = u.modelId), undefined, { attemptTimeoutMs: 45_000, liteFirst });

let inBand = 0;
const started = Date.now();
for (const [file, label, [min, max]] of expected) {
  const extracted = await extractDocumentText(file, new Uint8Array(await readFile(path.join(dir, file))));
  if (!extracted.ok) {
    console.log(`${file}: okunamadı (${extracted.error})`);
    continue;
  }
  const t0 = Date.now();
  let summaryMs = 0;
  let prescreenMs = 0;
  try {
    const [, prescreen] = await Promise.all([
      summarizeDocument({ text: extracted.text, locale: "tr" }, { model: model("summary", true) }).finally(() => (summaryMs = Date.now() - t0)),
      prescreenDocument({ text: extracted.text, locale: "tr" }, { model: model("prescreen", true) }).finally(() => (prescreenMs = Date.now() - t0)),
    ]);
    const ok = prescreen.score >= min && prescreen.score <= max;
    if (ok) inBand++;
    const criteria = prescreen.criteria.map((c) => `${c.criterion}=${c.value}${c.stated ? "" : "*"}`).join(" ");
    console.log(
      `${ok ? "✓" : "✗"} ${file} [${label} ${min}-${max}] puan ${prescreen.score} | ${criteria} | ` +
        `özet ${(summaryMs / 1000).toFixed(1)} sn (${used.summary}), ön eleme ${(prescreenMs / 1000).toFixed(1)} sn (${used.prescreen})`,
    );
  } catch (error) {
    console.log(`✗ ${file}: hata (${error instanceof Error ? error.name : "?"})`);
  }
}
console.log(`\nBantta: ${inBand}/${expected.length} · toplam ${((Date.now() - started) / 1000).toFixed(0)} sn · * = belgede belirtilmemiş (sabit puan)`);
