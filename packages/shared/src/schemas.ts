import { z } from "zod";
import { MARKET_REGIONS } from "./region.ts";

// Boş olmayan, baştaki/sondaki boşlukları kırpılmış metin
const text = () => z.string().trim().min(1);

// ---------- Girişim tanımı ----------

export const IdeaStageSchema = z.enum(["idea", "prototype", "mvp", "selling"]);

export const IdeaDefinitionSchema = z.object({
  title: text(),
  problem: text(),
  target_customer: text(),
  solution: text(),
  value_proposition: text(),
  sector: text(),
  geography: text(),
  revenue_model: text(),
  stage: IdeaStageSchema,
  keywords_tr: z.array(text()).min(1),
  keywords_en: z.array(text()).min(1),
  technology: text().optional(),
  team_resources: text().optional(),
  assumptions: z.array(text()).optional(),
});

// ---------- Kaynak ve bulgu ----------

/**
 * Kaynak adresi güvenli mi: http(s), kullanıcı adı / parola yok, hostname dolu.
 * "https://kosgeb.gov.tr@evil.com" gibi adresler (görünen alan adı kullanıcı adı) reddedilir.
 */
export function isSafeSourceUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password && url.hostname.length > 0;
}

/**
 * Adresin hostname'i izinli alan adlarından birinin kendisi ya da alt alanı mı
 * (www.kosgeb.gov.tr kabul; kosgeb.gov.tr.evil.com, evilkosgeb.gov.tr reddedilir).
 * Güvensiz adres (isSafeSourceUrl) her zaman reddedilir.
 */
export function urlInDomains(value: string, domains: readonly string[]): boolean {
  if (!isSafeSourceUrl(value)) return false;
  const host = new URL(value).hostname.toLowerCase().replace(/\.$/, "");
  return domains.some((domain) => {
    const d = domain.trim().toLowerCase().replace(/^\.+|\.+$/g, "");
    return d.length > 0 && (host === d || host.endsWith(`.${d}`));
  });
}

export const SourceSchema = z.object({
  id: text(),
  url: z.url({ protocol: /^https?$/ }).refine(isSafeSourceUrl, "Kullanıcı adı/parola içeren ya da hostname'i boş adres"),
  title: text(),
  accessed_at: z.iso.datetime({ offset: true }),
  snippet: z.string(),
});

// Her iddia en az bir kaynağa bağlı olmak zorunda
export const FindingSchema = z.object({
  claim: text(),
  value: z.number().optional(),
  unit: text().optional(),
  source_ids: z.array(text()).min(1),
  /** Bulgu hedef pazarda aynı hizmeti veren sağlayıcıların sayısını veriyor (rekabet sayımı; docs/scoring.md) */
  provider_count: z.literal(true).optional(),
});

// ---------- Puanlama ----------

export const CriterionSchema = z.enum([
  "market",
  "competition",
  "differentiation",
  "patent_risk",
  "funding",
  "feasibility",
]);

/**
 * Puanlama sürümü ve kullanılan ağırlıklar (docs/scoring.md). Rapor içeriğine
 * yazılır; web/PDF/mobil ağırlıkları buradan okur. Eski (sürümsüz) raporlarda
 * yoktur: onlar sürüm 1 ağırlıklarıyla gösterilir (yeniden hesaplanmaz).
 */
export const ScoringSchema = z.object({
  version: z.literal(2),
  weights: z.record(CriterionSchema, z.number().min(0).max(1)),
});
export type Scoring = z.infer<typeof ScoringSchema>;

export const CriterionScoreSchema = z.object({
  criterion: CriterionSchema,
  value: z.int().min(1).max(5),
  rationale: text(),
  // Puan da kaynaksız verilemez
  source_ids: z.array(text()).min(1),
});

// ---------- Ajan çıktısı ----------

export const AgentNameSchema = z.enum(["market", "competitors", "patents", "grants"]);
export const AgentModeSchema = z.enum(["scan", "deep"]);
export const AgentStatusSchema = z.enum(["ok", "partial", "failed"]);
export const ConfidenceSchema = z.enum(["high", "medium", "low"]);

// Tablo satırı: sütun adı -> hücre değeri (ör. rakip listesi)
export const TableRowSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
);

export const AgentOutputSchema = z
  .object({
    agent: AgentNameSchema,
    mode: AgentModeSchema,
    status: AgentStatusSchema,
    findings: z.array(FindingSchema),
    table: z.array(TableRowSchema).optional(),
    score: CriterionScoreSchema,
    sources: z.array(SourceSchema),
    confidence: ConfidenceSchema,
    cost_usd: z.number().nonnegative(),
    errors: z.array(z.string()),
  })
  .superRefine((output, ctx) => {
    // Bulgu ve puanlardaki her source_id, sources listesinde olmalı
    const ids = new Set(output.sources.map((s) => s.id));

    output.findings.forEach((finding, i) => {
      finding.source_ids.forEach((id, j) => {
        if (!ids.has(id)) {
          ctx.addIssue({
            code: "custom",
            message: `Bilinmeyen kaynak: ${id}`,
            path: ["findings", i, "source_ids", j],
          });
        }
      });
    });

    output.score.source_ids.forEach((id, j) => {
      if (!ids.has(id)) {
        ctx.addIssue({
          code: "custom",
          message: `Bilinmeyen kaynak: ${id}`,
          path: ["score", "source_ids", j],
        });
      }
    });

    // Aynı id iki farklı kaynağa verilemez
    if (ids.size !== output.sources.length) {
      ctx.addIssue({
        code: "custom",
        message: "Kaynak id'leri benzersiz olmalı",
        path: ["sources"],
      });
    }
  });

/** Makullük kontrolündeki kaynak id'leri raporun kaynakçasında olmalı (kural 1) */
function checkPlausibilitySources(
  plausibility: z.infer<typeof PlausibilitySchema> | undefined,
  ids: ReadonlySet<string>,
  ctx: z.RefinementCtx,
) {
  plausibility?.claims.forEach((claim, i) =>
    claim.source_ids.forEach((id, j) => {
      if (!ids.has(id)) {
        ctx.addIssue({ code: "custom", message: `Bilinmeyen kaynak: ${id}`, path: ["plausibility", "claims", i, "source_ids", j] });
      }
    }),
  );
}

// ---------- Ön rapor (ana ajan) ----------
// Hızlı taramadan sonra ana ajanın (Gemini) özeti. Puanları kriter bazında
// LLM önerir; toplam puan ve bant kodla hesaplanır (reports.score).

export const ReportFlagSchema = z.enum([
  "saturated_market",
  "patent_conflict",
  "regulatory",
  "small_market",
  "low_evidence",
  /** Kod: rakip bulunamadı (rekabet puanı 4), doğrulanmalı (docs/scoring.md) */
  "competitors_unverified",
]);
export const RecommendationSchema = z.enum(["reject", "improve", "accept"]);
/**
 * Raporun (işin) dili. Web arayüzü sadece tr/en (next-intl routing); mobil uygulama
 * es/ru da seçebilir, o dilde açılan işlerin ajan ve rapor metinleri o dilde yazılır.
 */
export const REPORT_LANGUAGES = ["tr", "en", "es", "ru"] as const;
export const ReportLanguageSchema = z.enum(REPORT_LANGUAGES);
export type ReportLanguage = z.infer<typeof ReportLanguageSchema>;
export const isReportLanguage = (value: unknown): value is ReportLanguage =>
  typeof value === "string" && (REPORT_LANGUAGES as readonly string[]).includes(value);

// ---------- Rakam makullük kontrolü (ön rapor ve detaylı rapor) ----------
// Rapordaki sayısal iddialar (pazar büyüklüğü, büyüme oranı, kullanıcı sayısı,
// fiyat, yatırım tutarı) kodla çıkarılır ve kurallarla kontrol edilir; kural
// yetmezse sadece şüpheli iddialar kısa bir model çağrısıyla gözden geçirilir
// (@sra/agents: plausibility.ts). Puanı DEĞİŞTİRMEZ; sadece işaretler.
// Eski raporlarda bu alan yoktur (rapor bugünkü gibi görünür).

export const PlausibilityMetricSchema = z.enum(["market_size", "growth_rate", "user_count", "price", "investment"]);
/** consistent: tutarlı; suspicious: şüpheli; not_in_source: rakam bağlı olduğu kaynağın metninde bulunamadı */
export const PlausibilityStatusSchema = z.enum(["consistent", "suspicious", "not_in_source"]);
export const PlausibilityReasonSchema = z.enum([
  /** Kaynakta aynı sayı başka çarpanla (milyon / milyar) ya da raporda aynı metrik ~1000 kat farklı */
  "unit_mismatch",
  /** Kaynakta aynı sayı başka para birimiyle */
  "currency_mismatch",
  /** Yerel pazar, aynı rapordaki küresel pazardan büyük */
  "local_exceeds_global",
  /** Büyüme oranı makul aralığın dışında */
  "rate_out_of_range",
  /** Aynı metrik (aynı kapsam ve yıl) raporda çelişen değerlerle */
  "conflicting_values",
  /** Rakam bağlı olduğu kaynağın metninde yok */
  "not_in_source",
  /** Rakamın bağlı olduğu kaynak yok */
  "no_source",
  /** Kaynağın metni kayıtlı değil: doğrulanamadı */
  "no_source_text",
]);
export const PlausibilityModelStepSchema = z.enum(["not_needed", "done", "skipped_budget", "skipped_no_model", "failed"]);

export const PlausibilityClaimSchema = z.object({
  id: text(),
  /** Rapordaki yeri (ör. "summary", "scores.market", "sections.1.paragraphs.0.2"; report-paths.ts) */
  location: text(),
  /** Rakamın rapordaki yazımı (ör. "1,2 milyar USD") */
  quote: text(),
  metric: PlausibilityMetricSchema,
  /** Çarpan uygulanmış değer (ör. 1.2e9); yüzdelerde yüzde değeri */
  value: z.number().nullable(),
  /** Para birimi kodu (USD, EUR, TRY...), "%" ya da null */
  unit: z.string().nullable(),
  scope: z.enum(["local", "global"]).nullable(),
  year: z.int().nullable(),
  source_ids: z.array(text()),
  status: PlausibilityStatusSchema,
  reasons: z.array(PlausibilityReasonSchema),
  /** Model incelemesinin kısa açıklaması (raporun dilinde); yoksa null */
  note: z.string().nullable(),
  checked_by: z.enum(["rules", "model"]),
});

export const PlausibilitySchema = z.object({
  version: z.literal(1),
  /** Kontrolün (model notlarının) dili */
  language: ReportLanguageSchema,
  claims: z.array(PlausibilityClaimSchema),
  /** Kontrol edilmesi gereken rakam sayısı (suspicious + not_in_source) */
  flagged: z.int().nonnegative(),
  model_step: PlausibilityModelStepSchema,
});

export const ReportCompetitorSchema = z.object({
  name: text(),
  url: z.url({ protocol: /^https?$/ }),
  source_id: text(),
});

// ---------- Hedef pazar bölgesi ----------

export const MarketRegionSchema = z.enum(MARKET_REGIONS);

export const ReportRegionSchema = z.object({
  code: MarketRegionSchema,
  currency: z.enum(["TRY", "USD"]),
});
export type ReportRegion = z.infer<typeof ReportRegionSchema>;

export const PreliminaryReportSchema = z
  .object({
    language: ReportLanguageSchema,
    summary: text(),
    competitors: z.array(ReportCompetitorSchema).max(5),
    // 6 kriterin her biri tam bir kez
    scores: z.array(CriterionScoreSchema).length(CriterionSchema.options.length),
    flags: z.array(ReportFlagSchema),
    recommendation: RecommendationSchema,
    recommendation_rationale: text(),
    pivots: z.array(text()).max(3),
    /** Sonuç üretemeyen tarama ajanları */
    missing_agents: z.array(AgentNameSchema),
    /** Puanların ve rakiplerin atıf yaptığı kaynaklar */
    sources: z.array(SourceSchema),
    errors: z.array(z.string()),
    /** Rakam makullük kontrolü (eski raporlarda yok) */
    plausibility: PlausibilitySchema.optional(),
    /** Puanlama sürümü ve ağırlıklar (eski raporlarda yok: sürüm 1) */
    scoring: ScoringSchema.optional(),
    /** Hedef pazar bölgesi ve para birimi (yoksa eski rapor: TR / TRY) */
    region: ReportRegionSchema.optional(),
    /** Bölgeye özgü kısa notlar (kod yazar; ör. SBIR/STTR uygunluğu) */
    region_notes: z.array(text()).max(5).optional(),
  })
  .superRefine((report, ctx) => {
    const ids = new Set(report.sources.map((s) => s.id));
    if (ids.size !== report.sources.length) {
      ctx.addIssue({ code: "custom", message: "Kaynak id'leri benzersiz olmalı", path: ["sources"] });
    }
    checkPlausibilitySources(report.plausibility, ids, ctx);
    const seen = new Set<string>();
    report.scores.forEach((score, i) => {
      if (seen.has(score.criterion)) {
        ctx.addIssue({ code: "custom", message: `Tekrarlanan kriter: ${score.criterion}`, path: ["scores", i] });
      }
      seen.add(score.criterion);
      score.source_ids.forEach((id, j) => {
        if (!ids.has(id)) {
          ctx.addIssue({ code: "custom", message: `Bilinmeyen kaynak: ${id}`, path: ["scores", i, "source_ids", j] });
        }
      });
    });
    report.competitors.forEach((competitor, i) => {
      if (!ids.has(competitor.source_id)) {
        ctx.addIssue({
          code: "custom",
          message: `Bilinmeyen kaynak: ${competitor.source_id}`,
          path: ["competitors", i, "source_id"],
        });
      }
    });
  });

// ---------- Detaylı rapor (derin araştırma, ana ajan) ----------
// Kabul edilen fikir için derin araştırmanın raporu. Metinler cümle cümle
// saklanır: her cümlenin kaynak id'leri (s1, s2...) ve kaynak kontrolünün
// (sourceCheck) işareti. Toplam puanı kod hesaplar (reports.score).

export const FullReportSectionIdSchema = z.enum([
  "executive_summary",
  "market",
  "competitors",
  "patents",
  "grants",
  "score",
  "risks",
  "recommendations",
]);

/** Kaynak kontrolünün işaretleri: sayı var ama kaynak yok / var olmayan kaynağa atıf */
export const SentenceFlagSchema = z.enum(["unsourced_number", "unknown_source"]);

export const ReportSentenceSchema = z.object({
  text: text(),
  source_ids: z.array(text()),
  flag: SentenceFlagSchema.nullable(),
});

export const FullReportSectionSchema = z.object({
  id: FullReportSectionIdSchema,
  paragraphs: z.array(z.array(ReportSentenceSchema).min(1)),
});

const nullableText = () => z.string().trim().min(1).nullable();
const httpUrl = () => z.url({ protocol: /^https?$/ });

export const FullCompetitorSchema = z.object({
  name: text(),
  url: httpUrl().nullable(),
  product: nullableText(),
  /** Kaynakta yoksa null (arayüz "bulunamadı" yazar) */
  price: nullableText(),
  pricing_model: nullableText(),
  difference: nullableText(),
  source_id: text(),
});

export const FullGrantSchema = z.object({
  program: text(),
  url: httpUrl(),
  amount: nullableText(),
  deadline: nullableText(),
  /** Tarih resmi kaynağın metninde geçiyor ve geçmemiş */
  deadline_verified: z.boolean(),
  source_id: text(),
});

export const FullPatentSchema = z.object({
  title: text(),
  patent_number: nullableText(),
  url: httpUrl(),
  owner: nullableText(),
  relevance: nullableText(),
  source_id: text(),
});

// ---------- Uygulama planı ve iletişim (detaylı rapor, ek bölümler) ----------
// Ana ajandan sonra ayrı çağrılarla üretilir. Metinler cümle cümle saklanır
// (kaynak id'leri + kaynak kontrolü işareti). Eski raporlarda bu alanlar yok.

export const PlanPhaseIdSchema = z.enum(["mvp", "pilot", "growth"]);

export const RoadmapPhaseSchema = z.object({
  id: PlanPhaseIdSchema,
  goal: z.array(ReportSentenceSchema),
  tasks: z.array(ReportSentenceSchema).max(7),
  /** Hedefler (ör. "20 kafe ile görüşme"): sayılar hedeftir, bulgu değil */
  success_metrics: z.array(ReportSentenceSchema).max(5),
  team: z.array(text()).max(6),
  risks: z.array(ReportSentenceSchema).max(5),
  /** Sadece kaynaklı maliyet bilgisi; boşsa arayüz "tahmin için veri yok" yazar */
  budget: z.array(ReportSentenceSchema).max(3),
  /** Bu aşamaya uyan hibe programları (FullReport.grants[].program ile aynı ad) */
  grants: z.array(text()),
});

export const RoadmapSchema = z.object({
  phases: z.array(RoadmapPhaseSchema).length(PlanPhaseIdSchema.options.length),
  /** MVP'nin olmazsa olmaz özellikleri */
  mvp_features: z.array(ReportSentenceSchema).max(5),
  /** Bilerek ertelenen özellikler */
  deferred: z.array(ReportSentenceSchema).max(6),
});

export const InstitutionTypeSchema = z.enum([
  "technopark",
  "tto",
  "incubator",
  "kosgeb",
  "angel_network",
  "association",
  "public_body",
  // ABD (region US): Small Business Development Center, SCORE, eyalet ekonomik kalkınma ajansı
  "sbdc",
  "score",
  "economic_development",
  "other",
]);

export const LINKEDIN_PEOPLE_SEARCH = "https://www.linkedin.com/search/results/people/?keywords=";

export const ContactInstitutionSchema = z.object({
  name: text(),
  type: InstitutionTypeSchema,
  /** Kurumun resmi sitesi (kaynağın alan adında) */
  url: z.url({ protocol: /^https?$/ }),
  why: z.array(ReportSentenceSchema).min(1),
  phase: PlanPhaseIdSchema,
  source_id: text(),
});

// Kişi adı ya da profil yok: sadece hedef rol ve kullanıcının kendisinin
// açacağı bir LinkedIn arama bağlantısı (kod üretir, çağrılmaz)
export const ContactRoleSchema = z.object({
  role: text(),
  why: text(),
  phase: PlanPhaseIdSchema,
  search_keywords: text(),
  linkedin_url: z.url().refine((url) => url.startsWith(LINKEDIN_PEOPLE_SEARCH), "LinkedIn arama bağlantısı olmalı"),
});

export const ContactsSchema = z.object({
  institutions: z.array(ContactInstitutionSchema).max(8),
  roles: z.array(ContactRoleSchema).max(10),
  interview_questions: z.array(text()).max(5),
  /** İlk mesaj şablonu; kişiselleştirilecek yerler [köşeli parantez] içinde */
  first_message: text(),
});

// ---------- İş modeli kanvası ve SWOT (detaylı rapor, ek bölümler) ----------
// Bulgulardan türetilen kısa maddeler. Kanıtı zayıf (kaynaksız ya da modelin
// "varsayım" dediği) maddeler assumption: true taşır; arayüz soluk ve rozetli
// gösterir. Rakam sadece kaynaklı maddede olabilir. Eski raporlarda yok.

export const StrategyItemSchema = ReportSentenceSchema.extend({
  /** Kanıtı zayıf: doğrulanması gereken varsayım */
  assumption: z.boolean(),
});

export const LeanCanvasBoxIdSchema = z.enum([
  "problem",
  "customer_segments",
  "unique_value_proposition",
  "solution",
  "channels",
  "revenue_streams",
  "cost_structure",
  "key_metrics",
  "unfair_advantage",
]);

const canvasBox = () => z.array(StrategyItemSchema).max(4);

export const LeanCanvasSchema = z.object({
  problem: canvasBox(),
  customer_segments: canvasBox(),
  unique_value_proposition: canvasBox(),
  solution: canvasBox(),
  channels: canvasBox(),
  revenue_streams: canvasBox(),
  cost_structure: canvasBox(),
  key_metrics: canvasBox(),
  unfair_advantage: canvasBox(),
});

export const SwotQuadrantIdSchema = z.enum(["strengths", "weaknesses", "opportunities", "threats"]);

const swotQuadrant = () => z.array(StrategyItemSchema).max(5);

export const SwotSchema = z.object({
  strengths: swotQuadrant(),
  weaknesses: swotQuadrant(),
  opportunities: swotQuadrant(),
  threats: swotQuadrant(),
});

export const SourceCheckSummarySchema = z.object({
  sentences: z.int().nonnegative(),
  flagged: z.int().nonnegative(),
  unsourced_number: z.int().nonnegative(),
  unknown_source: z.int().nonnegative(),
});

export const FullReportSchema = z
  .object({
    language: ReportLanguageSchema,
    sections: z.array(FullReportSectionSchema).min(1),
    competitors: z.array(FullCompetitorSchema),
    grants: z.array(FullGrantSchema),
    /** Eski / muhtemelen süresi dolmuş duyurular (kod işaretler; tablo dışında, ayrı satırda; eski raporlarda yok) */
    stale_grants: z.array(FullGrantSchema).optional(),
    patents: z.array(FullPatentSchema),
    scores: z.array(CriterionScoreSchema).length(CriterionSchema.options.length),
    source_check: SourceCheckSummarySchema,
    missing_agents: z.array(AgentNameSchema),
    sources: z.array(SourceSchema),
    errors: z.array(z.string()),
    /** Uygulama planı / yol haritası (eski raporlarda yok) */
    roadmap: RoadmapSchema.optional(),
    /** Kimlerle iletişime geçmeli (eski raporlarda yok) */
    contacts: ContactsSchema.optional(),
    /** Lean Canvas (eski raporlarda yok) */
    canvas: LeanCanvasSchema.optional(),
    /** SWOT analizi (eski raporlarda yok) */
    swot: SwotSchema.optional(),
    /** Rakam makullük kontrolü (eski raporlarda yok) */
    plausibility: PlausibilitySchema.optional(),
    /** Puanlama sürümü ve ağırlıklar (eski raporlarda yok: sürüm 1) */
    scoring: ScoringSchema.optional(),
    /** Hedef pazar bölgesi ve para birimi (yoksa eski rapor: TR / TRY) */
    region: ReportRegionSchema.optional(),
    /** Bölgeye özgü kısa notlar (kod yazar; ör. SBIR/STTR uygunluğu) */
    region_notes: z.array(text()).max(5).optional(),
  })
  .superRefine((report, ctx) => {
    const ids = new Set(report.sources.map((s) => s.id));
    if (ids.size !== report.sources.length) {
      ctx.addIssue({ code: "custom", message: "Kaynak id'leri benzersiz olmalı", path: ["sources"] });
    }
    checkPlausibilitySources(report.plausibility, ids, ctx);
    const check = (id: string, path: (string | number)[]) => {
      if (!ids.has(id)) ctx.addIssue({ code: "custom", message: `Bilinmeyen kaynak: ${id}`, path });
    };
    const checkSentences = (sentences: { source_ids: string[] }[], path: (string | number)[]) =>
      sentences.forEach((s, i) => s.source_ids.forEach((id, j) => check(id, [...path, i, "source_ids", j])));
    if (report.roadmap) {
      const programs = new Set(report.grants.map((g) => g.program));
      report.roadmap.phases.forEach((phase, i) => {
        if (phase.id !== PlanPhaseIdSchema.options[i]) {
          ctx.addIssue({ code: "custom", message: `Aşama sırası yanlış: ${phase.id}`, path: ["roadmap", "phases", i, "id"] });
        }
        for (const key of ["goal", "tasks", "success_metrics", "risks", "budget"] as const) {
          checkSentences(phase[key], ["roadmap", "phases", i, key]);
        }
        phase.grants.forEach((program, j) => {
          if (!programs.has(program)) {
            ctx.addIssue({ code: "custom", message: `Bilinmeyen hibe: ${program}`, path: ["roadmap", "phases", i, "grants", j] });
          }
        });
      });
      checkSentences(report.roadmap.mvp_features, ["roadmap", "mvp_features"]);
      checkSentences(report.roadmap.deferred, ["roadmap", "deferred"]);
    }
    if (report.canvas) {
      for (const box of LeanCanvasBoxIdSchema.options) checkSentences(report.canvas[box], ["canvas", box]);
    }
    if (report.swot) {
      for (const quadrant of SwotQuadrantIdSchema.options) checkSentences(report.swot[quadrant], ["swot", quadrant]);
    }
    report.contacts?.institutions.forEach((inst, i) => {
      check(inst.source_id, ["contacts", "institutions", i, "source_id"]);
      checkSentences(inst.why, ["contacts", "institutions", i, "why"]);
    });
    report.sections.forEach((section, i) =>
      section.paragraphs.forEach((paragraph, j) =>
        paragraph.forEach((sentence, k) =>
          sentence.source_ids.forEach((id, l) => check(id, ["sections", i, "paragraphs", j, k, "source_ids", l])),
        ),
      ),
    );
    report.scores.forEach((score, i) => score.source_ids.forEach((id, j) => check(id, ["scores", i, "source_ids", j])));
    for (const key of ["competitors", "grants", "patents"] as const) {
      report[key].forEach((row, i) => check(row.source_id, [key, i, "source_id"]));
    }
  });

// ---------- Tipler ----------

export type IdeaStage = z.infer<typeof IdeaStageSchema>;
export type IdeaDefinition = z.infer<typeof IdeaDefinitionSchema>;
export type Source = z.infer<typeof SourceSchema>;
export type Finding = z.infer<typeof FindingSchema>;
export type Criterion = z.infer<typeof CriterionSchema>;
export type CriterionScore = z.infer<typeof CriterionScoreSchema>;
export type AgentName = z.infer<typeof AgentNameSchema>;
export type AgentMode = z.infer<typeof AgentModeSchema>;
export type AgentStatus = z.infer<typeof AgentStatusSchema>;
export type Confidence = z.infer<typeof ConfidenceSchema>;
export type TableRow = z.infer<typeof TableRowSchema>;
export type AgentOutput = z.infer<typeof AgentOutputSchema>;
export type ReportFlag = z.infer<typeof ReportFlagSchema>;
export type Recommendation = z.infer<typeof RecommendationSchema>;
export type ReportCompetitor = z.infer<typeof ReportCompetitorSchema>;
export type PreliminaryReport = z.infer<typeof PreliminaryReportSchema>;
export type FullReportSectionId = z.infer<typeof FullReportSectionIdSchema>;
export type SentenceFlag = z.infer<typeof SentenceFlagSchema>;
export type ReportSentence = z.infer<typeof ReportSentenceSchema>;
export type FullReportSection = z.infer<typeof FullReportSectionSchema>;
export type FullCompetitor = z.infer<typeof FullCompetitorSchema>;
export type FullGrant = z.infer<typeof FullGrantSchema>;
export type FullPatent = z.infer<typeof FullPatentSchema>;
export type SourceCheckSummary = z.infer<typeof SourceCheckSummarySchema>;
export type FullReport = z.infer<typeof FullReportSchema>;
export type PlanPhaseId = z.infer<typeof PlanPhaseIdSchema>;
export type RoadmapPhase = z.infer<typeof RoadmapPhaseSchema>;
export type Roadmap = z.infer<typeof RoadmapSchema>;
export type InstitutionType = z.infer<typeof InstitutionTypeSchema>;
export type ContactInstitution = z.infer<typeof ContactInstitutionSchema>;
export type ContactRole = z.infer<typeof ContactRoleSchema>;
export type Contacts = z.infer<typeof ContactsSchema>;
export type StrategyItem = z.infer<typeof StrategyItemSchema>;
export type LeanCanvasBoxId = z.infer<typeof LeanCanvasBoxIdSchema>;
export type LeanCanvas = z.infer<typeof LeanCanvasSchema>;
export type SwotQuadrantId = z.infer<typeof SwotQuadrantIdSchema>;
export type Swot = z.infer<typeof SwotSchema>;
export type PlausibilityMetric = z.infer<typeof PlausibilityMetricSchema>;
export type PlausibilityStatus = z.infer<typeof PlausibilityStatusSchema>;
export type PlausibilityReason = z.infer<typeof PlausibilityReasonSchema>;
export type PlausibilityModelStep = z.infer<typeof PlausibilityModelStepSchema>;
export type PlausibilityClaim = z.infer<typeof PlausibilityClaimSchema>;
export type Plausibility = z.infer<typeof PlausibilitySchema>;
