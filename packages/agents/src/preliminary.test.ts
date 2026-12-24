import { test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import type { AgentName, AgentOutput, Criterion, IdeaDefinition } from "@sra/shared";
import {
  interpretPreliminaryOutput,
  runPreliminaryAgent,
  type PreliminaryInput,
  type PreliminaryModelOutput,
} from "./preliminary.ts";
import { SCORE_CRITERIA, SCORE_WEIGHTS } from "./score.ts";

// Ana ajan testleri: sahte model (ağ yok). Fikir, ajan çıktıları ve model
// çıktıları ÖRNEK VERİDİR.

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
const src = (id: string) => ({ id, url: `https://example.com/${id}`, title: `Örnek ${id}`, snippet: "örnek", accessed_at: AT });

const CRITERION: Record<AgentName, Criterion> = {
  market: "market",
  competitors: "competition",
  patents: "patent_risk",
  grants: "funding",
};

function agentOutput(agent: AgentName, over: Partial<AgentOutput> = {}): AgentOutput {
  const id = `${agent[0]}1`;
  return {
    agent,
    mode: "scan",
    status: "ok",
    findings: [{ claim: agent === "market" ? "Örnek pazar 12,5 milyar USD" : `Örnek ${agent} bulgusu`, source_ids: [id] }],
    ...(agent === "competitors"
      ? {
          table: [
            { name: "Örnek Rakip A", url: "https://rakip-a.example.com", source_id: id },
            { name: "Örnek Rakip B", url: null, source_id: id },
          ],
        }
      : {}),
    score: { criterion: CRITERION[agent], value: 2, rationale: `Ajan gerekçesi (${agent})`, source_ids: [id] },
    sources: [src(id)],
    confidence: "medium",
    cost_usd: 0.01,
    errors: [],
    ...over,
  };
}

const input = (over: Partial<PreliminaryInput> = {}): PreliminaryInput => ({
  definition,
  outputs: (["market", "competitors", "patents", "grants"] as const).map((a) => agentOutput(a)),
  missing: [],
  locale: "tr",
  ...over,
});

const IDS: Record<Criterion, string> = {
  market: "m1",
  competition: "c1",
  differentiation: "c1",
  patent_risk: "p1",
  funding: "g1",
  feasibility: "m1",
};

function modelOutput(over: Partial<PreliminaryModelOutput> = {}): PreliminaryModelOutput {
  return {
    summary: "Pazar 12,5 milyar USD büyüklüğünde. Rakipler güçlü.",
    competitors: [{ name: "örnek rakip b", source_id: "c1" }, { name: "Uydurma Rakip", source_id: "c1" }],
    scores: SCORE_CRITERIA.map((criterion) => ({
      criterion,
      value: 4,
      rationale: `Örnek ${criterion} gerekçesi.`,
      source_ids: [IDS[criterion]],
    })),
    flags: ["saturated_market", "bilinmeyen"],
    recommendation: "improve",
    recommendation_rationale: "Fikir umut verici ama farklılaşma zayıf.",
    pivots: ["Kampüs dışı teslim ekleyin.", "Kampüs dışı teslim ekleyin.", "Dijital kitaplara odaklanın."],
    ...over,
  };
}

test("geçerli çıktı: puan kodla hesaplanır, rakipler tablodan, bayraklar süzülür", () => {
  const { report, score, errors } = interpretPreliminaryOutput(modelOutput(), input());
  // Puanlama sürüm 2 (docs/scoring.md). Model hepsine 4 dedi ama:
  //   market 3 (üst sınır: example.com D sınıfı), competition 4 (kod: doğrudan rakip yok),
  //   differentiation 4, patent_risk 5 (kod: patent yok), funding 1 (kod: program yok),
  //   feasibility 4 (ekip yok: üst sınır 4, model zaten 4)
  //   = .2×50 + .15×75 + .15×75 + .15×100 + .1×0 + .25×75 = 66.25 -> 66
  assert.equal(score.score, 66);
  assert.equal(score.band, "medium");
  assert.deepEqual(report.scoring, { version: 2, weights: SCORE_WEIGHTS });
  assert.equal(report.scores.length, 6);
  // "Uydurma Rakip" tabloda yok; B'nin adresi yok -> kaynağın adresi
  assert.deepEqual(report.competitors, [{ name: "Örnek Rakip B", url: "https://example.com/c1", source_id: "c1" }]);
  // competitors_unverified: kodun bayrağı (rakip bulunamadı, doğrulanmalı)
  assert.deepEqual(report.flags, ["saturated_market", "competitors_unverified"]);
  assert.deepEqual(report.pivots, ["Kampüs dışı teslim ekleyin.", "Dijital kitaplara odaklanın."]);
  assert.equal(report.recommendation, "improve");
  assert.deepEqual(new Set(report.sources.map((s) => s.id)), new Set(["m1", "c1", "p1", "g1"]));
  assert.deepEqual(errors, []);
});

test("bulgularda olmayan sayı içeren cümle atılır", () => {
  const { report, errors } = interpretPreliminaryOutput(
    modelOutput({ summary: "Pazar 12,5 milyar USD. Pazar yılda %40 büyüyor." }),
    input(),
  );
  assert.equal(report.summary, "Pazar 12,5 milyar USD.");
  assert.match(errors.join(" "), /1 cümle atıldı/);
});

test("geçersiz puan tarama ajanının puanına düşer; ajansız kriter geçersizse hata", () => {
  const scores = modelOutput().scores.map((s) =>
    s.criterion === "market" ? { ...s, source_ids: ["yok"] } : s.criterion === "funding" ? { ...s, value: 9 } : s,
  );
  const { report } = interpretPreliminaryOutput(modelOutput({ scores }), input());
  const market = report.scores.find((s) => s.criterion === "market")!;
  assert.equal(market.value, 2);
  assert.equal(market.rationale, "Ajan gerekçesi (market)");
  // Fon KOD hesaplı: modelin 9'u yok sayılır; hibe tablosu yok -> 1
  assert.equal(report.scores.find((s) => s.criterion === "funding")!.value, 1);

  const noDiff = modelOutput().scores.filter((s) => s.criterion !== "differentiation");
  assert.throws(() => interpretPreliminaryOutput(modelOutput({ scores: noDiff }), input()), /differentiation/);
});

test("eksik ajan: low_evidence bayrağı; o ajanın kriteri geçersizse rapor üretilemez", () => {
  const outputs = input().outputs.filter((o) => o.agent !== "patents");
  const scores = modelOutput().scores.map((s) => (s.criterion === "patent_risk" ? { ...s, source_ids: ["p1"] } : s));
  assert.throws(
    () => interpretPreliminaryOutput(modelOutput({ scores }), input({ outputs, missing: ["patents"] })),
    /patent_risk/,
  );
  const ok = modelOutput().scores.map((s) => (s.criterion === "patent_risk" ? { ...s, source_ids: ["m1"] } : s));
  const { report } = interpretPreliminaryOutput(modelOutput({ scores: ok, flags: [] }), input({ outputs, missing: ["patents"] }));
  assert.deepEqual(report.flags, ["low_evidence", "competitors_unverified"]);
  assert.deepEqual(report.missing_agents, ["patents"]);
  // Patent ajanı yok: kod hesaplayamadı, modelin önerisi kullanıldı (not düşüldü)
  assert.ok(report.errors.some((e) => /patent_risk.*modelin önerisi/.test(e)));
});

test("geçersiz öneri 'improve' olur; model seçmezse rakipler tablodan alınır", () => {
  const { report, errors } = interpretPreliminaryOutput(modelOutput({ recommendation: "belki", competitors: [] }), input());
  assert.equal(report.recommendation, "improve");
  assert.equal(report.competitors.length, 2);
  assert.equal(report.competitors[0].url, "https://rakip-a.example.com");
  assert.equal(errors.length, 2);
});

test("runPreliminaryAgent modeli çağırır ve çıktıyı yorumlar", async () => {
  let prompt = "";
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      prompt = JSON.stringify(options.prompt);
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
  const { score } = await runPreliminaryAgent(input({ locale: "en" }), { model });
  assert.equal(score.score, 66); // ayrıntı: "geçerli çıktı" testi
  assert.match(prompt, /Örnek Rakip A/);
  // Kod hesaplı kriterler modelden istenmez; kaynak sınıfları prompt'ta
  assert.match(prompt, /competition, patent_risk and funding are computed by code/);
  // Kaynak türü okunur adla verilir; sınıf harfi ve "tier" prompt'ta yok
  assert.match(prompt, /\(non-official source\)/);
  assert.doesNotMatch(prompt, /\(tier [A-D]\)/);
  assert.match(prompt, /English/);
  await assert.rejects(runPreliminaryAgent(input({ outputs: [] }), { model }), /ajan çıktısı yok/);
});

test("rekabet: pazar ajanının provider_count bulgusundaki '200+ firma' -> rekabet 1; gerekçe bunu söyler (ÖRNEK)", () => {
  const market = agentOutput("market", {
    findings: [{ claim: "Türkiye'de 200+ firma ikinci el kitap satıyor", value: 200, source_ids: ["m1"], provider_count: true }],
  });
  const outputs = [market, ...input().outputs.filter((o) => o.agent !== "market")];
  const { report } = interpretPreliminaryOutput(modelOutput(), input({ outputs }));
  const competition = report.scores.find((s) => s.criterion === "competition")!;
  assert.equal(competition.value, 1);
  assert.match(competition.rationale, /pazar bulgusunda kaynakta 200 sağlayıcı geçiyor/);
  assert.ok(competition.source_ids.includes("m1"));
  assert.ok(!report.flags.includes("competitors_unverified"));
});

test("rapor metninde iç terim yazılmaz: 'tier A' okunur adla değişir, not düşülür", () => {
  const { report, errors } = interpretPreliminaryOutput(
    modelOutput({
      summary: "Pazar 12,5 milyar USD (tier A kaynak). Rakipler güçlü.",
      recommendation_rationale: "Tier C haberlerine dayanan büyüme verisi doğrulanmalı.",
    }),
    input(),
  );
  assert.equal(report.summary, "Pazar 12,5 milyar USD (resmî kaynak). Rakipler güçlü.");
  assert.equal(report.recommendation_rationale, "Haberlerine dayanan büyüme verisi doğrulanmalı.");
  assert.ok(errors.some((e) => /iç kaynak sınıfı terimi/.test(e)));
});
