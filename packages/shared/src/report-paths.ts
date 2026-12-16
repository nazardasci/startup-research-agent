import type { FullReport, PreliminaryReport, ReportSentence } from "./schemas.ts";

// Rapordaki metin birimleri ve yolları (makullük kontrolü için). Ajan tarafı
// (@sra/agents plausibility.ts) iddiaları bu yollarla kaydeder; web ve PDF aynı
// yolla iddiayı cümleye bağlar ve yanına uyarı işareti koyar. Çeviri raporun
// yapısını değiştirmediği için yollar çevrilmiş içerikte de geçerlidir.
//
// Ön rapor:     summary, recommendation_rationale, pivots.<i>, scores.<criterion>
// Detaylı rapor: sections.<i>.paragraphs.<j>.<k>, roadmap.phases.<i>.<alan>.<k>,
//               roadmap.mvp_features.<k>, roadmap.deferred.<k>,
//               contacts.institutions.<i>.why.<k>, canvas.<kutu>.<k>, swot.<alan>.<k>,
//               competitors.<i>.price, grants.<i>.amount
// Yol haritasının success_metrics maddeleri HEDEFTİR (bulgu değil): kontrol edilmez.

export type ReportTextUnit = {
  location: string;
  text: string;
  /** Metnin bağlı olduğu kaynaklar (raporun kaynakçasındaki id'ler) */
  source_ids: string[];
  /** Detaylı rapordaki cümle nesnesi (arayüz uyarıyı bu cümlenin yanına koyar) */
  sentence?: ReportSentence;
};

const isFull = (report: PreliminaryReport | FullReport): report is FullReport => "sections" in report;

function sentences(prefix: string, items: readonly ReportSentence[]): ReportTextUnit[] {
  return items.map((sentence, k) => ({ location: `${prefix}.${k}`, text: sentence.text, source_ids: sentence.source_ids, sentence }));
}

export function reportTextUnits(report: PreliminaryReport | FullReport): ReportTextUnit[] {
  if (!isFull(report)) {
    return [
      { location: "summary", text: report.summary, source_ids: [] },
      { location: "recommendation_rationale", text: report.recommendation_rationale, source_ids: [] },
      ...report.pivots.map((text, i) => ({ location: `pivots.${i}`, text, source_ids: [] })),
      ...report.scores.map((s) => ({ location: `scores.${s.criterion}`, text: s.rationale, source_ids: s.source_ids })),
    ];
  }
  const units: ReportTextUnit[] = [];
  report.sections.forEach((section, i) =>
    section.paragraphs.forEach((paragraph, j) => units.push(...sentences(`sections.${i}.paragraphs.${j}`, paragraph))),
  );
  report.roadmap?.phases.forEach((phase, i) => {
    for (const key of ["goal", "tasks", "risks", "budget"] as const) units.push(...sentences(`roadmap.phases.${i}.${key}`, phase[key]));
  });
  if (report.roadmap) {
    units.push(...sentences("roadmap.mvp_features", report.roadmap.mvp_features));
    units.push(...sentences("roadmap.deferred", report.roadmap.deferred));
  }
  report.contacts?.institutions.forEach((inst, i) => units.push(...sentences(`contacts.institutions.${i}.why`, inst.why)));
  if (report.canvas) for (const [box, items] of Object.entries(report.canvas)) units.push(...sentences(`canvas.${box}`, items));
  if (report.swot) for (const [quadrant, items] of Object.entries(report.swot)) units.push(...sentences(`swot.${quadrant}`, items));
  report.competitors.forEach((c, i) => {
    if (c.price) units.push({ location: `competitors.${i}.price`, text: c.price, source_ids: [c.source_id] });
  });
  report.grants.forEach((g, i) => {
    if (g.amount) units.push({ location: `grants.${i}.amount`, text: g.amount, source_ids: [g.source_id] });
  });
  return units;
}
