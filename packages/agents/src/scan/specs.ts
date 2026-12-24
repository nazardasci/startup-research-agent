import { regionProfile, type AgentName, type Criterion, type IdeaDefinition, type MarketRegion } from "@sra/shared";
import { NOT_SPECIFIED } from "../define.ts";
import { rubricGuide } from "../rubric.ts";

// Hızlı tarama (scan) ajanlarının tanımları: hangi aramaları yapacakları,
// modelden ne isteyecekleri ve hangi kriteri puanlayacakları.
// Puan yönü hepsinde aynı: 5 = girişim için en olumlu durum.

export type AgentSpec = {
  agent: AgentName;
  /** Kaynak id öneki: aynı işteki kaynak anahtarları çakışmasın (m1, c1, p1, g1). */
  idPrefix: string;
  criterion: Criterion;
  includeDomains?: string[];
  /**
   * Kodun hostname kontrolü (alan adının kendisi ya da alt alanı). Yoksa includeDomains.
   * US hibe ajanında ["gov"]: Tavily'ye verilen listeden geniş (eyalet .gov siteleri de geçer).
   */
  allowedHosts?: string[];
  /** Fikir tanımından arama sorguları (hızlı taramada 2 tane). */
  queries: (definition: IdeaDefinition) => string[];
  /** Modelin görevi (İngilizce prompt). */
  task: string;
  scoreGuide: string;
  /** Tablo sütunları: ad -> modelin göreceği açıklama. source_id her satıra eklenir. */
  rowFields?: Record<string, string>;
  /** Derin araştırma (deep): 4 sorgu, daha ayrıntılı görev ve tablo */
  deep: {
    queries: (definition: IdeaDefinition) => string[];
    task: string;
    rowFields?: Record<string, string>;
  };
};

export type AgentModeName = "scan" | "deep";

export const SCAN_SEARCHES_PER_AGENT = 2;
export const SCAN_MAX_RESULTS = 5;
export const DEEP_SEARCHES_PER_AGENT = 4;
export const DEEP_MAX_RESULTS = 5;
const MAX_QUERY_LENGTH = 200;

const notSpecified = new Set(Object.values(NOT_SPECIFIED).map((v) => v.toLocaleLowerCase("tr")));

/** Tanımdaki değer gerçekten girilmiş mi ("Belirtilmedi" değilse)? */
function known(value: string | undefined): string {
  const v = value?.trim() ?? "";
  return notSpecified.has(v.toLocaleLowerCase("tr")) ? "" : v;
}

function query(...parts: (string | undefined)[]): string {
  return parts
    .map((p) => known(p))
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .slice(0, MAX_QUERY_LENGTH)
    .trim();
}

const en = (d: IdeaDefinition, from: number, count: number) => d.keywords_en.slice(from, from + count).join(" ");
const tr = (d: IdeaDefinition, from: number, count: number) => d.keywords_tr.slice(from, from + count).join(" ");

// Patent ilişkisi (docs/scoring.md): "same" sadece fikrin SUNDUĞU çözümün kendisi. Kod gerekçesiz
// "same"i "similar" sayar (rubric.ts patentRelationOf).
const PATENT_RELATION_FIELD =
  '"same" ONLY if the patent covers the solution the idea itself offers (the service\'s method or business model, or the product\'s main function); ' +
  '"similar" if it covers a related solution, or a ready-made device or hardware the idea only uses; "loose" if it is only general technology in the same field';

const PATENT_RELATION_GUIDE =
  "Patent relation labels: decide from what the idea OFFERS, not from the tools it uses. If unsure, choose the lower relation (similar instead of same, loose instead of similar). " +
  "Examples: (1) idea = a drone crop-spraying SERVICE, patent = \"Drone for agriculture\" (the drone hardware) -> similar, because the service only uses a drone; " +
  "(2) idea = a drone crop-spraying SERVICE, patent = a method of booking and dispatching drones to spray farmers' fields on demand -> same; " +
  "(3) idea = an online tutoring marketplace, patent = a video compression method for streaming -> loose. Write relation_reason for every row.";

export const AGENT_SPECS: Record<AgentName, AgentSpec> = {
  market: {
    agent: "market",
    idPrefix: "m",
    criterion: "market",
    queries: (d) => [
      query(en(d, 0, 2), "market size growth rate", d.geography),
      query(tr(d, 0, 2), "pazar büyüklüğü hedef kitle", d.geography),
    ],
    task:
      "Extract findings about the market: market size, growth rate, and the target audience (who they are, how many). " +
      "Prefer concrete figures with their year and region.",
    scoreGuide: rubricGuide("market"),
    deep: {
      queries: (d) => [
        query("Türkiye", tr(d, 0, 2), "pazar büyüklüğü istatistik"),
        query(en(d, 0, 2), "market size growth rate CAGR", d.geography),
        query("Türkiye", tr(d, 0, 1), d.target_customer, "sayısı TÜİK"),
        query(en(d, 0, 2), "target audience demographics demand"),
      ],
      task:
        "Extract detailed findings about the market: market size (value and year), growth rate, the target audience " +
        "(who they are, how many) and demand signals. Prefer data about Türkiye first, then the wider region and the global market. " +
        "Give each figure with its year and region exactly as in the source.",
    },
  },
  competitors: {
    agent: "competitors",
    idPrefix: "c",
    criterion: "competition",
    queries: (d) => [
      query(en(d, 0, 2), "competitors alternatives pricing"),
      query(tr(d, 0, 2), "rakip firmalar fiyat", d.geography),
    ],
    task:
      "Identify existing competitors or close alternatives. For each, give the product, price and pricing model " +
      "(as written in the source) and how it differs from the idea. Also add findings about the competitive landscape.",
    scoreGuide: rubricGuide("competition"),
    rowFields: {
      name: "competitor name",
      url: "competitor website, only if it appears in the sources",
      product: "what they offer",
      price: "price exactly as written in the source, or null",
      pricing_model: "subscription, commission, one-time, freemium... or null",
      difference: "how the idea differs from this competitor",
      direct: '"true" if it offers the same solution to the same target customer as the idea, else "false"',
    },
    deep: {
      queries: (d) => [
        query(en(d, 0, 2), "competitors alternatives pricing"),
        query(tr(d, 0, 2), "rakip firmalar fiyat", d.geography),
        query(tr(d, 0, 2), "uygulama platform alternatifleri"),
        query(en(d, 0, 2), "app pricing plans subscription"),
      ],
      task:
        "Identify 6 to 8 existing competitors or close alternatives (fewer only if the sources do not show more). For each, give " +
        "the product, the price and the pricing model exactly as written in the source (null if the source does not state it) " +
        "and how the idea differs from it. Also add findings about the competitive landscape.",
      rowFields: {
      name: "competitor name",
      url: "competitor website, only if it appears in the sources",
      product: "what they offer",
      price: "price exactly as written in the source, or null",
      pricing_model: "subscription, commission, one-time, freemium... or null",
      difference: "how the idea differs from this competitor",
      direct: '"true" if it offers the same solution to the same target customer as the idea, else "false"',
    },
    },
  },
  patents: {
    agent: "patents",
    idPrefix: "p",
    criterion: "patent_risk",
    includeDomains: ["patents.google.com"],
    queries: (d) => [query(en(d, 0, 3)), query(en(d, 2, 2) || en(d, 0, 1), "system method")],
    task:
      "List patents that look related to the idea's solution and explain the overlap. Add findings about how crowded the patent space is. " +
      "Do not give legal advice; describe only what the sources show. " +
      PATENT_RELATION_GUIDE,
    scoreGuide: rubricGuide("patent_risk"),
    rowFields: {
      title: "patent title",
      patent_number: "publication number as written in the source (e.g. US1234567B2), or null",
      url: "patent page url",
      owner: "assignee or inventor, or null",
      relevance: "how it relates to the idea",
      relation: PATENT_RELATION_FIELD,
        relation_reason: "one sentence: why this relation (what the patent covers vs. what the idea offers)",
    },
    deep: {
      queries: (d) => [
        query(en(d, 0, 3)),
        query(en(d, 2, 2) || en(d, 0, 1), "system method"),
        query(en(d, 0, 2), d.technology, "platform"),
        query(en(d, 1, 2) || en(d, 0, 2), "apparatus marketplace"),
      ],
      task:
        "List patents that look related to the idea's solution and explain the overlap. Add findings about how crowded the " +
        "patent space is, which owners hold related patents and what the idea should avoid. " +
        "Do not give legal advice; describe only what the sources show. " +
        PATENT_RELATION_GUIDE,
      rowFields: {
        title: "patent title",
        patent_number: "publication number as written in the source (e.g. US1234567B2), or null",
        url: "patent page url",
        owner: "assignee or inventor, or null",
        relevance: "how it relates to the idea",
        relation: PATENT_RELATION_FIELD,
        relation_reason: "one sentence: why this relation (what the patent covers vs. what the idea offers)",
      },
    },
  },
  grants: {
    agent: "grants",
    idPrefix: "g",
    criterion: "funding",
    includeDomains: ["tubitak.gov.tr", "kosgeb.gov.tr"],
    queries: (d) => [
      query(d.sector, "girişimci destek programı"),
      query(tr(d, 0, 1), "Ar-Ge hibe destek programı başvuru"),
    ],
    task:
      "List public support programs (grants, funds) from TÜBİTAK and KOSGEB that could fit this startup. " +
      "Give the program name, its page and the application deadline exactly as written in the source (null if not stated). " +
      "Add findings about eligibility and support amounts.",
    scoreGuide: rubricGuide("funding"),
    rowFields: {
      program: "program name",
      url: "program page url",
      deadline: "application deadline exactly as written in the source, or null",
      fit: '"direct" (made for this kind of startup), "general" (open to most startups) or "loose" (only loosely fits)',
      rolling: '"true" only if the official source says applications are accepted all year round, else "false"',
    },
    deep: {
      queries: (d) => [
        query(d.sector, "girişimci destek programı"),
        query(tr(d, 0, 1), "Ar-Ge hibe destek programı başvuru"),
        query("BiGG bireysel genç girişim destek tutarı"),
        query("KOSGEB girişimcilik destek programı destek üst limiti"),
      ],
      task:
        "List public support programs (grants, funds) from TÜBİTAK and KOSGEB that could fit this startup. " +
        "Give the program name, its page, the support amount and the application deadline exactly as written in the source " +
        "(null if not stated). Add findings about eligibility, support amounts and application steps.",
      rowFields: {
        program: "program name",
        url: "program page url",
        amount: "support amount or upper limit exactly as written in the source, or null",
        deadline: "application deadline exactly as written in the source, or null",
        fit: '"direct" (made for this kind of startup), "general" (open to most startups) or "loose" (only loosely fits)',
        rolling: '"true" only if the official source says applications are accepted all year round, else "false"',
      },
    },
  },
};

// ---------- ABD (region US) ----------
// Aynı kurallar ve tablo sütunları; sadece sorgular, görev metni, alan adları ve bölge adı değişir
// (docs/regions.md). TR tanımları (AGENT_SPECS) değişmez.

const US = regionProfile("US");
const usMarketSources = US.market_sources.join(", ");

export const US_AGENT_SPECS: Record<AgentName, AgentSpec> = {
  market: {
    ...AGENT_SPECS.market,
    queries: (d) => [
      query(en(d, 0, 2), "market size growth rate United States"),
      query(en(d, 0, 2), d.target_customer, "U.S. Census Bureau BLS statistics"),
    ],
    task:
      "Extract findings about the U.S. market: market size, growth rate, and the target audience (who they are, how many). " +
      `Prefer official U.S. statistics (${usMarketSources}) and research reports, then wider data. ` +
      "Amounts for this market are in USD: copy them as written. Prefer concrete figures with their year and region.",
    scoreGuide: rubricGuide("market", "US"),
    deep: {
      queries: (d) => [
        query("United States", en(d, 0, 2), "market size statistics Census Bureau"),
        query(en(d, 0, 2), "market size growth rate CAGR United States"),
        query(en(d, 0, 1), d.target_customer, "number of United States BLS BEA"),
        query(en(d, 0, 1), "small business statistics SBA Office of Advocacy"),
      ],
      task:
        "Extract detailed findings about the U.S. market: market size (value and year), growth rate, the target audience " +
        `(who they are, how many) and demand signals. Prefer official U.S. statistics (${usMarketSources}) and research reports first, ` +
        "then the global market. Amounts are in USD. Give each figure with its year and region exactly as in the source.",
    },
  },
  competitors: {
    ...AGENT_SPECS.competitors,
    queries: (d) => [
      query(en(d, 0, 2), "competitors alternatives pricing"),
      query(en(d, 0, 2), "startups companies United States"),
    ],
    task:
      AGENT_SPECS.competitors.task +
      " Focus on competitors selling in the United States. For software products, review sites such as g2.com and capterra.com may be used.",
    deep: {
      ...AGENT_SPECS.competitors.deep,
      queries: (d) => [
        query(en(d, 0, 2), "competitors alternatives pricing"),
        query(en(d, 0, 2), "alternatives reviews g2 capterra"),
        query(en(d, 0, 2), "software pricing plans subscription"),
        query(en(d, 0, 2), "startups companies United States"),
      ],
      task:
        AGENT_SPECS.competitors.deep.task +
        " Focus on competitors selling in the United States. For software products, review sites such as g2.com and capterra.com may be used.",
    },
  },
  patents: {
    ...AGENT_SPECS.patents,
    queries: (d) => [query("US patent", en(d, 0, 3)), query("US", en(d, 2, 2) || en(d, 0, 1), "system method")],
    task: AGENT_SPECS.patents.task + " Prefer U.S. patents (publication numbers starting with US); list other relevant patents after them.",
    scoreGuide: rubricGuide("patent_risk", "US"),
    deep: {
      ...AGENT_SPECS.patents.deep,
      queries: (d) => [
        query("US patent", en(d, 0, 3)),
        query("US", en(d, 2, 2) || en(d, 0, 1), "system method"),
        query("US patent", en(d, 0, 2), d.technology, "platform"),
        query("US", en(d, 1, 2) || en(d, 0, 2), "apparatus marketplace"),
      ],
      task:
        AGENT_SPECS.patents.deep.task + " Prefer U.S. patents (publication numbers starting with US); list other relevant patents after them.",
    },
  },
  grants: {
    ...AGENT_SPECS.grants,
    includeDomains: [...US.grant_sources.domains],
    allowedHosts: [...US.grant_sources.host_suffixes],
    queries: (d) => [
      query(d.sector, "small business grant program"),
      query(en(d, 0, 1), "SBIR STTR small business innovation research funding"),
    ],
    task:
      "List public U.S. support programs (SBIR/STTR, SBA, NSF, NIH and state programs on .gov sites) that could fit this startup. " +
      "Give the program name, its page and the application deadline exactly as written in the source (null if not stated). " +
      "Add findings about eligibility and support amounts.",
    scoreGuide: rubricGuide("funding", "US"),
    deep: {
      ...AGENT_SPECS.grants.deep,
      queries: (d) => [
        query(d.sector, "small business grant program"),
        query(en(d, 0, 1), "SBIR STTR small business innovation research funding"),
        query("SBIR STTR eligibility award amount phase I"),
        query(d.sector, "state economic development small business grant"),
      ],
      task:
        "List public U.S. support programs (SBIR/STTR, SBA, NSF, NIH and state programs on .gov sites) that could fit this startup. " +
        "Give the program name, its page, the support amount and the application deadline exactly as written in the source " +
        "(null if not stated). Add findings about eligibility, support amounts and application steps.",
    },
  },
};

/** Bölgenin ajan tanımı (TR: AGENT_SPECS, US: US_AGENT_SPECS) */
export function agentSpec(agent: AgentName, region: MarketRegion = "TR"): AgentSpec {
  return region === "US" ? US_AGENT_SPECS[agent] : AGENT_SPECS[agent];
}

/** Ajanın arama sorguları: boş ve tekrar edenler atılır. */
export function agentQueries(
  agent: AgentName,
  definition: IdeaDefinition,
  mode: AgentModeName = "scan",
  region: MarketRegion = "TR",
): string[] {
  const spec = agentSpec(agent, region);
  const queries = (mode === "deep" ? spec.deep.queries : spec.queries)(definition).filter(Boolean);
  const unique = [...new Set(queries)];
  // Hiç sorgu çıkmazsa başlıkla ara
  const base = (unique.length ? unique : [definition.title]).slice(
    0,
    mode === "deep" ? DEEP_SEARCHES_PER_AGENT : SCAN_SEARCHES_PER_AGENT,
  );
  // Rakip ajanı: fikrin özel tanımına ek olarak genel KATEGORİ sorgusu (en fazla +1 arama)
  const category = agent === "competitors" ? competitorCategoryQuery(definition, region) : "";
  return category && !base.includes(category) ? [...base, category] : base;
}

/** Rakip kategori sorgusunun en fazla ek arama sayısı (Tavily kredisi) */
export const COMPETITOR_CATEGORY_EXTRA_SEARCHES = 1;

const SOFTWARE_WORDS = /(?<!\p{L})(?:app|apps|software|saas|platform|application|tool|uygulama\p{L}*|yazılım\p{L}*|platform\p{L}*)(?!\p{L})/iu;
const KIND_SUFFIX = /(?<!\p{L})(?:companies|company|firms?|software|apps?|platforms?|firmaları|firması|şirketleri)$/iu;
const COUNTRY_ONLY = /^(?:us|u\.s\.a?\.?|usa|united states(?: of america)?|america|abd|amerika(?: birleşik devletleri)?|türkiye|turkey|global|worldwide|dünya geneli)$/iu;

/** Kategori ifadesi (basit kural): ilk anahtar kelime; yoksa sektör */
export function competitorCategory(definition: IdeaDefinition, lang: "en" | "tr"): string {
  const keyword = known((lang === "en" ? definition.keywords_en : definition.keywords_tr)[0]);
  return (keyword || known(definition.sector)).replace(/\s+/g, " ").trim();
}

/** Bölgede kategoriye ait yer: "Texas" (eyalet / şehir); sadece ülke yazılmışsa boş */
function placeOf(definition: IdeaDefinition): string {
  const first = known(definition.geography).split(/[,;/]/)[0]?.trim() ?? "";
  return first && !COUNTRY_ONLY.test(first) ? first : "";
}

/**
 * Genel kategori sorgusu, bölgeye göre:
 *   US: "<kategori> companies|software in the US" ya da "... in <eyalet/şehir>"
 *   TR: "<kategori> firmaları Türkiye"
 * Kategori ifadesi zaten "software / companies / firmaları" ile bitiyorsa tekrar eklenmez.
 */
export function competitorCategoryQuery(definition: IdeaDefinition, region: MarketRegion = "TR"): string {
  const lang = region === "US" ? "en" : "tr";
  const category = competitorCategory(definition, lang);
  if (!category) return "";
  const hasKind = KIND_SUFFIX.test(category);
  if (region === "US") {
    const software = SOFTWARE_WORDS.test(`${definition.solution} ${definition.keywords_en.join(" ")}`);
    const place = placeOf(definition);
    return query(category, hasKind ? "" : software ? "software" : "companies", place ? `in ${place}` : "in the US");
  }
  return query(category, hasKind ? "" : "firmaları", "Türkiye");
}

/** Moda göre görev ve tablo sütunları */
export function agentTask(
  agent: AgentName,
  mode: AgentModeName,
  region: MarketRegion = "TR",
): { task: string; rowFields?: Record<string, string> } {
  const spec = agentSpec(agent, region);
  return mode === "deep" ? { task: spec.deep.task, rowFields: spec.deep.rowFields } : { task: spec.task, rowFields: spec.rowFields };
}
