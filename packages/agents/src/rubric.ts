import {
  isStrongTier,
  sourceTier,
  type AgentName,
  type AgentOutput,
  type Criterion,
  type CriterionScore,
  type IdeaDefinition,
  type MarketRegion,
  regionProfile,
  type ReportLanguage,
  type TableRow,
} from "@sra/shared";
import { NOT_SPECIFIED } from "./define.ts";
import { STALE_FUNDING_NOTE } from "./stale-grants.ts";

// Puanlama ölçütleri ve kod kuralları (docs/scoring.md, sürüm 2). Ölçüt metinleri
// SADECE burada: tarama ajanlarının scoreGuide'ı (scan/specs.ts), ana ajanın
// CRITERION_GUIDE'ı (preliminary.ts, full.ts) ve toplu ön elemenin çapaları
// (prescreen.ts) buradan okur.
//
// Kim puanlar:
//   - competition, patent_risk, funding: KOD (tablo etiketlerinden). Model
//     önerisi yok sayılır; gerekçeyi kod yazar, kaynaklar karara giren satırlar.
//   - market, differentiation, feasibility: model önerir, kod üst sınır uygular.
// Toplu ön elemede web araması yok: kod kuralları orada uygulanmaz, sadece metinler ortak.

/** Kodun hesapladığı kriterler (model önerisi yok sayılır) */
export const CODE_CRITERIA = ["competition", "patent_risk", "funding"] as const satisfies readonly Criterion[];
export type CodeCriterion = (typeof CODE_CRITERIA)[number];
export const isCodeCriterion = (c: Criterion): c is CodeCriterion => (CODE_CRITERIA as readonly Criterion[]).includes(c);
/** Modelin puanladığı kriterler */
export const MODEL_CRITERIA = ["market", "differentiation", "feasibility"] as const satisfies readonly Criterion[];

/** 5'ten 1'e ölçütler (İngilizce: modele gider) */
export const RUBRIC: Record<Criterion, { by: "model" | "code" | "model_capped"; levels: readonly [string, string, string, string, string] }> = {
  market: {
    by: "model_capped",
    levels: [
      "official sources or research reports give the target market's size, annual growth above 10% and evidence of demand from the target customer",
      "official sources or research reports show a growing market (5-10% a year), or the demand evidence is indirect",
      "the numbers come only from news or non-official sources (company sites, blogs, press releases), or the market is flat",
      "only global or indirect data, nothing for Türkiye / the target region",
      "a shrinking market or no evidence of demand",
    ],
  },
  competition: {
    by: "code",
    levels: [
      "(not used)",
      "0 direct competitors (to be verified) or 1-2 direct competitors",
      "3-5 direct competitors",
      "6-10 direct competitors",
      "more than 10 direct competitors",
    ],
  },
  differentiation: {
    by: "model_capped",
    levels: [
      "a feature that matters to the customer and that none of the competitors has",
      "a feature the competitors also have, but clearly better (price, speed, quality)",
      "a different segment, region or pricing model",
      "only small differences (a claim of 'better service')",
      "the same as the existing offers",
    ],
  },
  patent_risk: {
    by: "code",
    levels: [
      "no related patent",
      "only loosely related patents",
      "at least one patent with a similar solution",
      "one patent that covers the same solution",
      "two or more patents that cover the same solution",
    ],
  },
  funding: {
    by: "code",
    levels: [
      "two or more fitting programs with a verified deadline or rolling applications",
      "one fitting program with a verified deadline or rolling applications",
      "fitting programs exist but their deadlines are not verified",
      "only loosely fitting programs",
      "no program found",
    ],
  },
  feasibility: {
    by: "model_capped",
    levels: [
      "the revenue model is backed by a source, the stage and team are adequate, no serious regulatory or capital barrier",
      "the unknowns are small",
      "plausible but with important unknowns (team, costs)",
      "a serious barrier (licence, high capital need)",
      "not legally or technically realistic",
    ],
  },
};

/** "5 = ...; 4 = ...; ...; 1 = ..." (prompt metni) */
/** Ölçüt metni; "Türkiye" hedef pazar bölgesinin adıyla değişir (US: "the United States / the target region") */
export function rubricGuide(criterion: Criterion, region: MarketRegion = "TR"): string {
  const name = regionProfile(region).name_en;
  return RUBRIC[criterion].levels
    .map((text, i) => `${5 - i} = ${text.replace("Türkiye", name)}`)
    .filter((line) => !line.endsWith("(not used)"))
    .join("; ");
}

// ---------- Tablo etiketleri ----------

export const PATENT_RELATIONS = ["same", "similar", "loose"] as const;
export type PatentRelation = (typeof PATENT_RELATIONS)[number];
export const GRANT_FITS = ["direct", "general", "loose"] as const;
export type GrantFit = (typeof GRANT_FITS)[number];

/** Model "true"/"false" metni ya da boolean verir; başka değer null */
export function parseFlag(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  if (["true", "yes", "evet", "1"].includes(v)) return true;
  if (["false", "no", "hayır", "hayir", "0"].includes(v)) return false;
  return null;
}

export function parseEnum<T extends string>(value: unknown, options: readonly T[]): T | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  return (options as readonly string[]).includes(v) ? (v as T) : null;
}

/** Resmî kaynakta "başvurular yıl boyu açık" ifadesi (rolling: true sadece bu metin kaynakta geçerse) */
const ROLLING_PATTERNS = [
  /yıl boyu(?:nca)?/u,
  /sürekli (?:açık|başvuru)/u,
  /başvuru(?:lar)?(?:ı)? (?:her zaman|sürekli|yıl boyunca)/u,
  /süresiz (?:başvuru|açık)/u,
  /rolling basis/,
  /year[- ]round/,
  /throughout the year/,
  /all year round/,
  /open (?:continuously|at any time|all year)/,
  /todo el año/,
  /convocatoria permanente/,
  /круглый год/u,
  /в течение всего года/u,
  /на постоянной основе/u,
];
export function rollingInText(text: string): boolean {
  const lower = [text.toLocaleLowerCase("tr"), text.toLowerCase()];
  return lower.some((t) => ROLLING_PATTERNS.some((p) => p.test(t)));
}

// ---------- Kod hesaplı kriterler ----------

export type CodeScore = {
  criterion: CodeCriterion;
  value: number;
  rationale: string;
  source_ids: string[];
  /** Tabloda bu kuralın etiketi var mı (eski çıktılarda yok: rescore-compare "etiket yok") */
  labeled: boolean;
  /** Rekabet: rakip bulunamadı (doğrulanmalı) */
  unverified?: boolean;
  /** Ayrıntı (karşılaştırma betiği ve test için) */
  detail: Record<string, number>;
};

type ScoredOutput = Pick<AgentOutput, "findings" | "sources"> & { table?: TableRow[] };

const rowSource = (row: TableRow) => (typeof row.source_id === "string" && row.source_id ? row.source_id : null);

/** Karara giren satırların kaynakları; yoksa bulguların, o da yoksa çıktının ilk kaynakları */
function sourcesFor(rows: TableRow[], extra: string[], output: ScoredOutput): string[] {
  const known = new Set(output.sources.map((s) => s.id));
  const pick = (ids: (string | null)[]) => [...new Set(ids.filter((id): id is string => !!id && known.has(id)))];
  const decisive = pick([...rows.map(rowSource), ...extra]);
  if (decisive.length) return decisive.slice(0, 5);
  const fromTable = pick((output.table ?? []).map(rowSource));
  if (fromTable.length) return fromTable.slice(0, 3);
  const fromFindings = pick(output.findings.flatMap((f) => f.source_ids));
  if (fromFindings.length) return fromFindings.slice(0, 3);
  return output.sources.slice(0, 3).map((s) => s.id);
}

const COUNT_WORDS =
  "şirket\\p{L}*|firma\\p{L}*|rakip\\p{L}*|girişim\\p{L}*|oyuncu\\p{L}*|sağlayıcı\\p{L}*|marka\\p{L}*|companies|company|firms?|competitors?|providers?|players?|vendors?|startups?|brands?|empresas?|compañías|proveedores|competidores|marcas|компани\\p{L}*|фирм\\p{L}*|конкурент\\p{L}*|поставщик\\p{L}*|игрок\\p{L}*";
const COUNT_PATTERN = new RegExp(
  "(?<![\\p{L}\\p{N}.,%])(\\d{1,3}(?:[.,]\\d{3})+|\\d+)\\s*\\+?\\s*" +
    // "200'den fazla", "20 farklı", "over 30 active": sayı ile sözcük arasında sadece bu ara sözcükler
    "(?:['’](?:den|dan|ten|tan)\\s+(?:fazla|aşkın)\\s+)?" +
    // "200+ hizmet firması", "20 yerel yazılım şirketi": en fazla iki ara sözcük, sadece bu listeden
    "(?:(?:farklı|yerli|yabancı|aktif|kayıtlı|büyük|yerel|küresel|global|hizmet|servis|yazılım|teknoloji|different|local|active|major|registered|service|software|technology|activas?|активных)\\s+){0,2}" +
    `(?:${COUNT_WORDS})(?!\\p{L})`,
  "giu",
);

/** Bulgu metnindeki en büyük sağlayıcı sayısı ("200+ şirket", "yaklaşık 20 firma"); yoksa 0 */
export function countInClaim(claim: string): number {
  let best = 0;
  for (const match of claim.matchAll(COUNT_PATTERN)) {
    const n = Number(match[1].replace(/[.,](?=\d{3}(?!\d))/g, ""));
    if (Number.isFinite(n) && n > best) best = n;
  }
  return best;
}

export type ProviderFinding = AgentOutput["findings"][number] & { agent?: AgentName };

/**
 * provider_count etiketli bulgulardaki en büyük sağlayıcı sayısı. Etiketi ajan koyar (bulgu hedef
 * pazarda aynı hizmeti verenleri sayıyor); sayı grounding'den geçmiştir (kaynak metninde var).
 * Etiketsiz bulgu sayılmaz.
 */
export function providerCount(findings: readonly ProviderFinding[]): { count: number; source_ids: string[]; agent: AgentName | null } {
  let best = { count: 0, source_ids: [] as string[], agent: null as AgentName | null };
  for (const finding of findings) {
    if (finding.provider_count !== true) continue;
    const n = countInClaim(finding.claim);
    if (n > best.count) best = { count: n, source_ids: finding.source_ids, agent: finding.agent ?? null };
  }
  return best;
}

export function competitionValue(n: number): number {
  if (n <= 2) return 4;
  if (n <= 5) return 3;
  if (n <= 10) return 2;
  return 1;
}

/** Diğer ajanların çıktısı (rekabette pazar ajanının provider_count bulguları) */
export type OtherOutput = Pick<AgentOutput, "agent" | "findings" | "sources">;

export function competitionScore(output: ScoredOutput, locale: ReportLanguage, others: readonly OtherOutput[] = []): CodeScore {
  const rows = output.table ?? [];
  const direct = rows.filter((r) => parseFlag(r.direct) === true);
  const labeled = rows.some((r) => parseFlag(r.direct) !== null);
  // Sağlayıcı sayısı hangi ajanın bulgusunda olursa olsun (rakip ya da pazar)
  const providers = providerCount([
    ...output.findings.map((f) => ({ ...f, agent: "competitors" as const })),
    ...others.flatMap((o) => o.findings.map((f) => ({ ...f, agent: o.agent }))),
  ]);
  const n = Math.max(direct.length, providers.count);
  const value = competitionValue(n);
  const fromProviders = providers.count > direct.length;
  const pool: ScoredOutput = { ...output, sources: [...output.sources, ...others.flatMap((o) => o.sources)] };
  return {
    criterion: "competition",
    value,
    rationale: TEXT[locale].competition({ n, value, direct: direct.length, providers: providers.count, agent: providers.agent, fromProviders }),
    source_ids: sourcesFor(direct, fromProviders ? providers.source_ids : [], fromProviders ? pool : output),
    labeled,
    unverified: n === 0,
    detail: { direct: direct.length, providers: providers.count, n, provider_from_market: providers.agent === "market" ? 1 : 0 },
  };
}

export function patentRiskValue(counts: Record<PatentRelation, number>): number {
  if (counts.same >= 2) return 1;
  if (counts.same === 1) return 2;
  if (counts.similar >= 1) return 3;
  if (counts.loose >= 1) return 4;
  return 5;
}

/** Satırın ilişki gerekçesi (relation_reason) var mı */
const hasReason = (r: TableRow) => typeof r.relation_reason === "string" && r.relation_reason.trim().length > 0;

/**
 * Satırın sayılan ilişkisi. Etiketsiz satır "similar" (ilgili patent tablosunda: ihtiyatlı).
 * Gerekçesiz "same" de "similar" sayılır: emin olunmayan durumda düşük ilişki (docs/scoring.md).
 */
export function patentRelationOf(r: TableRow): PatentRelation {
  const relation = parseEnum(r.relation, PATENT_RELATIONS) ?? "similar";
  return relation === "same" && !hasReason(r) ? "similar" : relation;
}

export function patentRiskScore(output: ScoredOutput, locale: ReportLanguage): CodeScore {
  const rows = output.table ?? [];
  const relationOf = patentRelationOf;
  const counts: Record<PatentRelation, number> = { same: 0, similar: 0, loose: 0 };
  for (const r of rows) counts[relationOf(r)]++;
  const sameWithoutReason = rows.filter((r) => parseEnum(r.relation, PATENT_RELATIONS) === "same" && !hasReason(r)).length;
  const value = patentRiskValue(counts);
  const decisive = value <= 2 ? "same" : value === 3 ? "similar" : value === 4 ? "loose" : null;
  return {
    criterion: "patent_risk",
    value,
    rationale: TEXT[locale].patent(counts, value),
    source_ids: sourcesFor(decisive ? rows.filter((r) => relationOf(r) === decisive) : [], [], output),
    labeled: rows.some((r) => parseEnum(r.relation, PATENT_RELATIONS) !== null),
    detail: { ...counts, same_without_reason: sameWithoutReason, with_reason: rows.filter(hasReason).length },
  };
}

export function fundingValue(counts: { reliable: number; fitting: number; loose: number }): number {
  if (counts.reliable >= 2) return 5;
  if (counts.reliable === 1) return 4;
  if (counts.fitting >= 1) return 3;
  if (counts.loose >= 1) return 2;
  return 1;
}

/** Etiketi olmayan program "general" sayılır (hibe ajanı sadece resmî alan adlarında arar) */
export function fundingScore(output: ScoredOutput, locale: ReportLanguage): CodeScore {
  const named = (output.table ?? []).filter((r) => typeof r.program === "string" && r.program.trim());
  // Eski duyurular (stale: true, kod işaretler) sayılmaz
  const rows = named.filter((r) => r.stale !== true);
  const staleCount = named.length - rows.length;
  const fitOf = (r: TableRow): GrantFit => parseEnum(r.fit, GRANT_FITS) ?? "general";
  const reliableRow = (r: TableRow) => fitOf(r) !== "loose" && (r.deadline_verified === true || r.rolling === true);
  const reliable = rows.filter(reliableRow);
  const fitting = rows.filter((r) => fitOf(r) !== "loose");
  const loose = rows.filter((r) => fitOf(r) === "loose");
  const counts = { reliable: reliable.length, fitting: fitting.length, loose: loose.length };
  const value = fundingValue(counts);
  const decisive = value >= 4 ? reliable : value === 3 ? fitting : value === 2 ? loose : [];
  return {
    criterion: "funding",
    value,
    rationale: TEXT[locale].funding(counts, value) + (staleCount ? STALE_FUNDING_NOTE[locale](staleCount) : ""),
    source_ids: sourcesFor(decisive, [], output),
    labeled: named.some((r) => parseEnum(r.fit, GRANT_FITS) !== null),
    detail: { ...counts, stale: staleCount },
  };
}

/** Kod hesaplı kriterin puanı (ajan çıktısından; rekabette diğer ajanların sağlayıcı sayısı da) */
export function codeScore(
  criterion: CodeCriterion,
  output: ScoredOutput,
  locale: ReportLanguage,
  others: readonly OtherOutput[] = [],
): CodeScore {
  if (criterion === "competition") return competitionScore(output, locale, others);
  if (criterion === "patent_risk") return patentRiskScore(output, locale);
  return fundingScore(output, locale);
}

// ---------- Üst sınırlar (model puanları) ----------

/** Pazar bulgularından en az biri A/B sınıfı kaynağa dayanıyor mu */
export function marketHasStrongSource(
  output: Pick<AgentOutput, "findings" | "sources"> | undefined,
  region: MarketRegion = "TR",
): boolean {
  if (!output) return false;
  const urls = new Map(output.sources.map((s) => [s.id, s.url]));
  return output.findings.some((f) => f.source_ids.some((id) => urls.has(id) && isStrongTier(sourceTier(urls.get(id)!, region))));
}

/** Rakip tablosunda doğrudan (direct: true) rakip var mı */
export function hasDirectCompetitor(output: { table?: TableRow[] } | undefined): boolean {
  return (output?.table ?? []).some((r) => parseFlag(r.direct) === true);
}

const notSpecified = new Set(Object.values(NOT_SPECIFIED).map((v) => v.toLocaleLowerCase("tr")));
/** Fikir tanımında ekip bilgisi var mı ("Belirtilmedi" ya da boş değil) */
export function teamKnown(definition: Pick<IdeaDefinition, "team_resources">): boolean {
  const v = definition.team_resources?.trim() ?? "";
  return v.length > 0 && !notSpecified.has(v.toLocaleLowerCase("tr"));
}

export type CapContext = {
  outputs: readonly AgentOutput[];
  definition: Pick<IdeaDefinition, "team_resources">;
  /** Kaynak sınıfı listesi bu bölgenin (yoksa TR) */
  region?: MarketRegion;
};

export type CapReason = "market_no_strong_source" | "no_direct_competitor" | "team_unknown";

/** Kriterin üst sınırı ve nedeni (yoksa null) */
export function capFor(criterion: Criterion, ctx: CapContext): { max: number; reason: CapReason } | null {
  if (criterion === "market" && !marketHasStrongSource(ctx.outputs.find((o) => o.agent === "market"), ctx.region)) {
    return { max: 3, reason: "market_no_strong_source" };
  }
  if (criterion === "differentiation" && !hasDirectCompetitor(ctx.outputs.find((o) => o.agent === "competitors"))) {
    return { max: 4, reason: "no_direct_competitor" };
  }
  if (criterion === "feasibility" && !teamKnown(ctx.definition)) return { max: 4, reason: "team_unknown" };
  return null;
}

/** Üst sınırı uygular; puan düştüyse gerekçeye kısa not eklenir */
export function applyCap<T extends Pick<CriterionScore, "criterion" | "value" | "rationale">>(
  score: T,
  ctx: CapContext,
  locale: ReportLanguage,
): { score: T; capped: boolean } {
  const cap = capFor(score.criterion, ctx);
  if (!cap || score.value <= cap.max) return { score, capped: false };
  return {
    score: { ...score, value: cap.max, rationale: `${score.rationale} (${TEXT[locale].cap(cap.max, cap.reason)})` },
    capped: true,
  };
}

// ---------- Kodun yazdığı gerekçeler ----------

type CompetitionText = { n: number; value: number; direct: number; providers: number; agent: AgentName | null; fromProviders: boolean };

type Texts = {
  competition: (c: CompetitionText) => string;
  patent: (c: Record<PatentRelation, number>, value: number) => string;
  funding: (c: { reliable: number; fitting: number; loose: number }, value: number) => string;
  cap: (max: number, reason: CapReason) => string;
  competitorsUnverified: string;
  codeFallback: (criterion: string) => string;
};

const TEXT: Record<ReportLanguage, Texts> = {
  tr: {
    competition: ({ n, value: v, direct, providers, agent, fromProviders }) =>
      n === 0
        ? `Doğrudan rakip bulunamadı → ${v}/5 (rakip bulunamadı, doğrulanmalı).`
        : fromProviders
          ? `${direct} doğrudan rakip; ${agent === "market" ? "pazar" : "rakip"} bulgusunda kaynakta ${providers} sağlayıcı geçiyor. Sağlayıcı sayısı kullanıldı → ${v}/5.`
          : `${n} doğrudan rakip bulundu; doğrudan rakip sayısı kullanıldı${providers ? ` (kaynaktaki sağlayıcı sayısı ${providers})` : ""} → ${v}/5.`,
    patent: (c, v) =>
      `${c.same} aynı, ${c.similar} benzer, ${c.loose} uzaktan ilgili patent → ${v}/5. Bu hukuki bir serbest kullanım (FTO) analizi değildir.`,
    funding: (c, v) =>
      c.fitting + c.loose === 0
        ? `Uygun program bulunamadı → ${v}/5.`
        : `${c.reliable} güvenilir uygun program (tarihi doğrulanmış ya da yıl boyu açık), ${c.fitting} uygun, ${c.loose} uzaktan uygun program → ${v}/5.`,
    cap: (max, reason) =>
      `üst sınır ${max}: ${{ market_no_strong_source: "pazar bulgularında resmî/araştırma kaynağı yok; yalnızca haber ve şirket sitesi, blog, basın bülteni gibi resmî olmayan kaynaklar var", no_direct_competitor: "doğrudan rakip bulunmadı", team_unknown: "ekip bilgisi belirtilmedi" }[reason]}`,
    competitorsUnverified: "Rakip bulunamadı; rekabet puanı doğrulanmalı.",
    codeFallback: (c) => `"${c}" puanı ajan sonucu olmadığı için kodla hesaplanamadı; modelin önerisi kullanıldı.`,
  },
  en: {
    competition: ({ n, value: v, direct, providers, agent, fromProviders }) =>
      n === 0
        ? `No direct competitor found → ${v}/5 (no competitor found, to be verified).`
        : fromProviders
          ? `${direct} direct competitor(s); a ${agent === "market" ? "market" : "competitor"} finding's source mentions ${providers} providers. The provider count was used → ${v}/5.`
          : `${n} direct competitor(s) found; the direct competitor count was used${providers ? ` (providers in the sources: ${providers})` : ""} → ${v}/5.`,
    patent: (c, v) =>
      `${c.same} same, ${c.similar} similar, ${c.loose} loosely related patent(s) → ${v}/5. This is not a legal freedom-to-operate (FTO) analysis.`,
    funding: (c, v) =>
      c.fitting + c.loose === 0
        ? `No fitting program found → ${v}/5.`
        : `${c.reliable} reliable fitting program(s) (verified deadline or rolling), ${c.fitting} fitting, ${c.loose} loosely fitting → ${v}/5.`,
    cap: (max, reason) =>
      `capped at ${max}: ${{ market_no_strong_source: "no official/research source in the market findings; only news and non-official sources such as company sites, blogs and press releases", no_direct_competitor: "no direct competitor found", team_unknown: "team not specified" }[reason]}`,
    competitorsUnverified: "No competitor was found; the competition score should be verified.",
    codeFallback: (c) => `The "${c}" score could not be computed by code (no agent result); the model's suggestion was used.`,
  },
  es: {
    competition: ({ n, value: v, direct, providers, agent, fromProviders }) =>
      n === 0
        ? `No se encontraron competidores directos → ${v}/5 (sin competidores, debe verificarse).`
        : fromProviders
          ? `${direct} competidor(es) directo(s); la fuente de un hallazgo de ${agent === "market" ? "mercado" : "competencia"} menciona ${providers} proveedores. Se usó el número de proveedores → ${v}/5.`
          : `Se encontraron ${n} competidor(es) directo(s); se usó el número de competidores directos${providers ? ` (proveedores en las fuentes: ${providers})` : ""} → ${v}/5.`,
    patent: (c, v) =>
      `${c.same} iguales, ${c.similar} similares, ${c.loose} poco relacionadas → ${v}/5. Esto no es un análisis legal de libertad de operación (FTO).`,
    funding: (c, v) =>
      c.fitting + c.loose === 0
        ? `No se encontró ningún programa adecuado → ${v}/5.`
        : `${c.reliable} programa(s) adecuado(s) fiable(s) (fecha verificada o convocatoria permanente), ${c.fitting} adecuado(s), ${c.loose} poco adecuado(s) → ${v}/5.`,
    cap: (max, reason) =>
      `máximo ${max}: ${{ market_no_strong_source: "sin fuente oficial o de investigación en el mercado; solo noticias y fuentes no oficiales como sitios de empresas, blogs y notas de prensa", no_direct_competitor: "no se encontraron competidores directos", team_unknown: "equipo no especificado" }[reason]}`,
    competitorsUnverified: "No se encontraron competidores; la puntuación de competencia debe verificarse.",
    codeFallback: (c) => `La puntuación "${c}" no pudo calcularse por código (sin resultado del agente); se usó la del modelo.`,
  },
  ru: {
    competition: ({ n, value: v, direct, providers, agent, fromProviders }) =>
      n === 0
        ? `Прямые конкуренты не найдены → ${v}/5 (нужно проверить).`
        : fromProviders
          ? `Прямых конкурентов: ${direct}; в источнике ${agent === "market" ? "рыночного" : "конкурентного"} вывода упомянуто поставщиков: ${providers}. Использовано число поставщиков → ${v}/5.`
          : `Найдено прямых конкурентов: ${n}; использовано число прямых конкурентов${providers ? ` (поставщиков в источниках: ${providers})` : ""} → ${v}/5.`,
    patent: (c, v) =>
      `Патенты: то же решение ${c.same}, похожее ${c.similar}, отдалённо связанные ${c.loose} → ${v}/5. Это не юридический анализ свободы использования (FTO).`,
    funding: (c, v) =>
      c.fitting + c.loose === 0
        ? `Подходящие программы не найдены → ${v}/5.`
        : `Надёжных подходящих программ (срок подтверждён или приём круглый год): ${c.reliable}, подходящих: ${c.fitting}, отдалённо подходящих: ${c.loose} → ${v}/5.`,
    cap: (max, reason) =>
      `не выше ${max}: ${{ market_no_strong_source: "нет официальных или исследовательских источников о рынке; только новости и неофициальные источники, например сайты компаний, блоги и пресс-релизы", no_direct_competitor: "прямые конкуренты не найдены", team_unknown: "команда не указана" }[reason]}`,
    competitorsUnverified: "Конкуренты не найдены; оценку конкуренции нужно проверить.",
    codeFallback: (c) => `Оценку «${c}» не удалось рассчитать кодом (нет результата агента); использована оценка модели.`,
  },
};

/** errors notu: kaç metinde iç terim düzeltildi */
export const TIER_FIX_MESSAGES: Record<ReportLanguage, (n: number) => string> = {
  tr: (n) => `${n} metinde iç kaynak sınıfı terimi okunur adla değiştirildi.`,
  en: (n) => `Internal source-tier terms were replaced with plain names in ${n} text(s).`,
  es: (n) => `Se reemplazaron términos internos de tipo de fuente en ${n} texto(s).`,
  ru: (n) => `Внутренние обозначения типа источника заменены в ${n} текст(ах).`,
};

export const RUBRIC_MESSAGES: Record<ReportLanguage, Pick<Texts, "competitorsUnverified" | "codeFallback">> = Object.fromEntries(
  Object.entries(TEXT).map(([locale, t]) => [locale, { competitorsUnverified: t.competitorsUnverified, codeFallback: t.codeFallback }]),
) as Record<ReportLanguage, Pick<Texts, "competitorsUnverified" | "codeFallback">>;

/** Kaynak sınıfı harfi (A/B/C/D): sadece kodda; metne ve prompt'a yazılmaz */
export const tierOf = (url: string, region: MarketRegion = "TR") => sourceTier(url, region);

/** Kaynak türünün okunur adı (rapor dili). Rapor metninde sınıf harfi ya da "tier" yazılmaz. */
export const SOURCE_KIND_LABEL: Record<ReportLanguage, Record<"A" | "B" | "C" | "D", string>> = {
  tr: { A: "resmî kaynak", B: "araştırma raporu", C: "haber", D: "resmî olmayan kaynak" },
  en: { A: "official source", B: "research report", C: "news", D: "non-official source" },
  es: { A: "fuente oficial", B: "informe de investigación", C: "noticia", D: "fuente no oficial" },
  ru: { A: "официальный источник", B: "исследовательский отчёт", C: "новости", D: "неофициальный источник" },
};

/** Prompt'taki kaynak satırı etiketi: "[m1] (official source) Başlık" */
export const sourceKindOf = (url: string, region: MarketRegion = "TR") => SOURCE_KIND_LABEL.en[sourceTier(url, region)];

/** Tarama ajanı ve ana ajan prompt'larına eklenen kaynak türü kuralı */
export const SOURCE_TIER_PROMPT_RULE =
  "- Each source is marked as an official source, a research report, news or a non-official source. When an official source or a research report and a news or non-official source give numbers on the same topic, use the official/research number first and give the other one second. " +
  'In your text never write "tier", "kademe" or source letters such as "A/B/C/D"; say official source, research report, news or non-official source in the answer language (Turkish: resmî kaynak, araştırma raporu, haber, resmî olmayan kaynak). ' +
  'Never write the vague words "other sources" / "diğer kaynaklar" for a source type: write "non-official sources (company sites, blogs, press releases)" (Turkish: "resmî olmayan kaynaklar (şirket siteleri, bloglar, basın bültenleri)"); for news write "news" (Turkish: "haber").';

/** Kaynak adından önce gelen sıfat biçimi: "resmî kaynaklardan", "official and research sources" */
const SOURCE_KIND_ADJ: Record<ReportLanguage, Record<"A" | "B" | "C" | "D", string>> = {
  tr: { A: "resmî", B: "araştırma", C: "haber", D: "resmî olmayan" },
  en: { A: "official", B: "research", C: "news", D: "non-official" },
  es: { A: "oficiales", B: "de investigación", C: "de noticias", D: "no oficiales" },
  ru: { A: "официальные", B: "исследовательские", C: "новостные", D: "неофициальные" },
};

/** Türün kendisini söyleyen sözcükler (tekrarı önlemek için) */
const KIND_WORDS: Record<"A" | "B" | "C" | "D", string> = {
  A: "resm|official|oficial|официальн",
  B: "rapor|report|informe|отч",
  C: "haber|news|notici|новост",
  D: "(?!)",
};

const TIER_LETTERS = "([A-D](?:\\s*(?:/|,|ve|and|y|и)\\s*[A-D])*)";
// Harfler büyük olmalı (bayraksız "i" yok): "a tier of" gibi sıradan ifadeler değişmez
const TIER_WORD = "(?:[Tt]ier|TIER|[Kk]ademe(?:si|sindeki|deki|li)?|[Ss]eviye(?:si)?|[Nn]ivel|[Уу]ровня?)";
// Harften SONRA gelen terim: sadece "A-tier" ya da Türkçe "A kademesi" (İngilizce "A tier system" artikel olabilir)
const TIER_WORD_AFTER = "(?:-[Tt]ier|\\s*-?\\s*(?:[Kk]ademe(?:si|sindeki|deki|li)?|[Ss]eviye(?:si)?))";
const SOURCE_NOUN =
  "(\\s+(?:sources?|kaynak\\p{L}*|fuentes?|источник\\p{L}*|haber\\p{L}*|news|rapor\\p{L}*|reports?|noticias?|informes?|новост\\p{L}*|отч[её]т\\p{L}*))?";
/** "tier A", "(tier A/B) kaynaklar", "A kademesi", "A-tier source" */
const TIER_PATTERNS = [
  new RegExp(`(?<![\\p{L}\\p{N}])${TIER_WORD}[\\s-]*${TIER_LETTERS}(?![\\p{L}\\p{N}])${SOURCE_NOUN}`, "gu"),
  new RegExp(`(?<![\\p{L}\\p{N}])${TIER_LETTERS}${TIER_WORD_AFTER}(?![\\p{L}\\p{N}]|-\\p{N})${SOURCE_NOUN}`, "gu"),
];

/**
 * Metindeki iç terimleri ("tier A", "A kademesi") okunur adla değiştirir: "resmî kaynak",
 * "araştırma raporu", "haber", "diğer kaynak". Ardından kaynak sözcüğü geliyorsa sıfat biçimi
 * kullanılır ve sözcük (Türkçe ekiyle) korunur. Son düzeltme (prompt kuralına ek).
 */
export function fixTierTerms(text: string, locale: ReportLanguage): { text: string; changed: boolean } {
  const joiner = { tr: " ve ", en: " and ", es: " y ", ru: " и " }[locale];
  let out = text;
  for (const pattern of TIER_PATTERNS) {
    out = out.replace(pattern, (match: string, letters: string, noun: string | undefined, offset: number, whole: string) => {
      const tiers = [...new Set(letters.match(/[A-D]/g) ?? [])] as ("A" | "B" | "C" | "D")[];
      // Ardından aynı türü söyleyen sözcük geliyorsa ("tier C haberlerine") sadece o sözcük kalır
      const sameKind =
        noun !== undefined &&
        tiers.length === 1 &&
        new RegExp(`^\\s+(?:${KIND_WORDS[tiers[0]]})`, "iu").test(noun);
      const words = sameKind
        ? noun!.trimStart()
        : noun
          ? tiers.map((t) => SOURCE_KIND_ADJ[locale][t]).join(joiner) + noun
          : tiers.map((t) => SOURCE_KIND_LABEL[locale][t]).join(joiner);
      // Cümle başındaysa büyük harfle
      const sentenceStart = /(^|[.!?]\s+)$/.test(whole.slice(0, offset)) && /^\p{Lu}/u.test(match);
      return sentenceStart ? words.charAt(0).toLocaleUpperCase(locale) + words.slice(1) : words;
    });
  }
  out = fixOtherSources(out, locale);
  out = out.replace(/\(\s*\)/g, "").replace(/ {2,}/g, " ");
  return { text: out, changed: out !== text };
}

/** D sınıfının açıklaması (ilk geçtiği yerde parantez içinde) */
const NON_OFFICIAL_EXAMPLES: Record<ReportLanguage, string> = {
  tr: "şirket siteleri, bloglar, basın bültenleri",
  en: "company sites, blogs, press releases",
  es: "sitios de empresas, blogs, notas de prensa",
  ru: "сайты компаний, блоги, пресс-релизы",
};

// Belirsiz "other sources" / "diğer kaynaklar": kaynak türü anlamında açık ifadeyle değiştirilir.
// Önünde belirleyici ya da sayı varsa ("the other sources", "iki diğer kaynak": belirli kaynaklar) dokunulmaz.
type OtherSourceRule = {
  vague: RegExp;
  determiner: RegExp;
  replace: (word: string, noun: string) => string;
  plain: RegExp;
  /** Metin D sınıfını zaten açıklıyor (örnekler geçiyor) */
  explained: RegExp;
};
const OTHER_SOURCE_RULES: Partial<Record<ReportLanguage, OtherSourceRule>> = {
  en: {
    vague: /(?<![\p{L}\p{N}])(other|another)\s+(sources?)(?![\p{L}\p{N}])/giu,
    determiner: /(?:^|[^\p{L}])(?:the|these|those|two|three|four|five|several|many|some|few|\d+)\s+$/iu,
    replace: (word, noun) => {
      const a = /^another$/i.test(word);
      const text = `${a ? "a " : ""}non-official ${noun}`;
      return /^\p{Lu}/u.test(word) ? text.charAt(0).toUpperCase() + text.slice(1) : text;
    },
    plain: /(?<![\p{L}\p{N}])non-official\s+sources?(?![\p{L}\p{N}])/iu,
    explained: /company sites?/i,
  },
  tr: {
    vague: /(?<![\p{L}\p{N}])(diğer)\s+(kaynak\p{L}*)/giu,
    determiner: /(?:^|[^\p{L}])(?:bu|şu|o|iki|üç|dört|beş|birkaç|bazı|çeşitli|\d+)\s+$/iu,
    replace: (word, noun) => `${/^\p{Lu}/u.test(word) ? "R" : "r"}esmî olmayan ${noun}`,
    plain: /(?<![\p{L}\p{N}])resmî olmayan\s+kaynak\p{L}*/iu,
    explained: /şirket site/iu,
  },
};

/**
 * "other sources" -> "non-official sources (company sites, blogs, press releases)";
 * "diğer kaynaklar" -> "resmî olmayan kaynaklar (şirket siteleri, bloglar, basın bültenleri)".
 * Açıklama metinde bir kez, "resmî olmayan kaynak" ifadesinin ilk geçtiği yerde (zaten varsa eklenmez).
 */
export function fixOtherSources(text: string, locale: ReportLanguage): string {
  const rule = OTHER_SOURCE_RULES[locale];
  if (!rule) return text;
  const out = text.replace(rule.vague, (match: string, word: string, noun: string, offset: number, whole: string) =>
    rule.determiner.test(whole.slice(0, offset)) ? match : rule.replace(word, noun),
  );
  if (rule.explained.test(out)) return out;
  // Zaten parantez içindeyse ("(resmî olmayan kaynak)") iç içe parantez yerine iki nokta
  return out.replace(rule.plain, (match: string, offset: number, whole: string) =>
    whole[offset - 1] === "(" && whole[offset + match.length] === ")"
      ? `${match}: ${NON_OFFICIAL_EXAMPLES[locale]}`
      : `${match} (${NON_OFFICIAL_EXAMPLES[locale]})`,
  );
}
