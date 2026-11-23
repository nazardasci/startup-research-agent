import type { Criterion, IdeaDefinition, PreliminaryReport, ReportFlag } from "@sra/shared";

// Fikir sürümleri için saf yardımcılar: karşılaştırma ve pivot gerekçesi.
// Yeni bilgi üretilmez: sayılar raporların kendi puanları ve onların farkı,
// metinler rapordaki kriter gerekçeleridir.

export type ComparableReport = {
  score: number;
  content: Pick<PreliminaryReport, "flags"> & { scores: { criterion: Criterion; value: number }[] };
};

export type CriterionDelta = { criterion: Criterion; from: number; to: number; delta: number };

export type ReportComparison = {
  from: number;
  to: number;
  delta: number;
  criteria: CriterionDelta[];
  flagsAdded: ReportFlag[];
  flagsRemoved: ReportFlag[];
};

/** Kayan nokta artığı olmasın (68.3 - 53.1 = 15.2) */
const diff = (to: number, from: number) => Math.round((to - from) * 10) / 10;

export function compareReports(previous: ComparableReport, next: ComparableReport): ReportComparison {
  const before = new Map(previous.content.scores.map((s) => [s.criterion, s.value]));
  const criteria = next.content.scores.flatMap((score) => {
    const from = before.get(score.criterion);
    return from === undefined ? [] : [{ criterion: score.criterion, from, to: score.value, delta: diff(score.value, from) }];
  });
  return {
    from: previous.score,
    to: next.score,
    delta: diff(next.score, previous.score),
    criteria,
    flagsAdded: next.content.flags.filter((flag) => !previous.content.flags.includes(flag)),
    flagsRemoved: previous.content.flags.filter((flag) => !next.content.flags.includes(flag)),
  };
}

export const DEFINITION_FIELDS = [
  "title",
  "problem",
  "target_customer",
  "solution",
  "value_proposition",
  "sector",
  "geography",
  "revenue_model",
  "stage",
  "technology",
  "team_resources",
] as const satisfies readonly (keyof IdeaDefinition)[];

export type DefinitionField = (typeof DEFINITION_FIELDS)[number];
export type DefinitionChange = { field: DefinitionField; from: string | null; to: string | null };

const clean = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

/** İki tanım arasında değişen alanlar (anahtar kelimeler ve varsayımlar hariç) */
export function definitionChanges(previous: IdeaDefinition, next: IdeaDefinition): DefinitionChange[] {
  return DEFINITION_FIELDS.flatMap((field) => {
    const from = clean(previous[field]);
    const to = clean(next[field]);
    return from === to ? [] : [{ field, from, to }];
  });
}

const FLAG_CRITERION: Partial<Record<ReportFlag, Criterion>> = {
  saturated_market: "competition",
  patent_conflict: "patent_risk",
  regulatory: "feasibility",
  small_market: "market",
};

export type PivotReason = {
  pivot: string;
  criterion: Criterion;
  value: number;
  rationale: string;
  /** Bu kriterle ilişkili rapor bayrağı */
  flag: ReportFlag | null;
  /** true: pivot metni bu kriterin gerekçesiyle örtüşüyor; false: sadece en zayıf kriter */
  linked: boolean;
};

// Her fikirde geçen, kriterleri ayırt etmeyen sözcük kökleri
const GENERIC_STEMS = new Set([
  "uygul", "platf", "kulla", "sağla", "olara", "yönel", "hedef", "içind", "ancak", "daha", "gibi", "için", "veya", "olan", "bunu", "fikir", "fikri",
  "appli", "users", "their", "which", "with", "that", "this", "from", "provi", "focus", "offer", "based", "idea", "have", "more",
]);
const MIN_SHARED_STEMS = 2;
// Pivotun açıkça andığı konu, gerekçelerdeki rastlantısal ortak sözcüklerden önce gelir
const TERM_WEIGHT = 100;
const CRITERION_TERMS: Record<Criterion, string[]> = {
  market: ["pazar", "market", "talep", "demand"],
  competition: ["rakip", "rekabe", "compet", "rival"],
  differentiation: ["farkl", "differ", "unique"],
  patent_risk: ["patent"],
  funding: ["fonla", "fonu", "hibe", "deste", "fund", "grant"],
  feasibility: ["ekip", "teknik", "operasyon", "team", "technical", "operation"],
};

const wordsOf = (text: string, language: string) =>
  text.toLocaleLowerCase(language === "tr" ? "tr" : "en").match(/\p{L}{4,}/gu) ?? [];

function stems(text: string, language: string): Set<string> {
  return new Set(
    wordsOf(text, language)
      .map((word) => word.slice(0, 5))
      .filter((stem) => !GENERIC_STEMS.has(stem)),
  );
}

/**
 * Her pivot için rapordaki en ilgili zayıf nokta. Ortak sözcük yoksa bağ
 * uydurulmaz: linked false döner ve raporun en zayıf kriteri gösterilir.
 */
export function pivotReasons(
  content: Pick<PreliminaryReport, "language" | "pivots" | "flags"> & {
    scores: { criterion: Criterion; value: number; rationale: string }[];
  },
): PivotReason[] {
  const ranked = [...content.scores].sort((a, b) => a.value - b.value);
  const weakest = ranked[0];
  if (!weakest) return [];
  const criterionStems = new Map(ranked.map((s) => [s.criterion, stems(s.rationale, content.language)]));
  const flagFor = (criterion: Criterion) =>
    content.flags.find((flag) => FLAG_CRITERION[flag] === criterion) ?? null;

  return content.pivots.map((pivot) => {
    const words = stems(pivot, content.language);
    const fullWords = wordsOf(pivot, content.language);
    let best = weakest;
    let bestMatch = 0;
    // Küçük puan önce: eşitlikte daha zayıf kriter kalır
    for (const score of ranked) {
      const shared = [...words].filter((word) => criterionStems.get(score.criterion)?.has(word)).length;
      const terms = CRITERION_TERMS[score.criterion].filter((term) => fullWords.some((word) => word.startsWith(term))).length;
      const match = terms * TERM_WEIGHT + shared;
      if (match > bestMatch) {
        best = score;
        bestMatch = match;
      }
    }
    const linked = bestMatch >= MIN_SHARED_STEMS;
    const chosen = linked ? best : weakest;
    return {
      pivot,
      criterion: chosen.criterion,
      value: chosen.value,
      rationale: chosen.rationale,
      flag: flagFor(chosen.criterion),
      linked,
    };
  });
}
