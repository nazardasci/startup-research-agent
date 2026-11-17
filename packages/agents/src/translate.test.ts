import { test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import type { FullReport } from "@sra/shared";
import {
  batchItems,
  citationTokens,
  isFaithfulTranslation,
  numberTokens,
  translateFullReport,
  translateTexts,
} from "./translate.ts";

// Çeviri testleri: sahte model, ağ yok. Tüm veriler ÖRNEKTİR.

/** Sahte model: istenen öğeleri verilen sözlükle "çevirir" */
function fakeTranslator(dictionary: Record<string, string>) {
  const prompts: string[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      prompts.push(JSON.stringify(options.prompt));
      const user = options.prompt.find((m) => m.role === "user");
      const part = user && Array.isArray(user.content) ? user.content.find((p) => p.type === "text") : undefined;
      const text = part && "text" in part ? part.text : "";
      const json = JSON.parse(text.slice(text.indexOf("\n") + 1)) as { id: string; text: string }[];
      const items = json.map((i) => ({ id: i.id, text: dictionary[i.text] ?? i.text }));
      return {
        content: [{ type: "text", text: JSON.stringify({ items }) }],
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

test("numberTokens ayraçlardan bağımsız; citationTokens etiketleri ayırır", () => {
  assert.deepEqual(numberTokens("USD 21.7 billion in 2035"), ["2035", "217"]);
  assert.deepEqual(numberTokens("2035'te 21,7 milyar USD"), ["2035", "217"]);
  assert.deepEqual(citationTokens("Metin [s3, s7] ve [s1]."), ["s1", "s3", "s7"]);
});

test("isFaithfulTranslation: sayı ya da etiket değişirse reddeder", () => {
  assert.ok(isFaithfulTranslation("Market grows 12% [s1]", "Pazar %12 büyüyor [s1]"));
  assert.ok(!isFaithfulTranslation("Market grows 12% [s1]", "Pazar %13 büyüyor [s1]"));
  assert.ok(!isFaithfulTranslation("Market grows 12% [s1]", "Pazar %12 büyüyor"));
  assert.ok(!isFaithfulTranslation("Market grows", "  "));
});

test("batchItems metinleri karakter sınırına göre böler", () => {
  const items = [
    { id: "a", text: "x".repeat(60) },
    { id: "b", text: "x".repeat(60) },
    { id: "c", text: "x".repeat(10) },
  ];
  assert.deepEqual(
    batchItems(items, 100).map((b) => b.map((i) => i.id)),
    [["a"], ["b", "c"]],
  );
});

test("translateTexts: kurala uymayan çeviri orijinal kalır (kept)", async () => {
  const { model } = fakeTranslator({
    "Students want cheaper books.": "Öğrenciler daha ucuz kitap istiyor.",
    "Prices start at 250 TL.": "Fiyatlar 300 TL'den başlıyor.", // sayı değişti: reddedilir
  });
  const { texts, kept } = await translateTexts(
    [
      { id: "t1", text: "Students want cheaper books." },
      { id: "t2", text: "Prices start at 250 TL." },
    ],
    "tr",
    { model },
  );
  assert.equal(texts.get("t1"), "Öğrenciler daha ucuz kitap istiyor.");
  assert.equal(texts.has("t2"), false);
  assert.equal(kept, 1);
});

const AT = "2026-11-15T10:00:00.000Z";
const sampleFull = (): FullReport =>
  ({
    language: "en",
    sections: [
      {
        id: "executive_summary",
        paragraphs: [[{ text: "Students want cheaper books.", source_ids: ["s1"], flag: null }]],
      },
    ],
    competitors: [
      {
        name: "Örnek Rakip",
        url: "https://example.com/r",
        product: "Marketplace",
        price: null,
        pricing_model: null,
        difference: null,
        source_id: "s1",
      },
    ],
    grants: [],
    patents: [],
    scores: [],
    source_check: { sentences: 1, flagged: 0, unsourced_number: 0, unknown_source: 0 },
    missing_agents: [],
    sources: [{ id: "s1", url: "https://example.com/a", title: "Örnek kaynak", snippet: "örnek", accessed_at: AT }],
    errors: [],
  }) as FullReport;

test("translateFullReport: metinler çevrilir; ad, adres, kaynak ve id'ler aynen kalır", async () => {
  const { model, prompts } = fakeTranslator({
    "Students want cheaper books.": "Öğrenciler daha ucuz kitap istiyor.",
    Marketplace: "Pazaryeri",
  });
  const original = sampleFull();
  const { report, translated, kept } = await translateFullReport(original, "tr", { model });
  assert.equal(report.language, "tr");
  assert.equal(report.sections[0].paragraphs[0][0].text, "Öğrenciler daha ucuz kitap istiyor.");
  assert.deepEqual(report.sections[0].paragraphs[0][0].source_ids, ["s1"]);
  assert.equal(report.competitors[0].product, "Pazaryeri");
  assert.equal(report.competitors[0].name, "Örnek Rakip");
  assert.deepEqual(report.sources, original.sources);
  assert.equal(translated, 2);
  assert.equal(kept, 0);
  // Orijinal değişmez; ad ve adresler modele gönderilmez
  assert.equal(original.language, "en");
  assert.doesNotMatch(prompts.join(" "), /example\.com|Örnek Rakip/);
});

test("translateFullReport: yol haritası ve iletişim metinleri çevrilir; adlar, adresler ve arama kelimeleri kalır", async () => {
  const s = (text: string) => ({ text, source_ids: ["s1"], flag: null });
  const phase = (id: "mvp" | "pilot" | "growth") => ({
    id,
    goal: [s("Validate demand.")],
    tasks: [s("Interview cafés.")],
    success_metrics: [s("20 interviews")],
    team: ["Founder"],
    risks: [s("Low demand.")],
    budget: [],
    grants: [],
  });
  const original = {
    language: "en",
    sections: [{ id: "executive_summary", paragraphs: [[s("Summary.")]] }],
    competitors: [],
    grants: [],
    patents: [],
    scores: [],
    source_check: { sentences: 1, flagged: 0, unsourced_number: 0, unknown_source: 0 },
    missing_agents: [],
    sources: [],
    errors: [],
    roadmap: { phases: [phase("mvp"), phase("pilot"), phase("growth")], mvp_features: [s("Listing.")], deferred: [] },
    contacts: {
      institutions: [
        { name: "Example Technopark", type: "technopark", url: "https://example.com", why: [s("Offers offices.")], phase: "pilot", source_id: "s1" },
      ],
      roles: [
        {
          role: "Café owner",
          why: "Main customer.",
          phase: "mvp",
          search_keywords: "kafe sahibi",
          linkedin_url: "https://www.linkedin.com/search/results/people/?keywords=kafe%20sahibi",
        },
      ],
      interview_questions: ["How do you handle leftovers?"],
      first_message: "Hello [Name], could we talk?",
    },
    canvas: { problem: [{ ...s("Cafés throw food away."), assumption: false }] },
    swot: { threats: [{ ...s("Big apps may copy it."), assumption: true }] },
  } as unknown as FullReport;
  const { model } = fakeTranslator({
    "Validate demand.": "Talebi doğrula.",
    "20 interviews": "20 görüşme",
    Founder: "Kurucu",
    "Offers offices.": "Ofis sağlıyor.",
    "Café owner": "Kafe sahibi",
    "How do you handle leftovers?": "Artan ürünleri ne yapıyorsunuz?",
    "Hello [Name], could we talk?": "Merhaba [Ad], görüşebilir miyiz?",
    "Cafés throw food away.": "Kafeler yiyecek atıyor.",
    "Big apps may copy it.": "Büyük uygulamalar kopyalayabilir.",
  });
  const { report } = await translateFullReport(original, "tr", { model });
  const mvp = report.roadmap!.phases[0];
  assert.equal(mvp.goal[0].text, "Talebi doğrula.");
  assert.equal(mvp.success_metrics[0].text, "20 görüşme");
  assert.deepEqual(mvp.team, ["Kurucu"]);
  const contacts = report.contacts!;
  assert.equal(contacts.institutions[0].name, "Example Technopark");
  assert.equal(contacts.institutions[0].why[0].text, "Ofis sağlıyor.");
  assert.equal(contacts.roles[0].role, "Kafe sahibi");
  assert.equal(contacts.roles[0].search_keywords, "kafe sahibi");
  assert.equal(contacts.roles[0].linkedin_url, original.contacts!.roles[0].linkedin_url);
  assert.equal(contacts.interview_questions[0], "Artan ürünleri ne yapıyorsunuz?");
  assert.equal(contacts.first_message, "Merhaba [Ad], görüşebilir miyiz?");
  assert.equal(report.canvas!.problem[0].text, "Kafeler yiyecek atıyor.");
  assert.equal(report.swot!.threats[0].text, "Büyük uygulamalar kopyalayabilir.");
  assert.equal(report.swot!.threats[0].assumption, true);
  // Orijinal değişmez
  assert.equal(original.roadmap!.phases[0].goal[0].text, "Validate demand.");
});
