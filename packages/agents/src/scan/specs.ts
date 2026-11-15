import type { AgentName, Criterion, IdeaDefinition } from "@sra/shared";
import { NOT_SPECIFIED } from "../define.ts";

// Hızlı tarama (scan) ajanlarının tanımları: hangi aramaları yapacakları,
// modelden ne isteyecekleri ve hangi kriteri puanlayacakları.
// Puan yönü hepsinde aynı: 5 = girişim için en olumlu durum.

export type AgentSpec = {
  agent: AgentName;
  /** Kaynak id öneki: aynı işteki kaynak anahtarları çakışmasın (m1, c1, p1, g1). */
  idPrefix: string;
  criterion: Criterion;
  includeDomains?: string[];
  /** Fikir tanımından arama sorguları (hızlı taramada 2 tane). */
  queries: (definition: IdeaDefinition) => string[];
  /** Modelin görevi (İngilizce prompt). */
  task: string;
  scoreGuide: string;
  /** Tablo sütunları: ad -> modelin göreceği açıklama. source_id her satıra eklenir. */
  rowFields?: Record<string, string>;
};

export const SCAN_SEARCHES_PER_AGENT = 2;
export const SCAN_MAX_RESULTS = 5;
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
    scoreGuide: "5 = large and growing market with clear demand from the target customer; 1 = tiny or shrinking market, no evidence of demand.",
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
    scoreGuide: "5 = few or weak competitors and clear room to differentiate; 1 = crowded market with strong incumbents doing the same thing.",
    rowFields: {
      name: "competitor name",
      url: "competitor website, only if it appears in the sources",
      product: "what they offer",
      price: "price exactly as written in the source, or null",
      pricing_model: "subscription, commission, one-time, freemium... or null",
      difference: "how the idea differs from this competitor",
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
      "Do not give legal advice; describe only what the sources show.",
    scoreGuide: "5 = no closely related patents found (low risk); 1 = patents that cover the same solution.",
    rowFields: {
      title: "patent title",
      patent_number: "publication number as written in the source (e.g. US1234567B2), or null",
      url: "patent page url",
      owner: "assignee or inventor, or null",
      relevance: "how it relates to the idea",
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
    scoreGuide: "5 = several open programs that clearly fit; 1 = no relevant program found.",
    rowFields: {
      program: "program name",
      url: "program page url",
      deadline: "application deadline exactly as written in the source, or null",
    },
  },
};

/** Ajanın arama sorguları: boş ve tekrar edenler atılır. */
export function agentQueries(agent: AgentName, definition: IdeaDefinition): string[] {
  const queries = AGENT_SPECS[agent].queries(definition).filter(Boolean);
  const unique = [...new Set(queries)];
  // Hiç sorgu çıkmazsa başlıkla ara
  return (unique.length ? unique : [definition.title]).slice(0, SCAN_SEARCHES_PER_AGENT);
}
