import { test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import type { AgentName, AgentOutput, Criterion, IdeaDefinition, PreliminaryReport } from "@sra/shared";
import {
  interpretFullOutput,
  renumberSources,
  FULL_PARTS,
  runFullReportAgent,
  SECTION_IDS,
  type FullModelOutput,
  type FullReportInput,
} from "./full.ts";
import { computeScore, SCORE_CRITERIA } from "./score.ts";

// Detaylı rapor (ana ajan) testleri: sahte model, ağ yok. Tüm veriler ÖRNEKTİR.

const definition: IdeaDefinition = {
  title: "Örnek İkinci El Kitap Platformu",
  problem: "Ders kitapları pahalı",
  target_customer: "Üniversite öğrencileri",
  solution: "Kampüste elden teslim",
  value_proposition: "Daha ucuz kitap",
  sector: "Eğitim",
  geography: "Türkiye",
  revenue_model: "Komisyon",
  stage: "idea",
  keywords_tr: ["ikinci el kitap"],
  keywords_en: ["used textbooks"],
};

const AT = "2026-11-15T10:00:00.000Z";
const src = (id: string, url = `https://example.com/${id}`) => ({
  id,
  url,
  title: `Örnek ${id}`,
  snippet: "örnek",
  accessed_at: AT,
});
const CRITERION: Record<AgentName, Criterion> = {
  market: "market",
  competitors: "competition",
  patents: "patent_risk",
  grants: "funding",
};

function agentOutput(agent: AgentName): AgentOutput {
  const id = `${agent[0]}1`;
  const tables: Partial<Record<AgentName, AgentOutput["table"]>> = {
    competitors: [
      {
        name: "Örnek Rakip A",
        url: "https://rakip-a.example.com",
        product: "Kitap pazaryeri",
        price: null,
        pricing_model: "komisyon",
        difference: "Kampüs teslimi yok",
        source_id: id,
      },
      { name: "örnek rakip a", url: null, product: null, price: null, pricing_model: null, difference: null, source_id: id },
    ],
    grants: [
      { program: "Örnek Program", url: null, amount: "375.000 TL", deadline: "31 Aralık 2026", deadline_verified: true, source_id: id },
    ],
    patents: [
      {
        title: "Örnek Patent",
        patent_number: "US1234567B2",
        url: "https://patents.google.com/x",
        owner: null,
        relevance: "benzer",
        source_id: id,
      },
    ],
  };
  return {
    agent,
    mode: "deep",
    status: "ok",
    findings: [{ claim: agent === "market" ? "Örnek pazar 12,5 milyar USD" : `Örnek ${agent} bulgusu`, source_ids: [id] }],
    ...(tables[agent] ? { table: tables[agent] } : {}),
    score: { criterion: CRITERION[agent], value: 2, rationale: `Ajan gerekçesi (${agent})`, source_ids: [id] },
    // Rakip ajanı pazar ajanıyla aynı adresi de kullanıyor: tek kaynak olmalı
    sources: agent === "competitors" ? [src(id), src("c2", "https://example.com/m1")] : [src(id)],
    confidence: "medium",
    cost_usd: 0.01,
    errors: [],
  };
}

const input = (over: Partial<FullReportInput> = {}): FullReportInput => ({
  definition,
  outputs: (["market", "competitors", "patents", "grants"] as const).map(agentOutput),
  missing: [],
  locale: "tr",
  ...over,
});

function modelOutput(over: Partial<FullModelOutput> = {}): FullModelOutput {
  return {
    sections: SECTION_IDS.map((id) => ({
      id,
      paragraphs:
        id === "market"
          ? [
              "Pazar 12,5 milyar USD [s1]. Pazar yılda %40 büyüyor [s1]. Öğrenci sayısı 12,5 milyar [s9]. Talep yüksek, 12,5 milyar USD.",
            ]
          : [`Örnek ${id} metni [s2].`],
    })),
    scores: SCORE_CRITERIA.map((criterion) => ({
      criterion,
      value: 4,
      rationale: `Örnek ${criterion} gerekçesi [s1].`,
      source_ids: [],
    })),
    ...over,
  };
}

test("kaynaklar s1, s2... olarak tek listede; aynı adres tek kaynak", () => {
  const { outputs, sources } = renumberSources(input().outputs);
  assert.deepEqual(
    sources.map((s) => s.id),
    ["s1", "s2", "s3", "s4"],
  );
  const competitors = outputs.find((o) => o.agent === "competitors")!;
  assert.deepEqual(
    competitors.sources.map((s) => s.id),
    ["s2", "s1"],
  );
  assert.equal(competitors.table?.[0].source_id, "s2");
});

test("bölümler sırayla; sayısı bulgularda olmayan cümle atılır, kaynaksız ve bilinmeyen kaynaklı cümleler işaretlenir", () => {
  const { report, score, errors } = interpretFullOutput(modelOutput(), input());
  assert.deepEqual(
    report.sections.map((s) => s.id),
    SECTION_IDS,
  );
  const market = report.sections.find((s) => s.id === "market")!.paragraphs[0];
  // "%40" bulgularda yok -> atıldı
  assert.deepEqual(
    market.map((s) => s.flag),
    [null, "unknown_source", "unsourced_number"],
  );
  assert.deepEqual(market[0], { text: "Pazar 12,5 milyar USD.", source_ids: ["s1"], flag: null });
  assert.deepEqual(report.source_check, { sentences: 10, flagged: 2, unsourced_number: 1, unknown_source: 1 });
  assert.ok(errors.some((e) => e.includes("1 cümle atıldı")));
  // Toplam puanı kod hesaplar
  assert.equal(score.score, computeScore(report.scores).score);
  // Sürüm 2: market 3 (D kaynak), competition 4 (kod), differentiation 4, patent_risk 3 (kod: etiketsiz
  // satır "similar"), funding 4 (kod: 1 tarihi doğrulanmış program), feasibility 4 -> 66.25 -> 66
  assert.equal(score.score, 66);
  assert.equal(report.scoring?.version, 2);
  // Tablolar ajanlardan; aynı ad tek satır
  assert.equal(report.competitors.length, 1);
  assert.equal(report.competitors[0].price, null);
  assert.equal(report.grants[0].url, "https://example.com/g1", "adres yoksa kaynağın adresi");
  assert.equal(report.patents[0].patent_number, "US1234567B2");
});

test("geçersiz puan ajana, o da yoksa ön rapora düşer; hiçbiri yoksa hata", () => {
  const bad = modelOutput({ scores: [] });
  assert.throws(() => interpretFullOutput(bad, input()), /differentiation/);

  const preliminary: PreliminaryReport = {
    language: "tr",
    summary: "örnek",
    competitors: [],
    scores: SCORE_CRITERIA.map((criterion) => ({ criterion, value: 3, rationale: "örnek", source_ids: ["x1"] })),
    flags: [],
    recommendation: "accept",
    recommendation_rationale: "örnek",
    pivots: [],
    missing_agents: [],
    sources: [src("x1", "https://example.com/m1")],
    errors: [],
  };
  const { report } = interpretFullOutput(bad, input({ preliminary }));
  assert.equal(report.scores.find((s) => s.criterion === "market")?.value, 2, "ajan puanı");
  assert.deepEqual(
    report.scores.find((s) => s.criterion === "feasibility")?.source_ids,
    ["s1"],
    "ön rapor puanı, kaynağı adresle eşlendi",
  );
});

test("yönetici özeti boşsa rapor üretilemez", () => {
  const output = modelOutput();
  output.sections[0].paragraphs = ["Pazar %99 büyüyor [s1]."];
  assert.throws(() => interpretFullOutput(output, input()), /Yönetici özeti/);
});

test("runFullReportAgent modeli çağırır; prompt s-id'li kaynakları içerir", async () => {
  const prompts: string[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      prompts.push(JSON.stringify(options.prompt));
      return {
        content: [{ type: "text", text: JSON.stringify(modelOutput()) }],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
  const result = await runFullReportAgent(input(), { model });
  // Rapor 3 parçada üretilir; her parça sadece kendi bölümlerini ister
  assert.equal(prompts.length, FULL_PARTS.length);
  assert.match(prompts[0], /\[s1\]/);
  assert.match(prompts[0], /EVERY sentence must end/);
  assert.match(prompts[0], /executive_summary:/);
  assert.doesNotMatch(prompts[0], /risks:/);
  assert.doesNotMatch(prompts[0], /scores: exactly one entry/);
  assert.match(prompts[1], /scores: exactly one entry/);
  assert.match(prompts[2], /recommendations:/);
  // Girdi kısaltılmış: tam adres yerine alan adı
  assert.doesNotMatch(prompts[0], /https:\/\/example\.com\//);
  assert.match(prompts[0], /\(example\.com\)/);
  // Tüm bölümler ve puanlar parçalardan birleşti
  assert.equal(result.report.sections.length, SECTION_IDS.length);
  assert.equal(result.report.language, "tr");
});
