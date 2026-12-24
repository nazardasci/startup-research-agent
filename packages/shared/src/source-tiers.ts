import { isSafeSourceUrl } from "./schemas.ts";

// Kaynak sınıfları (docs/scoring.md): sınıfı kod belirler, model değil. Sınıf
// adresten hesaplanır (veritabanında alan yok). Liste SADECE bu dosyadadır.
//   A: resmî   B: araştırma / sektör raporu   C: haber   D: diğer
// Eşleşme: hostname alan adının kendisi ya da alt alanı (www. dahil). "*.gov.tr"
// gibi kalıplar o soneki taşıyan her hostname'dir. path verilmişse yol da o
// önekle başlamalı (ör. Eurostat: ec.europa.eu/eurostat). Daha özel kural önce
// gelir: tez.yok.gov.tr B'dir (tez arşivi), diğer *.gov.tr A.

export const SOURCE_TIERS = ["A", "B", "C", "D"] as const;
export type SourceTier = (typeof SOURCE_TIERS)[number];

type TierRule = { tier: Exclude<SourceTier, "D">; domain: string; path?: string };

export const SOURCE_TIER_RULES: readonly TierRule[] = [
  // B önce: *.gov.tr altındaki tez arşivi
  { tier: "B", domain: "tez.yok.gov.tr" },
  // A: resmî
  { tier: "A", domain: "gov.tr" }, // *.gov.tr (tuik, tcmb, tubitak, kosgeb...)
  { tier: "A", domain: "europa.eu", path: "/eurostat" },
  { tier: "A", domain: "worldbank.org" },
  { tier: "A", domain: "oecd.org" },
  { tier: "A", domain: "patents.google.com" },
  // B: araştırma / sektör raporu
  { tier: "B", domain: "dergipark.org.tr" },
  { tier: "B", domain: "edu.tr" }, // *.edu.tr
  { tier: "B", domain: "edu" }, // *.edu
  { tier: "B", domain: "imarcgroup.com" },
  { tier: "B", domain: "statista.com" },
  { tier: "B", domain: "mordorintelligence.com" },
  { tier: "B", domain: "grandviewresearch.com" },
  { tier: "B", domain: "marketsandmarkets.com" },
  { tier: "B", domain: "fortunebusinessinsights.com" },
  // C: haber
  { tier: "C", domain: "aa.com.tr" },
  { tier: "C", domain: "dunya.com" },
  { tier: "C", domain: "bloomberght.com" },
  { tier: "C", domain: "hurriyet.com.tr" },
  { tier: "C", domain: "milliyet.com.tr" },
  { tier: "C", domain: "sozcu.com.tr" },
  { tier: "C", domain: "ntv.com.tr" },
  { tier: "C", domain: "reuters.com" },
  { tier: "C", domain: "bloomberg.com" },
];

const matchesDomain = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/** Kaynağın sınıfı (A/B/C/D). Geçersiz ya da güvensiz adres D. */
export function sourceTier(url: string): SourceTier {
  if (!isSafeSourceUrl(url)) return "D";
  const parsed = new URL(url);
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  const path = parsed.pathname.toLowerCase();
  for (const rule of SOURCE_TIER_RULES) {
    if (!matchesDomain(host, rule.domain)) continue;
    if (rule.path && path !== rule.path && !path.startsWith(`${rule.path}/`)) continue;
    return rule.tier;
  }
  return "D";
}

/** A veya B (resmî ya da araştırma) */
export const isStrongTier = (tier: SourceTier) => tier === "A" || tier === "B";
