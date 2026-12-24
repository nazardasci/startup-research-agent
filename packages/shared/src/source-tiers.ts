import { REGION_PROFILES, type MarketRegion } from "./region.ts";
import { isSafeSourceUrl } from "./schemas.ts";

// Kaynak sınıfları (docs/scoring.md): sınıfı kod belirler, model değil. Sınıf
// adresten hesaplanır (veritabanında alan yok). Listeler bölge profilindedir
// (region.ts): TR ve US farklı listeler kullanır; varsayılan TR (eski kayıtlar).
//   A: resmî   B: araştırma / sektör raporu   C: haber   D: diğer
// Eşleşme: hostname alan adının kendisi ya da alt alanı (www. dahil). "*.gov.tr"
// gibi kalıplar o soneki taşıyan her hostname'dir. path verilmişse yol da o
// önekle başlamalı (ör. Eurostat: ec.europa.eu/eurostat). Daha özel kural önce
// gelir: tez.yok.gov.tr B'dir (tez arşivi), diğer *.gov.tr A.

export const SOURCE_TIERS = ["A", "B", "C", "D"] as const;
export type SourceTier = (typeof SOURCE_TIERS)[number];

export type TierRule = { tier: Exclude<SourceTier, "D">; domain: string; path?: string };

/** TR kuralları (geriye uyumluluk; listeler bölge profilinde: region.ts) */
export const SOURCE_TIER_RULES: readonly TierRule[] = REGION_PROFILES.TR.source_tiers;

const matchesDomain = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/** Kaynağın sınıfı (A/B/C/D), hedef pazar bölgesinin listesine göre. Geçersiz ya da güvensiz adres D. */
export function sourceTier(url: string, region: MarketRegion = "TR"): SourceTier {
  if (!isSafeSourceUrl(url)) return "D";
  const parsed = new URL(url);
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  const path = parsed.pathname.toLowerCase();
  for (const rule of (REGION_PROFILES[region] ?? REGION_PROFILES.TR).source_tiers) {
    if (!matchesDomain(host, rule.domain)) continue;
    if (rule.path && path !== rule.path && !path.startsWith(`${rule.path}/`)) continue;
    return rule.tier;
  }
  return "D";
}

/** A veya B (resmî ya da araştırma) */
export const isStrongTier = (tier: SourceTier) => tier === "A" || tier === "B";
