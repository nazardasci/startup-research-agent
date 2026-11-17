import type { FullReport, ReportSentence, SentenceFlag, SourceCheckSummary } from "@sra/shared";

// Kaynak kontrolü (CLAUDE.md kural 1 ve 2): detaylı rapor metni cümlelere
// bölünür, her cümlenin [s3] / [s3, s5] biçimindeki kaynak referansları
// ayrılır ve şu cümleler işaretlenir:
//   unknown_source   : var olmayan bir kaynak id'sine atıf yapıyor
//   unsourced_number : rakam ya da yüzde içeriyor ama geçerli bir kaynağı yok
// İşaretli cümleler atılmaz; rapor sayfası onları gri ve uyarı simgesiyle
// gösterir, işaretli cümle sayısı rapora yazılır.

/** [s3], [s3, s5], [S3; s5] gibi referanslar (harf + rakam) */
const CITATION = /\[\s*([a-z]+\d+(?:\s*[,;]\s*[a-z]+\d+)*)\s*\]/gi;

/** Metni cümlelere böler; nokta sonrası gelen "[s3]" önceki cümleye eklenir. */
export function splitSentences(text: string): string[] {
  const parts = text
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?])\s+(?=[\p{Lu}\p{N}"'(\[])/u)
    .map((s) => s.trim())
    .filter(Boolean);
  const sentences: string[] = [];
  for (const part of parts) {
    // Sadece referanstan oluşan parça ("[s3]." ya da "[s3] Sonraki cümle"): baştaki referanslar öncekine
    const lead = part.match(/^((?:\[[^\]]*\]\s*)+)[.!?]?\s*/);
    if (lead && sentences.length && CITATION.test(lead[1])) {
      CITATION.lastIndex = 0;
      sentences[sentences.length - 1] += ` ${lead[1].trim()}`;
      const rest = part.slice(lead[0].length).trim();
      if (rest) sentences.push(rest);
      continue;
    }
    CITATION.lastIndex = 0;
    sentences.push(part);
  }
  return sentences;
}

/** Cümleden referansları çıkarır: temiz metin + id'ler (küçük harf, sırayla, tekrarsız) */
export function parseCitations(sentence: string): { text: string; ids: string[] } {
  const ids: string[] = [];
  for (const match of sentence.matchAll(CITATION)) {
    for (const id of match[1].split(/[,;]/)) {
      const clean = id.trim().toLowerCase();
      if (clean && !ids.includes(clean)) ids.push(clean);
    }
  }
  const text = sentence
    .replace(CITATION, "")
    .replace(/\s+([.,;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
  return { text, ids };
}

/** Rakam ya da yüzde içeriyor mu? */
export const hasNumber = (text: string) => /\d|%/.test(text);

/** Tek cümleyi kontrol eder; bilinmeyen id'ler cümleden çıkarılır ama cümle işaretlenir. */
export function checkSentence(sentence: string, knownIds: ReadonlySet<string>): ReportSentence | null {
  const { text, ids } = parseCitations(sentence);
  if (!text || !/[\p{L}\p{N}]/u.test(text)) return null;
  const valid = ids.filter((id) => knownIds.has(id));
  let flag: SentenceFlag | null = null;
  if (valid.length < ids.length) flag = "unknown_source";
  else if (valid.length === 0 && hasNumber(text)) flag = "unsourced_number";
  return { text, source_ids: valid, flag };
}

/** Bir paragrafı cümlelere bölüp kontrol eder. */
export function checkParagraph(paragraph: string, knownIds: ReadonlySet<string>): ReportSentence[] {
  return splitSentences(paragraph).flatMap((s) => checkSentence(s, knownIds) ?? []);
}

/** Kontrol edilmiş cümlelerin özeti (rapora yazılır). */
export function summarizeSourceCheck(sentences: readonly ReportSentence[]): SourceCheckSummary {
  const unsourced = sentences.filter((s) => s.flag === "unsourced_number").length;
  const unknown = sentences.filter((s) => s.flag === "unknown_source").length;
  return { sentences: sentences.length, flagged: unsourced + unknown, unsourced_number: unsourced, unknown_source: unknown };
}

/**
 * Detaylı raporun kaynak kontrolüne giren tüm cümleleri: bölümler ve ek
 * bölümler (yol haritası, kurum gerekçeleri, kanvas, SWOT).
 */
export function fullReportSentences(report: FullReport): ReportSentence[] {
  const roadmap = report.roadmap;
  return [
    ...report.sections.flatMap((s) => s.paragraphs.flat()),
    ...(roadmap?.phases.flatMap((p) => [...p.goal, ...p.tasks, ...p.success_metrics, ...p.risks, ...p.budget]) ?? []),
    ...(roadmap?.mvp_features ?? []),
    ...(roadmap?.deferred ?? []),
    ...(report.contacts?.institutions.flatMap((i) => i.why) ?? []),
    ...(report.canvas ? Object.values(report.canvas).flat() : []),
    ...(report.swot ? Object.values(report.swot).flat() : []),
  ];
}
