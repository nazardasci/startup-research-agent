import type { TierRule } from "./source-tiers.ts";

// Hedef pazar bölgesi profilleri (docs/regions.md). Bölgeye göre değişen HER liste burada:
// kaynak sınıfları, pazar kaynakları, patent tercihi, hibe alan adları, iletişim kurum türleri.
// Puanlama kuralları (rubric v2) bölgeden bağımsızdır; sadece bu listeler değişir.
// Eski kayıtlar (ideas.market_region yok ya da migration uygulanmamış) TR sayılır.

export const MARKET_REGIONS = ["TR", "US"] as const;
export type MarketRegion = (typeof MARKET_REGIONS)[number];

/** Eski kayıtlar ve sütun yokken (migration uygulanmamış) kullanılan bölge */
export const LEGACY_MARKET_REGION: MarketRegion = "TR";

export const isMarketRegion = (value: unknown): value is MarketRegion =>
  typeof value === "string" && (MARKET_REGIONS as readonly string[]).includes(value);

/** Bilinmeyen / boş değer TR (eski kayıtlar) */
export const marketRegionOf = (value: unknown): MarketRegion => (isMarketRegion(value) ? value : LEGACY_MARKET_REGION);

export type ContactType = {
  /** InstitutionTypeSchema değeri */
  type: string;
  /** Model prompt'u için İngilizce açıklama */
  label_en: string;
};

export type RegionProfile = {
  code: MarketRegion;
  /** ISO 4217 */
  currency: "TRY" | "USD";
  /** Bölgenin varsayılan rapor dili (öneri; kullanıcının rapor dili önceliklidir) */
  locale_default: "tr" | "en";
  /** Prompt'larda bölgenin adı (İngilizce) */
  name_en: string;
  /** Kaynak sınıfı kuralları (sırası önemli: daha özel kural önce). Listede olmayan D. */
  source_tiers: readonly TierRule[];
  /** Pazar ajanının öncelikle arayacağı kaynaklar (sorgu ve görev metnine girer) */
  market_sources: readonly string[];
  /** Patent ajanı: öncelikli ülke (null: tercih yok) ve yayın numarası öneki */
  patent_prefs: { country: string | null; number_prefix: string | null };
  /**
   * Hibe ajanı: domains = Tavily includeDomains; host_suffixes = kodun hostname kontrolü
   * (alan adının kendisi ya da alt alanı). US'de ".gov" ile biten her adres (eyalet siteleri dahil).
   */
  grant_sources: { domains: readonly string[]; host_suffixes: readonly string[] };
  /** İletişim bölümünde (plan ajanı) önerilen kurum türleri */
  contact_types: readonly ContactType[];
};

const TR_PROFILE: RegionProfile = {
  code: "TR",
  currency: "TRY",
  locale_default: "tr",
  name_en: "Türkiye",
  source_tiers: [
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
  ],
  market_sources: ["TÜİK"],
  patent_prefs: { country: null, number_prefix: null },
  grant_sources: { domains: ["tubitak.gov.tr", "kosgeb.gov.tr"], host_suffixes: ["tubitak.gov.tr", "kosgeb.gov.tr"] },
  contact_types: [
    { type: "technopark", label_en: "technology parks (technopark)" },
    { type: "tto", label_en: "technology transfer offices (tto)" },
    { type: "incubator", label_en: "incubators (incubator)" },
    { type: "kosgeb", label_en: "the KOSGEB provincial office (kosgeb)" },
    { type: "angel_network", label_en: "angel investor networks (angel_network)" },
    { type: "association", label_en: "sector associations (association)" },
    { type: "public_body", label_en: "municipalities or public bodies (public_body)" },
  ],
};

const US_PROFILE: RegionProfile = {
  code: "US",
  currency: "USD",
  locale_default: "en",
  name_en: "the United States",
  source_tiers: [
    // A: resmî
    { tier: "A", domain: "gov" }, // *.gov (census, bls, bea, sba, sbir, grants, nsf, nih, uspto...)
    { tier: "A", domain: "patents.google.com" },
    // B: araştırma / sektör raporu
    { tier: "B", domain: "edu" }, // *.edu
    { tier: "B", domain: "imarcgroup.com" },
    { tier: "B", domain: "statista.com" },
    { tier: "B", domain: "mordorintelligence.com" },
    { tier: "B", domain: "grandviewresearch.com" },
    { tier: "B", domain: "marketsandmarkets.com" },
    { tier: "B", domain: "fortunebusinessinsights.com" },
    { tier: "B", domain: "pewresearch.org" },
    // C: haber
    { tier: "C", domain: "reuters.com" },
    { tier: "C", domain: "wsj.com" },
    { tier: "C", domain: "bloomberg.com" },
    { tier: "C", domain: "techcrunch.com" },
    { tier: "C", domain: "cnbc.com" },
    { tier: "C", domain: "apnews.com" },
    { tier: "C", domain: "forbes.com" },
  ],
  market_sources: ["U.S. Census Bureau", "BLS", "BEA", "SBA Office of Advocacy"],
  patent_prefs: { country: "US", number_prefix: "US" },
  grant_sources: {
    domains: ["sbir.gov", "grants.gov", "sba.gov", "seedfund.nsf.gov", "nsf.gov", "nih.gov"],
    // Eyalet programları dahil: hostname ".gov" ile bitmeli
    host_suffixes: ["gov"],
  },
  contact_types: [
    { type: "sbdc", label_en: "Small Business Development Centers (sbdc)" },
    { type: "score", label_en: "SCORE mentoring chapters (score)" },
    { type: "tto", label_en: "university technology transfer offices (tto)" },
    { type: "incubator", label_en: "university or regional incubators and accelerators (incubator)" },
    { type: "angel_network", label_en: "angel investor networks (angel_network)" },
    { type: "association", label_en: "industry associations (association)" },
    { type: "economic_development", label_en: "state economic development agencies (economic_development)" },
  ],
};

export const REGION_PROFILES: Record<MarketRegion, RegionProfile> = { TR: TR_PROFILE, US: US_PROFILE };

export const regionProfile = (region: MarketRegion | null | undefined): RegionProfile =>
  REGION_PROFILES[marketRegionOf(region)];
