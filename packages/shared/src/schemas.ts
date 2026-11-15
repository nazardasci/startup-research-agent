import { z } from "zod";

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

export const SourceSchema = z.object({
  id: text(),
  url: z.url({ protocol: /^https?$/ }),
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

// ---------- Ön rapor (ana ajan) ----------
// Hızlı taramadan sonra ana ajanın (Gemini) özeti. Puanları kriter bazında
// LLM önerir; toplam puan ve bant kodla hesaplanır (reports.score).

export const ReportFlagSchema = z.enum([
  "saturated_market",
  "patent_conflict",
  "regulatory",
  "small_market",
  "low_evidence",
]);
export const RecommendationSchema = z.enum(["reject", "improve", "accept"]);
export const ReportLanguageSchema = z.enum(["tr", "en"]);

export const ReportCompetitorSchema = z.object({
  name: text(),
  url: z.url({ protocol: /^https?$/ }),
  source_id: text(),
});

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
  })
  .superRefine((report, ctx) => {
    const ids = new Set(report.sources.map((s) => s.id));
    if (ids.size !== report.sources.length) {
      ctx.addIssue({ code: "custom", message: "Kaynak id'leri benzersiz olmalı", path: ["sources"] });
    }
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
