import type { FullReport, ReportSentence } from "@sra/shared";

// Rapor üst bölümü: karar cümlesi, 3 risk, 3 kilit bulgu. Yeni metin ya da sayı
// üretilmez; cümleler raporun kendi bölümlerinden, kaynak etiketleriyle alınır.
//   - Karar: yönetici özetinin ilk cümlesi (fikrin genel değerlendirmesi).
//   - Riskler: SWOT tehditleri. "Riskler" bölümü bağlam cümleleriyle (ör. pazar
//     büyüklüğü) başlayabildiği için sadece SWOT yoksa kullanılır.
// Kaynak kontrolünün işaretlediği cümleler ve varsayımlar öne çıkarılmaz.

export type ReportHighlights = {
  verdict: ReportSentence | null;
  risks: ReportSentence[];
  findings: ReportSentence[];
};

const COUNT = 3;

function sentencesOf(report: FullReport, id: string): ReportSentence[] {
  const section = report.sections.find((s) => s.id === id);
  return (section?.paragraphs.flat() ?? []).filter((s) => !s.flag);
}

export function reportHighlights(report: FullReport): ReportHighlights {
  const summary = sentencesOf(report, "executive_summary");
  const verdict = summary[0] ?? sentencesOf(report, "recommendations")[0] ?? null;
  const sourced = (list: ReportSentence[]) => list.filter((s) => s.source_ids.length > 0 && s !== verdict);
  const findings = [...sourced(summary), ...sourced(sentencesOf(report, "market"))].slice(0, COUNT);
  const threats = sourced((report.swot?.threats ?? []).filter((item) => !item.flag && !item.assumption));
  const risks = (threats.length ? threats : sourced(sentencesOf(report, "risks"))).slice(0, COUNT);
  return { verdict, risks, findings };
}
