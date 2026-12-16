import {
  reportTextUnits,
  type FullReport,
  type Plausibility,
  type PlausibilityClaim,
  type ReportSentence,
} from "@sra/shared";

// Rakam makullük kontrolünün görünümü (saf; sayfa, PDF ve tarayıcı kullanır).
// Kontrol sonucu olmayan (eski) raporlarda hiçbir şey değişmez: içerik aynı
// nesne olarak döner, işaret ve özet gösterilmez.
//
// Detaylı raporun cümleleri sunucu bileşenlerinde çizildiği için (context yok),
// işaretler içeriğin KOPYASINDAKİ cümle nesnelerine eklenir (MarkedSentence);
// Sentence bileşeni işareti oradan okur. Rakip fiyatı ve hibe tutarı gibi tablo
// hücreleri için yol -> iddialar haritası döner.

export type MarkedSentence = ReportSentence & { plausibility?: PlausibilityClaim[] };

/** Kontrol edilmesi gereken iddialar (şüpheli ya da kaynakta yok) */
export function flaggedClaims(plausibility: Plausibility | null | undefined): PlausibilityClaim[] {
  return plausibility?.claims.filter((c) => c.status !== "consistent") ?? [];
}

/** Rapordaki yol -> o yerdeki kontrol edilmesi gereken iddialar */
export function marksByLocation(plausibility: Plausibility | null | undefined): Map<string, PlausibilityClaim[]> {
  const marks = new Map<string, PlausibilityClaim[]>();
  for (const claim of flaggedClaims(plausibility)) marks.set(claim.location, [...(marks.get(claim.location) ?? []), claim]);
  return marks;
}

/**
 * Detaylı raporun şüpheli cümlelerini işaretler. Kontrol sonucu yoksa ya da
 * işaretlenecek bir şey yoksa içerik AYNI nesne olarak döner (eski raporlar).
 */
export function annotateFullReport(report: FullReport): { content: FullReport; marks: Map<string, PlausibilityClaim[]> } {
  const marks = marksByLocation(report.plausibility);
  if (!marks.size) return { content: report, marks };
  const content = structuredClone(report);
  for (const unit of reportTextUnits(content)) {
    const claims = marks.get(unit.location);
    if (unit.sentence && claims) (unit.sentence as MarkedSentence).plausibility = claims;
  }
  return { content, marks };
}

/** Cümlenin işaretleri (işaretsizse boş) */
export const sentenceMarks = (sentence: ReportSentence): PlausibilityClaim[] => (sentence as MarkedSentence).plausibility ?? [];

/**
 * Model notu raporun (kontrolün) dilinde yazılır; arayüz başka dildeyse (çeviri)
 * gösterilmez, gerekçe kodlarının çevirisi yeterli.
 */
export const showModelNote = (plausibility: Plausibility | null | undefined, locale: string) =>
  Boolean(plausibility && plausibility.language === locale);

/** Özetteki satırın ve işaretin bağlantısı */
export const claimAnchor = (claim: Pick<PlausibilityClaim, "id">) => `plausibility-${claim.id}`;
