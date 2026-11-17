import { test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import { FullReportSchema, type AgentOutput, type FullReport, type IdeaDefinition, type Source } from "@sra/shared";
import {
  contactQueries,
  interpretContacts,
  interpretRoadmap,
  linkedinSearchUrl,
  numberContactSources,
  runPlanAgent,
  type ContactsModelOutput,
  type RoadmapModelOutput,
} from "./plan.ts";
import type { SearchFn } from "./scan/run.ts";

// Uygulama planı ve iletişim testleri: sahte model ve sahte arama, ağ yok.
// Tüm veriler ÖRNEKTİR.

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
    findings: [
      { claim: "Örnek pazar 12,5 milyar TL", source_ids: ["m1"] },
      { claim: "Örnek yazılım lisansı aylık 500 TL", source_ids: ["m1"] },
    ],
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
  return FullReportSchema.parse({
    language: "tr",
    sections: [
      { id: "executive_summary", paragraphs: [[sentence("Örnek özet.")]] },
      { id: "risks", paragraphs: [[sentence("Örnek risk.")]] },
    ],
    competitors: [],
    grants: [
      {
        program: "Örnek Destek Programı",
        url: "https://example.com/destek",
        amount: null,
        deadline: "31 Aralık 2026",
        deadline_verified: true,
        source_id: "s2",
      },
    ],
    patents: [],
    scores: criteria.map((criterion) => ({ criterion, value: 3, rationale: "Örnek.", source_ids: ["s1"] })),
    source_check: { sentences: 2, flagged: 0, unsourced_number: 0, unknown_source: 0 },
    missing_agents: [],
    sources: [src("s1"), src("s2")],
    errors: [],
  });
}

const checker = () => ({ known: new Set(["s1", "s2"]), corpus: "Örnek yazılım lisansı aylık 500 TL\n12,5 milyar TL", dropped: 0 });

function roadmapOutput(): RoadmapModelOutput {
  const phase = (id: string) => ({
    id,
    goal: "Örnek hedef.",
    tasks: ["Örnek görev bir.", "Örnek görev iki.", "Pazar 99 milyar TL [s1]."],
    success_metrics: ["20 kafe ile görüşme", "50 aktif kullanıcı", "10.000 TL gelir"],
    team: ["Kurucu", "Yazılımcı [s1]"],
    risks: ["Örnek risk [s1]."],
    budget: id === "mvp" ? ["Yazılım lisansı aylık 500 TL [s1].", "Sunucu aylık 300 TL."] : [],
    grants: id === "pilot" ? ["örnek destek programı", "Olmayan Program"] : [],
  });
  return {
    // Model sırayı karıştırsa da aşamalar mvp, pilot, growth sırasında olmalı
    phases: ["growth", "mvp", "pilot"].map(phase),
    mvp_features: ["Örnek özellik."],
    deferred: ["Ertelenen örnek özellik."],
  };
}

test("yol haritası: sıra, sayı kuralları, kaynaklı bütçe ve hibe eşleme", () => {
  const c = checker();
  const roadmap = interpretRoadmap(roadmapOutput(), report(), c);
  assert.deepEqual(
    roadmap.phases.map((p) => p.id),
    ["mvp", "pilot", "growth"],
  );
  const mvp = roadmap.phases[0];
  // Bulgularda olmayan sayı içeren görev atılır
  assert.deepEqual(
    mvp.tasks.map((t) => t.text),
    ["Örnek görev bir.", "Örnek görev iki."],
  );
  // Başarı ölçütünde hedef sayı serbest (işaretlenmez), para birimi atılır
  assert.deepEqual(
    mvp.success_metrics.map((m) => [m.text, m.flag]),
    [
      ["20 kafe ile görüşme", null],
      ["50 aktif kullanıcı", null],
    ],
  );
  // Bütçe: sadece kaynaklı ve sayısı bulgularda olan cümle
  assert.deepEqual(
    mvp.budget.map((b) => [b.text, b.source_ids]),
    [["Yazılım lisansı aylık 500 TL.", ["s1"]]],
  );
  assert.deepEqual(roadmap.phases[1].budget, []);
  // Hibe adı rapordaki adla eşlenir; olmayan program atılır
  assert.deepEqual(roadmap.phases[1].grants, ["Örnek Destek Programı"]);
  assert.deepEqual(mvp.team, ["Kurucu", "Yazılımcı"]);
  assert.ok(c.dropped >= 6);
});

test("yol haritasında hiç görev yoksa hata", () => {
  const output = roadmapOutput();
  output.phases.forEach((p) => (p.tasks = []));
  assert.throws(() => interpretRoadmap(output, report(), checker()), /görev yok/);
});

test("kurum aramaları Türkiye, KOSGEB ve sektör anahtar kelimesini içerir", () => {
  const queries = contactQueries(definition);
  assert.equal(queries.length, 6);
  assert.ok(queries.every((q) => q.length <= 160));
  assert.ok(queries.some((q) => /KOSGEB İzmir Türkiye il müdürlüğü/.test(q)));
  assert.ok(queries.some((q) => /teknopark/.test(q) && /gıda israfı/.test(q)));
});

test("LinkedIn bağlantısı sadece arama adresi, anahtar kelime kodlanır", () => {
  assert.equal(
    linkedinSearchUrl("bağımsız kafe sahibi"),
    "https://www.linkedin.com/search/results/people/?keywords=ba%C4%9F%C4%B1ms%C4%B1z%20kafe%20sahibi",
  );
});

const results = [src("s3", "https://teknopark.example.com"), src("s4", "https://www.linkedin.com/company/ornek")];

function contactsOutput(): ContactsModelOutput {
  return {
    institutions: [
      { name: "Örnek Teknopark", type: "technopark", source_id: "s3", why: "Gıda girişimlerine ofis veriyor.", phase: "pilot" },
      { name: "örnek teknopark", type: "technopark", source_id: "s3", why: "Tekrar.", phase: "pilot" },
      { name: "Sosyal Ağ Sayfası", type: "association", source_id: "s4", why: "Örnek.", phase: "mvp" },
      { name: "Bilinmeyen", type: "incubator", source_id: "s99", why: "Örnek.", phase: "mvp" },
    ],
    roles: [
      { role: "Bağımsız kafe sahibi", why: "Asıl müşteri.", phase: "mvp", search_keywords: "kafe sahibi" },
      { role: "Profil", why: "Örnek.", phase: "mvp", search_keywords: "linkedin.com/in/ornek-kisi" },
      { role: "Gıda bankacılığı derneği yöneticisi", why: "Örnek.", phase: "bilinmeyen", search_keywords: "gıda bankası yönetici" },
    ],
    interview_questions: ["Soru 1?", "Soru 2?", "Soru 3?", "Soru 4?", "Soru 5?", "Soru 6?"],
    first_message: "Merhaba [Ad], [girişimin] için 15 dakikalık görüşme rica ediyorum.",
  };
}

test("iletişim: resmi site dışı ve bilinmeyen kaynak atılır, kişi profili kabul edilmez", () => {
  const { contacts, used } = interpretContacts(contactsOutput(), results, checker());
  assert.deepEqual(
    contacts.institutions.map((i) => [i.name, i.type, i.url, i.phase, i.source_id]),
    [["Örnek Teknopark", "technopark", "https://teknopark.example.com", "pilot", "s3"]],
  );
  assert.deepEqual(contacts.institutions[0].why[0].source_ids, ["s3"]);
  assert.deepEqual(
    used.map((s) => s.id),
    ["s3"],
  );
  assert.deepEqual(
    contacts.roles.map((r) => [r.role, r.phase, r.linkedin_url]),
    [
      ["Bağımsız kafe sahibi", "mvp", "https://www.linkedin.com/search/results/people/?keywords=kafe%20sahibi"],
      [
        "Gıda bankacılığı derneği yöneticisi",
        "mvp",
        "https://www.linkedin.com/search/results/people/?keywords=g%C4%B1da%20bankas%C4%B1%20y%C3%B6netici",
      ],
    ],
  );
  assert.equal(contacts.interview_questions.length, 5);
  assert.match(contacts.first_message, /\[Ad\]/);
});

test("arama sonuçları raporun kaynak numaralarının devamıyla numaralanır", () => {
  const numbered = numberContactSources(
    [src("c1", "https://a.example.com"), src("c1", "https://example.com/s1"), src("c2", "https://a.example.com")],
    report().sources,
  );
  assert.deepEqual(
    numbered.map((s) => s.id),
    ["s3", "s1"],
  );
});

function mockModel(respond: (prompt: string) => unknown) {
  const prompts: string[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      const prompt = JSON.stringify(options.prompt);
      prompts.push(prompt);
      return {
        content: [{ type: "text", text: JSON.stringify(respond(prompt)) }],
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

const search: SearchFn = async (query) =>
  /teknopark/.test(query)
    ? [src("c1", "https://teknopark.example.com"), src("c2", "https://example.com/s1")]
    : [src("c1", "https://www.linkedin.com/company/ornek")];

test("runPlanAgent iki bölümü ekler; yeni kaynaklar s-id'leriyle kaynakçaya girer", async () => {
  const { model, prompts } = mockModel((prompt) => {
    if (prompt.includes("<search_results>")) {
      const output = contactsOutput();
      output.institutions[0].why = "Gıda girişimlerine ofis veriyor [s3].";
      return output;
    }
    return roadmapOutput();
  });
  const original = report();
  const result = await runPlanAgent({ definition, outputs, report: original, locale: "tr" }, { model, search });

  assert.equal(prompts.length, 2);
  assert.match(prompts[0], /<cost_findings>/);
  assert.match(prompts[0], /aylık 500 TL/);
  assert.match(prompts[1], /\[s3\] Örnek kaynak c1 \(teknopark\.example\.com\)/);
  assert.equal(result.searches, 6);

  const { report: extended } = result;
  assert.equal(FullReportSchema.safeParse(extended).success, true);
  assert.equal(extended.roadmap?.phases.length, 3);
  assert.equal(extended.contacts?.institutions.length, 1);
  assert.equal(extended.contacts?.institutions[0].source_id, "s3");
  // Kullanılmayan arama sonucu kaynakçaya girmez
  assert.deepEqual(
    extended.sources.map((s) => s.url),
    ["https://example.com/s1", "https://example.com/s2", "https://teknopark.example.com"],
  );
  // Kaynak kontrolü ek bölümleri de sayar; 5'ten az kurum notu yazılır
  assert.ok(extended.source_check.sentences > original.source_check.sentences);
  assert.ok(extended.errors.some((e) => /sadece 1 kurum/.test(e)));
  // Orijinal rapor değişmez
  assert.equal(original.roadmap, undefined);
});

test("runPlanAgent: bölüm üretilemezse rapor onsuz ve geçerli döner", async () => {
  const { model } = mockModel((prompt) => (prompt.includes("<search_results>") ? { bozuk: true } : roadmapOutput()));
  const result = await runPlanAgent({ definition, outputs, report: report(), locale: "tr" }, { model, search });
  assert.ok(result.report.roadmap);
  assert.equal(result.report.contacts, undefined);
  assert.ok(result.errors.includes("İletişim bölümü üretilemedi."));
  assert.equal(FullReportSchema.safeParse(result.report).success, true);

  const noSearch = await runPlanAgent({ definition, outputs, report: report(), locale: "en" }, { model });
  assert.equal(noSearch.report.contacts, undefined);
  assert.equal(noSearch.searches, 0);
  assert.ok(noSearch.errors.includes("The contacts section could not be produced."));
});
