import { test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import { FullReportSchema, type AgentOutput, type FullReport, type IdeaDefinition, type Source } from "@sra/shared";
import {
  CANVAS_BOXES,
  SWOT_QUADRANTS,
  interpretStrategy,
  runStrategyAgent,
  strategyItems,
  type StrategyModelOutput,
} from "./strategy.ts";

// Kanvas ve SWOT testleri: sahte model, ağ yok. Tüm veriler ÖRNEKTİR.

const AT = "2026-11-17T10:00:00.000Z";
const src = (id: string, url = `https://example.com/${id}`): Source => ({
  id,
  url,
  title: `Örnek kaynak ${id}`,
  snippet: "örnek",
  accessed_at: AT,
});

const definition: IdeaDefinition = {
  title: "Örnek Kafe Atık Gıda Uygulaması",
  problem: "Kafeler gün sonunda yiyecek atıyor",
  target_customer: "Bağımsız kafeler",
  solution: "Gün sonu ürünlerini indirimli satan uygulama",
  value_proposition: "Daha az israf",
  sector: "Gıda teknolojisi",
  geography: "İzmir",
  revenue_model: "Komisyon",
  stage: "idea",
  keywords_tr: ["gıda israfı"],
  keywords_en: ["food waste"],
};

const outputs: AgentOutput[] = [
  {
    agent: "market",
    mode: "deep",
    status: "ok",
    findings: [{ claim: "Örnek pazar 12,5 milyar TL", source_ids: ["m1"] }],
    score: { criterion: "market", value: 3, rationale: "Örnek gerekçe", source_ids: ["m1"] },
    sources: [src("m1", "https://example.com/s1")],
    confidence: "medium",
    cost_usd: 0,
    errors: [],
  },
];

const criteria = ["market", "competition", "differentiation", "patent_risk", "funding", "feasibility"] as const;
const sentence = (text: string, ids: string[] = ["s1"]) => ({ text, source_ids: ids, flag: null });

function report(): FullReport {
  return report0();
}

function report0(): FullReport {
  return FullReportSchema.parse({
    language: "tr",
    sections: [
      { id: "executive_summary", paragraphs: [[sentence("Örnek özet.")]] },
      { id: "market", paragraphs: [[sentence("Örnek pazar 12,5 milyar TL.")]] },
    ],
    competitors: [],
    grants: [],
    patents: [],
    scores: criteria.map((criterion) => ({ criterion, value: 3, rationale: "Örnek.", source_ids: ["s1"] })),
    source_check: { sentences: 2, flagged: 0, unsourced_number: 0, unknown_source: 0 },
    missing_agents: [],
    sources: [src("s1"), src("s2")],
    errors: [],
  });
}

const checker = () => ({ known: new Set(["s1", "s2"]), corpus: "Örnek pazar 12,5 milyar TL", dropped: 0 });

function strategyOutput(): StrategyModelOutput {
  const items = (prefix: string) => [
    { text: `${prefix} bir [s1].`, assumption: false },
    { text: `${prefix} iki.`, assumption: false },
    { text: `${prefix} üç.`, assumption: true },
  ];
  return {
    canvas: Object.fromEntries(CANVAS_BOXES.map((id) => [id, items(`Örnek ${id}`)])) as StrategyModelOutput["canvas"],
    swot: Object.fromEntries(SWOT_QUADRANTS.map((id) => [id, items(`Örnek ${id}`)])) as StrategyModelOutput["swot"],
  };
}

test("kanvas maddeleri: kaynaksız rakam atılır, kaynaksız madde varsayım olur", () => {
  const c = checker();
  const items = strategyItems(
    [
      { text: "Pazar 12,5 milyar TL [s1].", assumption: false },
      { text: "Pazar 99 milyar TL [s1].", assumption: false },
      { text: "Kafelerin 40'ı ilgileniyor.", assumption: false },
      { text: "Kafeler israftan şikâyetçi.", assumption: false },
      { text: "kafeler israftan şikâyetçi", assumption: false },
      { text: "Rakip yok [s1] [assumption].", assumption: false },
      { text: "Beşinci madde. [idea]", assumption: false },
    ],
    c,
    4,
  );
  assert.deepEqual(
    items.map((i) => [i.text, i.source_ids, i.assumption]),
    [
      ["Pazar 12,5 milyar TL.", ["s1"], false],
      ["Kafeler israftan şikâyetçi.", [], true],
      ["Rakip yok.", ["s1"], true],
      ["Beşinci madde.", [], true],
    ],
  );
  assert.equal(c.dropped, 2);
});

test("kanvas 9 kutu ve SWOT 4 çeyrek; az dolu bölüm gösterilmez", () => {
  const full = interpretStrategy(strategyOutput(), checker());
  assert.deepEqual(Object.keys(full.canvas ?? {}), CANVAS_BOXES);
  assert.deepEqual(Object.keys(full.swot ?? {}), SWOT_QUADRANTS);
  assert.equal(full.canvas?.problem.length, 3);
  assert.deepEqual(full.canvas?.problem[0].source_ids, ["s1"]);

  const sparse = strategyOutput();
  for (const id of CANVAS_BOXES.slice(0, 5)) sparse.canvas[id] = [];
  for (const id of SWOT_QUADRANTS.slice(0, 3)) sparse.swot[id] = [];
  const result = interpretStrategy(sparse, checker());
  assert.equal(result.canvas, undefined);
  assert.equal(result.swot, undefined);
});

function mockModel(respond: () => unknown) {
  const prompts: string[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      prompts.push(JSON.stringify(options.prompt));
      return {
        content: [{ type: "text", text: JSON.stringify(respond()) }],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
  return { model, prompts };
}

test("runStrategyAgent tek çağrıyla iki bölümü ekler, kaynak kontrolü yeniden sayılır", async () => {
  const { model, prompts } = mockModel(strategyOutput);
  const original = report();
  const { report: extended, errors } = await runStrategyAgent({ definition, outputs, report: original, locale: "tr" }, { model });
  assert.equal(prompts.length, 1);
  assert.match(prompts[0], /<market_findings>/);
  assert.match(prompts[0], /12,5 milyar TL \[s1\]/);
  assert.deepEqual(errors, []);
  assert.equal(FullReportSchema.safeParse(extended).success, true);
  assert.ok(extended.canvas && extended.swot);
  assert.equal(extended.source_check.sentences, 2 + 9 * 3 + 4 * 3);
  assert.equal(original.canvas, undefined);
});

test("runStrategyAgent: üretilemezse rapor onsuz ve geçerli döner, eski bölüm korunur", async () => {
  const { model } = mockModel(() => ({ bozuk: true }));
  const result = await runStrategyAgent({ definition, outputs, report: report(), locale: "en" }, { model });
  assert.equal(result.report.canvas, undefined);
  assert.ok(result.errors.includes("The business model canvas and SWOT could not be produced."));
  assert.equal(FullReportSchema.safeParse(result.report).success, true);

  const withOld = (await runStrategyAgent({ definition, outputs, report: report(), locale: "tr" }, { model: mockModel(strategyOutput).model })).report;
  const kept = await runStrategyAgent({ definition, outputs, report: withOld, locale: "tr" }, { model });
  assert.deepEqual(kept.report.canvas, withOld.canvas);
});

test("runStrategyAgent: 3'ten az maddeli kutu için bir ek çağrı yapar ve maddeleri ekler", async () => {
  let call = 0;
  const { model, prompts } = mockModel(() => {
    call++;
    const output = strategyOutput();
    if (call === 1) {
      // Kaynaksız rakamlı madde atılır: problem kutusunda 1 madde kalır
      output.canvas.problem = [
        { text: "Örnek problem bir [s1].", assumption: false },
        { text: "Kafelerin 40'ı ilgileniyor.", assumption: true },
      ];
      return output;
    }
    output.canvas.problem = [
      { text: "Örnek problem bir.", assumption: true },
      { text: "Bağımsız kafeler gün sonu ürünlerini satamıyor.", assumption: true },
      { text: "Kafeler israf maliyetini takip etmiyor.", assumption: true },
    ];
    return output;
  });
  const { report, errors } = await runStrategyAgent({ definition, outputs, report: report0(), locale: "tr" }, { model });
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /<too_few_items>/);
  assert.match(prompts[1], /problem \(needs 2 more\)/);
  assert.deepEqual(
    report.canvas?.problem.map((i) => [i.text, i.assumption]),
    [
      ["Örnek problem bir.", false],
      ["Bağımsız kafeler gün sonu ürünlerini satamıyor.", true],
      ["Kafeler israf maliyetini takip etmiyor.", true],
    ],
  );
  // Diğer kutular ve SWOT ilk yanıttan kalır
  assert.equal(report.canvas?.solution.length, 3);
  assert.ok(errors.every((e) => !/3'ten az/.test(e)));
});

test("ek çağrıdan sonra da eksik kutu varsa not yazılır", async () => {
  const { model } = mockModel(() => {
    const output = strategyOutput();
    output.canvas.channels = [{ text: "Örnek kanal.", assumption: true }];
    return output;
  });
  const { report, errors } = await runStrategyAgent({ definition, outputs, report: report0(), locale: "tr" }, { model });
  assert.equal(report.canvas?.channels.length, 1);
  assert.ok(errors.includes("Kanvasın 1 kutusunda 3'ten az madde var."));
});
