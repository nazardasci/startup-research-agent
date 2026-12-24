import { LEGACY_MARKET_REGION, MarketRegionSchema, regionProfile, type MarketRegion, type ReportRegion } from "@sra/shared";

// Hedef pazar bölgesi (ideas.market_region, evaluation_batches.market_region; docs/regions.md).
// Saf modül: API rotaları ve testler kullanır. Migration uygulanmadan önce sütun yoktur:
// yazma sütunsuz tekrarlanır (kayıt TR sayılır), okuma TR döner; log'a not düşülür.

export const MARKET_REGION_MIGRATION = "20261224000001";

/** İstek gövdesindeki bölge; gönderilmezse TR (mobil ve eski istemciler) */
export const MarketRegionBodySchema = MarketRegionSchema.optional();

type DbError = { code?: string | null; message?: string | null } | null | undefined;

/** PostgREST / Postgres "sütun yok" hatası */
export const isMissingColumn = (error: DbError) => error?.code === "42703" || error?.code === "PGRST204";

/** Eksik sütun market_region mı (criteria gibi başka bir sütun değil) */
export const isMissingRegionColumn = (error: DbError) => isMissingColumn(error) && /market_region/.test(error?.message ?? "");

export const missingRegionNote = (label: string) =>
  `[${label}] market_region sütunu yok; TR varsayıldı (migration ${MARKET_REGION_MIGRATION} uygulanmalı)`;

/**
 * market_region ile yazar; sütun yoksa (migration uygulanmamış) sütunsuz tekrarlar ve loglar.
 * run(true): bölgeyle, run(false): bölgesiz.
 */
export async function withRegionFallback<R extends { error: { code?: string | null; message?: string | null } | null }>(
  label: string,
  run: (withRegion: boolean) => PromiseLike<R>,
  warn: (message: string) => void = console.warn,
): Promise<R & { regionSaved: boolean }> {
  const first = await run(true);
  if (!isMissingRegionColumn(first.error)) return { ...first, regionSaved: !first.error };
  warn(missingRegionNote(label));
  return { ...(await run(false)), regionSaved: false };
}

/** Raporun bölge kaydı; olmayan eski rapor TR / TRY */
export function regionOf(region: ReportRegion | undefined): ReportRegion {
  return region ?? { code: LEGACY_MARKET_REGION, currency: regionProfile(LEGACY_MARKET_REGION).currency };
}

export type { MarketRegion };
