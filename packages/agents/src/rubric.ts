import {
  isStrongTier,
  sourceTier,
  type AgentOutput,
  type Criterion,
  type CriterionScore,
  type IdeaDefinition,
  type ReportLanguage,
  type TableRow,
} from "@sra/shared";
import { NOT_SPECIFIED } from "./define.ts";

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
      "tier A/B sources give the target market's size, annual growth above 10% and evidence of demand from the target customer",
      "tier A/B sources show a growing market (5-10% a year), or the demand evidence is indirect",
      "the numbers come only from tier C/D sources, or the market is flat",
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
export function rubricGuide(criterion: Criterion): string {
  return RUBRIC[criterion].levels.map((text, i) => `${5 - i} = ${text}`).filter((line) => !line.endsWith("(not used)")).join("; ");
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
    "(?:(?:farklı|yerli|yabancı|aktif|kayıtlı|büyük|yerel|küresel|global|different|local|active|major|registered|activas?|активных)\\s+)?" +
    `(?:${COUNT_WORDS})(?!\\p{L})`,
  "giu",
);

/** Bulgulardaki en büyük sağlayıcı sayısı ("200+ şirket", "yaklaşık 20 firma"); bulgular zaten grounding'den geçti */
export function providerCount(findings: AgentOutput["findings"]): { count: number; source_ids: string[] } {
  let best = { count: 0, source_ids: [] as string[] };
  for (const finding of findings) {
    for (const match of finding.claim.matchAll(COUNT_PATTERN)) {
      const n = Number(match[1].replace(/[.,](?=\d{3}(?!\d))/g, ""));
      if (Number.isFinite(n) && n > best.count) best = { count: n, source_ids: finding.source_ids };
    }
  }
  return best;
}

export function competitionValue(n: number): number {
  if (n <= 2) return 4;
  if (n <= 5) return 3;
  if (n <= 10) return 2;
  return 1;
}

export function competitionScore(output: ScoredOutput, locale: ReportLanguage): CodeScore {
  const rows = output.table ?? [];
  const direct = rows.filter((r) => parseFlag(r.direct) === true);
  const labeled = rows.some((r) => parseFlag(r.direct) !== null);
  const providers = providerCount(output.findings);
  const n = Math.max(direct.length, providers.count);
  const value = competitionValue(n);
  const fromProviders = providers.count > direct.length;
  return {
    criterion: "competition",
    value,
    rationale: TEXT[locale].competition(n, value, fromProviders ? providers.count : null),
    source_ids: sourcesFor(direct, fromProviders ? providers.source_ids : [], output),
    labeled,
    unverified: n === 0,
    detail: { direct: direct.length, providers: providers.count, n },
  };
}

export function patentRiskValue(counts: Record<PatentRelation, number>): number {
  if (counts.same >= 2) return 1;
  if (counts.same === 1) return 2;
  if (counts.similar >= 1) return 3;
  if (counts.loose >= 1) return 4;
  return 5;
}

/** Etiketi olmayan patent satırı "similar" sayılır (ilgili patent tablosunda: ihtiyatlı) */
export function patentRiskScore(output: ScoredOutput, locale: ReportLanguage): CodeScore {
  const rows = output.table ?? [];
  const relationOf = (r: TableRow): PatentRelation => parseEnum(r.relation, PATENT_RELATIONS) ?? "similar";
  const counts: Record<PatentRelation, number> = { same: 0, similar: 0, loose: 0 };
  for (const r of rows) counts[relationOf(r)]++;
  const value = patentRiskValue(counts);
  const decisive = value <= 2 ? "same" : value === 3 ? "similar" : value === 4 ? "loose" : null;
  return {
    criterion: "patent_risk",
    value,
    rationale: TEXT[locale].patent(counts, value),
    source_ids: sourcesFor(decisive ? rows.filter((r) => relationOf(r) === decisive) : [], [], output),
    labeled: rows.some((r) => parseEnum(r.relation, PATENT_RELATIONS) !== null),
    detail: { ...counts },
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
  const rows = (output.table ?? []).filter((r) => typeof r.program === "string" && r.program.trim());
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
    rationale: TEXT[locale].funding(counts, value),
    source_ids: sourcesFor(decisive, [], output),
    labeled: rows.some((r) => parseEnum(r.fit, GRANT_FITS) !== null),
    detail: counts,
  };
}

/** Kod hesaplı kriterin puanı (ajan çıktısından) */
export function codeScore(criterion: CodeCriterion, output: ScoredOutput, locale: ReportLanguage): CodeScore {
  if (criterion === "competition") return competitionScore(output, locale);
  if (criterion === "patent_risk") return patentRiskScore(output, locale);
  return fundingScore(output, locale);
}

// ---------- Üst sınırlar (model puanları) ----------

/** Pazar bulgularından en az biri A/B sınıfı kaynağa dayanıyor mu */
export function marketHasStrongSource(output: Pick<AgentOutput, "findings" | "sources"> | undefined): boolean {
  if (!output) return false;
  const urls = new Map(output.sources.map((s) => [s.id, s.url]));
  return output.findings.some((f) => f.source_ids.some((id) => urls.has(id) && isStrongTier(sourceTier(urls.get(id)!))));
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
};

export type CapReason = "market_no_strong_source" | "no_direct_competitor" | "team_unknown";

/** Kriterin üst sınırı ve nedeni (yoksa null) */
export function capFor(criterion: Criterion, ctx: CapContext): { max: number; reason: CapReason } | null {
  if (criterion === "market" && !marketHasStrongSource(ctx.outputs.find((o) => o.agent === "market"))) {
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

type Texts = {
  competition: (n: number, value: number, providers: number | null) => string;
  patent: (c: Record<PatentRelation, number>, value: number) => string;
  funding: (c: { reliable: number; fitting: number; loose: number }, value: number) => string;
  cap: (max: number, reason: CapReason) => string;
  competitorsUnverified: string;
  codeFallback: (criterion: string) => string;
};

const TEXT: Record<ReportLanguage, Texts> = {
  tr: {
    competition: (n, v, p) =>
      n === 0
        ? `Doğrudan rakip bulunamadı → ${v}/5 (rakip bulunamadı, doğrulanmalı).`
        : p !== null
          ? `Kaynakta ${p} sağlayıcı geçiyor → ${v}/5.`
          : `${n} doğrudan rakip bulundu → ${v}/5.`,
    patent: (c, v) =>
      `${c.same} aynı, ${c.similar} benzer, ${c.loose} uzaktan ilgili patent → ${v}/5. Bu hukuki bir serbest kullanım (FTO) analizi değildir.`,
    funding: (c, v) =>
      c.fitting + c.loose === 0
        ? `Uygun program bulunamadı → ${v}/5.`
        : `${c.reliable} güvenilir uygun program (tarihi doğrulanmış ya da yıl boyu açık), ${c.fitting} uygun, ${c.loose} uzaktan uygun program → ${v}/5.`,
    cap: (max, reason) =>
      `üst sınır ${max}: ${{ market_no_strong_source: "pazar bulgularında resmî/araştırma kaynağı yok", no_direct_competitor: "doğrudan rakip bulunmadı", team_unknown: "ekip bilgisi belirtilmedi" }[reason]}`,
    competitorsUnverified: "Rakip bulunamadı; rekabet puanı doğrulanmalı.",
    codeFallback: (c) => `"${c}" puanı ajan sonucu olmadığı için kodla hesaplanamadı; modelin önerisi kullanıldı.`,
  },
  en: {
    competition: (n, v, p) =>
      n === 0
        ? `No direct competitor found → ${v}/5 (no competitor found, to be verified).`
        : p !== null
          ? `The source mentions ${p} providers → ${v}/5.`
          : `${n} direct competitor(s) found → ${v}/5.`,
    patent: (c, v) =>
      `${c.same} same, ${c.similar} similar, ${c.loose} loosely related patent(s) → ${v}/5. This is not a legal freedom-to-operate (FTO) analysis.`,
    funding: (c, v) =>
      c.fitting + c.loose === 0
        ? `No fitting program found → ${v}/5.`
        : `${c.reliable} reliable fitting program(s) (verified deadline or rolling), ${c.fitting} fitting, ${c.loose} loosely fitting → ${v}/5.`,
    cap: (max, reason) =>
      `capped at ${max}: ${{ market_no_strong_source: "no official/research source in the market findings", no_direct_competitor: "no direct competitor found", team_unknown: "team not specified" }[reason]}`,
    competitorsUnverified: "No competitor was found; the competition score should be verified.",
    codeFallback: (c) => `The "${c}" score could not be computed by code (no agent result); the model's suggestion was used.`,
  },
  es: {
    competition: (n, v, p) =>
      n === 0
        ? `No se encontraron competidores directos → ${v}/5 (sin competidores, debe verificarse).`
        : p !== null
          ? `La fuente menciona ${p} proveedores → ${v}/5.`
          : `Se encontraron ${n} competidor(es) directo(s) → ${v}/5.`,
    patent: (c, v) =>
      `${c.same} iguales, ${c.similar} similares, ${c.loose} poco relacionadas → ${v}/5. Esto no es un análisis legal de libertad de operación (FTO).`,
    funding: (c, v) =>
      c.fitting + c.loose === 0
        ? `No se encontró ningún programa adecuado → ${v}/5.`
        : `${c.reliable} programa(s) adecuado(s) fiable(s) (fecha verificada o convocatoria permanente), ${c.fitting} adecuado(s), ${c.loose} poco adecuado(s) → ${v}/5.`,
    cap: (max, reason) =>
      `máximo ${max}: ${{ market_no_strong_source: "sin fuente oficial o de investigación en el mercado", no_direct_competitor: "no se encontraron competidores directos", team_unknown: "equipo no especificado" }[reason]}`,
    competitorsUnverified: "No se encontraron competidores; la puntuación de competencia debe verificarse.",
    codeFallback: (c) => `La puntuación "${c}" no pudo calcularse por código (sin resultado del agente); se usó la del modelo.`,
  },
  ru: {
    competition: (n, v, p) =>
      n === 0
        ? `Прямые конкуренты не найдены → ${v}/5 (нужно проверить).`
        : p !== null
          ? `В источнике упомянуто поставщиков: ${p} → ${v}/5.`
          : `Найдено прямых конкурентов: ${n} → ${v}/5.`,
    patent: (c, v) =>
      `Патенты: то же решение ${c.same}, похожее ${c.similar}, отдалённо связанные ${c.loose} → ${v}/5. Это не юридический анализ свободы использования (FTO).`,
    funding: (c, v) =>
      c.fitting + c.loose === 0
        ? `Подходящие программы не найдены → ${v}/5.`
        : `Надёжных подходящих программ (срок подтверждён или приём круглый год): ${c.reliable}, подходящих: ${c.fitting}, отдалённо подходящих: ${c.loose} → ${v}/5.`,
    cap: (max, reason) =>
      `не выше ${max}: ${{ market_no_strong_source: "нет официальных или исследовательских источников о рынке", no_direct_competitor: "прямые конкуренты не найдены", team_unknown: "команда не указана" }[reason]}`,
    competitorsUnverified: "Конкуренты не найдены; оценку конкуренции нужно проверить.",
    codeFallback: (c) => `Оценку «${c}» не удалось рассчитать кодом (нет результата агента); использована оценка модели.`,
  },
};

export const RUBRIC_MESSAGES: Record<ReportLanguage, Pick<Texts, "competitorsUnverified" | "codeFallback">> = Object.fromEntries(
  Object.entries(TEXT).map(([locale, t]) => [locale, { competitorsUnverified: t.competitorsUnverified, codeFallback: t.codeFallback }]),
) as Record<ReportLanguage, Pick<Texts, "competitorsUnverified" | "codeFallback">>;

/** Kaynak sınıfı satırı (prompt): "[m1] (A) Başlık (alan)" için sınıf harfi */
export const tierOf = (url: string) => sourceTier(url);

/** Tarama ajanı ve ana ajan prompt'larına eklenen kaynak sınıfı kuralı */
export const SOURCE_TIER_PROMPT_RULE =
  "- Each source has a tier: A = official, B = research/industry report, C = news, D = other. When tier A/B and tier C/D sources give numbers on the same topic, use the A/B number and give the C/D number second.";
