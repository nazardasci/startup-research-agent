import { regionProfile, type AgentOutput, type MarketRegion, type ReportLanguage, type ReportRegion } from "@sra/shared";

// Hedef pazar bölgesine göre ajan yardımcıları (docs/regions.md). Listeler @sra/shared
// region.ts'te (RegionProfile); burada sadece prompt satırı ve kodun yazdığı notlar var.

/** TR dışındaki bölgelerde prompt'a eklenen hedef pazar satırı (TR prompt'u değişmez) */
export function regionPromptRule(region: MarketRegion): string {
  const profile = regionProfile(region);
  return `- Target market region: ${profile.name_en}. Money amounts for this market are in ${profile.currency}; copy them as written, never convert.`;
}

/** Rapora yazılan bölge kaydı (web/PDF'te gösterilir) */
export function reportRegion(region: MarketRegion = "TR"): ReportRegion {
  return { code: region, currency: regionProfile(region).currency };
}

const SBIR_PATTERN = /\b(?:SBIR|STTR)\b/i;

/** SBIR/STTR uygunluk notu (sayı içermez: rapordaki sayılar sadece bulgulardan gelir) */
export const SBIR_NOTE: Record<ReportLanguage, string> = {
  tr: "SBIR/STTR uygunluğu: bu programlara ABD'de kurulu ve çoğunluğu ABD vatandaşı ya da daimi oturum sahibine ait küçük işletmeler başvurabilir.",
  en: "SBIR/STTR eligibility: these programs are open to small businesses that are based in the U.S. and majority-owned by U.S. citizens or permanent residents.",
  es: "Requisitos SBIR/STTR: pueden solicitarlos pequeñas empresas con sede en EE. UU. y cuya mayoría pertenezca a ciudadanos o residentes permanentes de EE. UU.",
  ru: "Требования SBIR/STTR: подать заявку могут малые предприятия, зарегистрированные в США, большинство долей которых принадлежит гражданам или постоянным жителям США.",
};

/** Hibe tablosunda SBIR/STTR programı var mı */
export function hasSbirProgram(outputs: readonly Pick<AgentOutput, "agent" | "table">[]): boolean {
  const rows = outputs.find((o) => o.agent === "grants")?.table ?? [];
  return rows.some((r) => typeof r.program === "string" && SBIR_PATTERN.test(r.program));
}

/** Bölgeye özgü kısa notlar (kod yazar). US: hibe tablosunda SBIR/STTR varsa uygunluk notu. */
export function regionNotes(
  outputs: readonly Pick<AgentOutput, "agent" | "table">[],
  region: MarketRegion = "TR",
  locale: ReportLanguage,
): string[] {
  if (region === "US" && hasSbirProgram(outputs)) return [SBIR_NOTE[locale]];
  return [];
}
