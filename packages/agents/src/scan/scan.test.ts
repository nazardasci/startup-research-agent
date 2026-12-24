import { test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import type { IdeaDefinition, Source } from "@sra/shared";
import { estimateCostUsd } from "../cost.ts";
import { claimNumbersInText, numberInText, parseDeadline } from "./grounding.ts";
import { cleanFocus, FOCUS_MAX_CHARS, runScanAgent, type ScanModelOutput } from "./run.ts";
import { agentQueries } from "./specs.ts";

// Tarama ajanı testleri: sahte arama + sahte model (ağ yok).
// Fikir, kaynaklar ve model çıktıları ÖRNEK VERİDİR.

const definition: IdeaDefinition = {
  title: "İkinci El Ders Kitabı Platformu",
  problem: "Ders kitapları pahalı",
  target_customer: "Üniversite öğrencileri",
  solution: "Kampüste elden teslimli alım satım platformu",
  value_proposition: "Daha ucuz kitap",
  sector: "Eğitim teknolojileri",
  geography: "Belirtilmedi",
  revenue_model: "Komisyon",
  stage: "idea",
  keywords_tr: ["ikinci el ders kitabı", "öğrenci pazaryeri"],
  keywords_en: ["used textbooks", "student marketplace"],
};

const NOW = new Date("2026-11-15T10:00:00Z");

function source(url: string, title: string, snippet: string): Source {
  return { id: "s1", url, title, snippet, accessed_at: NOW.toISOString() };
}

function mockModel(output: ScanModelOutput) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: JSON.stringify(output) }],
      finishReason: { unified: "stop", raw: undefined },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 1, text: 1, reasoning: undefined },
      },
      warnings: [],
    }),
  });
}

const marketSources = [
  [source("https://example.com/a", "Textbook market report", "The used textbook market was valued at USD 12.5 billion in 2025 and is growing at 6.2% per year.")],
  [source("https://example.com/b", "Öğrenci sayısı", "Türkiye'de 7 milyon üniversite öğrencisi var.")],
];

function fakeSearch(results: Source[][]) {
  const calls: { query: string; includeDomains?: string[] }[] = [];
  return {
    calls,
    search: async (query: string, options: { includeDomains?: string[] }) => {
      calls.push({ query, includeDomains: options.includeDomains });
      const r = results[calls.length - 1];
      if (r instanceof Error) throw r;
      return r ?? [];
    },
  };
}

test("sorgular 'Belirtilmedi' değerini içermez, ajan başına 2 sorgu", () => {
  const queries = agentQueries("market", definition);
  assert.equal(queries.length, 2);
  assert.ok(queries.every((q) => !q.includes("Belirtilmedi")));
});

test("kaynaksız ve sayısı kaynakta olmayan bulgular atılır, kaynak id'leri yeniden verilir", async () => {
  const { search } = fakeSearch(marketSources);
  const model = mockModel({
    findings: [
      { claim: "İkinci el ders kitabı pazarı 2025'te 12,5 milyar USD", value: 12.5, unit: "milyar USD", source_ids: ["m1"] },
      { claim: "Türkiye'de 7 milyon üniversite öğrencisi var", value: 7000000, unit: "öğrenci", source_ids: ["m2"] },
      { claim: "Pazar yılda %20 büyüyor", value: 20, unit: "%", source_ids: ["m1"] }, // kaynakta 6.2: uydurma
      { claim: "Kaynaksız iddia", value: null, unit: null, source_ids: ["m9"] },
    ],
    rows: [],
    score: { value: 4, rationale: "Büyük ve büyüyen pazar", source_ids: ["m1"] },
    confidence: "medium",
  });

  const { output, errors } = await runScanAgent({ agent: "market", definition, locale: "tr" }, { model, search, now: () => NOW });

  assert.ok(output);
  assert.equal(output.findings.length, 2);
  assert.deepEqual(output.sources.map((s) => s.id), ["m1", "m2"]);
  assert.equal(output.score.criterion, "market");
  // example.com D sınıfı: pazar bulgularında A/B kaynak yok -> en fazla 3 (docs/scoring.md)
  assert.equal(output.score.value, 3);
  assert.match(output.score.rationale, /üst sınır 3/);
  assert.ok(errors.some((e) => e.includes("kaynaklı") || e.includes("kaynaksız")));
  assert.ok(errors.some((e) => e.includes("sayı")));
});

test("pazar: A sınıfı kaynak (tuik.gov.tr) varsa üst sınır yok; prompt'ta kaynak sınıfı ve kuralı var", async () => {
  const fake = fakeSearch([
    [source("https://data.tuik.gov.tr/Bulten", "TÜİK bülten", "Türkiye'de 7 milyon üniversite öğrencisi var.")],
    [source("https://www.hurriyet.com.tr/x", "Haber", "Pazar büyüyor.")],
  ]);
  const prompts: string[] = [];
  const base = mockModel({
    findings: [{ claim: "Türkiye'de 7 milyon üniversite öğrencisi var", value: 7000000, unit: "öğrenci", source_ids: ["m1"] }],
    rows: [],
    score: { value: 5, rationale: "Büyük pazar", source_ids: ["m1"] },
    confidence: "medium",
  });
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      prompts.push(JSON.stringify(options.prompt));
      return base.doGenerate(options);
    },
  });
  const { output } = await runScanAgent({ agent: "market", definition, locale: "tr" }, { model, search: fake.search, now: () => NOW });
  assert.equal(output?.score.value, 5);
  assert.match(prompts[0], /\[m1\] \(official source\)/);
  assert.match(prompts[0], /\[m2\] \(news\)/);
  assert.match(prompts[0], /use the official\/research number first/);
  assert.match(prompts[0], /never write \\"tier\\"/);
  // Ölçüt metninde de iç terim yok
  assert.doesNotMatch(prompts[0], /tier [A-D]/);
});

test("rakip tablosu: kaynakta olmayan fiyat ve adres boşaltılır", async () => {
  const { search } = fakeSearch([
    [source("https://example.com/rakip", "KitapX", "KitapX öğrencilere ikinci el kitap satar, ilan başına 49 TL komisyon alır.")],
    [],
  ]);
  const model = mockModel({
    findings: [{ claim: "KitapX ilan başına 49 TL komisyon alıyor", value: 49, unit: "TL", source_ids: ["c1"] }],
    rows: [
      { name: "KitapX", url: "https://kitapx.example", product: "İkinci el kitap", price: "49 TL", pricing_model: "komisyon", difference: "Kampüs teslimi yok", source_id: "c1" },
      { name: "Uydurma", url: null, product: null, price: "99 TL", pricing_model: null, difference: null, source_id: "c1" },
      { name: "Kaynaksız", url: null, product: null, price: null, pricing_model: null, difference: null, source_id: "c7" },
    ],
    score: { value: 3, rationale: "Rakip var ama kampüs teslimi yok", source_ids: ["c1"] },
    confidence: "medium",
  });

  const { output } = await runScanAgent({ agent: "competitors", definition, locale: "tr" }, { model, search });

  assert.ok(output?.table);
  assert.equal(output.table.length, 2);
  assert.equal(output.table[0].price, "49 TL");
  assert.equal(output.table[0].url, null, "kaynakta geçmeyen adres yazılmaz");
  assert.equal(output.table[1].price, null, "kaynakta geçmeyen fiyat yazılmaz");
  assert.equal(output.score.criterion, "competition");
});

test("hibe: son tarih kaynakta geçiyor ve gelecekteyse deadline_verified", async () => {
  const fake = fakeSearch([
    [
      source("https://www.kosgeb.gov.tr/destek", "Girişimcilik Destek Programı", "Başvurular 31 Aralık 2026 tarihine kadar alınır."),
      source("https://tubitak.gov.tr/1512", "BiGG 1512", "Program 1512 hakkında genel bilgiler."),
    ],
    [],
  ]);
  const model = mockModel({
    findings: [{ claim: "KOSGEB Girişimcilik Destek Programı açık", value: null, unit: null, source_ids: ["g1"] }],
    rows: [
      { program: "Girişimcilik Destek Programı", url: null, deadline: "31 Aralık 2026", source_id: "g1" },
      { program: "BiGG 1512", url: "https://tubitak.gov.tr/1512", deadline: "15 Ocak 2027", source_id: "g2" },
    ],
    score: { value: 4.4, rationale: "Uygun programlar var", source_ids: [] },
    confidence: "high",
  });

  const { output, errors } = await runScanAgent({ agent: "grants", definition, locale: "tr" }, { model, search: fake.search, now: () => NOW });

  assert.deepEqual(fake.calls[0].includeDomains, ["tubitak.gov.tr", "kosgeb.gov.tr"]);
  assert.ok(output?.table);
  assert.equal(output.table[0].deadline_verified, true);
  assert.equal(output.table[0].url, "https://www.kosgeb.gov.tr/destek", "adres yoksa kaynağın adresi");
  assert.equal(output.table[1].deadline, null, "kaynakta olmayan tarih uydurulmaz");
  assert.equal(output.table[1].deadline_verified, false);
  // Fon puanını KOD hesaplar (docs/scoring.md): 1 güvenilir uygun program (tarihi doğrulanmış) -> 4;
  // modelin 4.4'ü yok sayılır, kaynak karara giren satır
  assert.equal(output.score.value, 4);
  assert.deepEqual(output.score.source_ids, ["g1"]);
  assert.match(output.score.rationale, /1 güvenilir uygun program/);
  assert.equal(output.status, "ok");
  assert.ok(errors.some((e) => /boş bırakıldı/.test(e)), "kaynakta olmayan tarih notu");
});

test("bir arama başarısızsa partial, ikisi de başarısızsa hata; kaynak yoksa çıktı yok", async () => {
  const model = mockModel({
    findings: [{ claim: "Türkiye'de 7 milyon üniversite öğrencisi var", value: null, unit: null, source_ids: ["m1"] }],
    rows: [],
    score: { value: 3, rationale: "Hedef kitle büyük", source_ids: ["m1"] },
    confidence: "low",
  });
  const one = fakeSearch([marketSources[1], new Error("Tavily 500") as never]);
  const partial = await runScanAgent({ agent: "market", definition, locale: "tr" }, { model, search: one.search });
  assert.equal(partial.output?.status, "partial");

  const both = fakeSearch([new Error("x") as never, new Error("y") as never]);
  await assert.rejects(runScanAgent({ agent: "market", definition, locale: "tr" }, { model, search: both.search }));

  const empty = fakeSearch([[], []]);
  const none = await runScanAgent({ agent: "market", definition, locale: "tr" }, { model, search: empty.search });
  assert.equal(none.output, null);
});

test("sayı kontrolleri: biçim farkları ve çarpanlar", () => {
  assert.ok(numberInText(12.5, "USD 12,5 milyar"));
  assert.ok(numberInText(12_500_000_000, "USD 12.5 billion"));
  assert.ok(numberInText(1200000, "1.200.000 kullanıcı"));
  assert.ok(!numberInText(20, "growing at 6.2% per year"));
  assert.ok(claimNumbersInText("Pazar 2025'te %6,2 büyüdü", "in 2025 growing at 6.2%"));
  assert.ok(!claimNumbersInText("Pazar 2030'da 40 milyar", "in 2025 it was 12.5 billion"));
  assert.equal(parseDeadline("31 Aralık 2026")?.toISOString().slice(0, 10), "2026-12-31");
  assert.equal(parseDeadline("2027-01-15")?.toISOString().slice(0, 10), "2027-01-15");
  assert.equal(parseDeadline("Sürekli açık"), null);
});

test("maliyet: Tavily kredisi + sağlayıcıya göre token", () => {
  const usd = estimateCostUsd(2, [
    { provider: "groq.chat", modelId: "openai/gpt-oss-120b", inputTokens: 1_000_000, outputTokens: 0 },
    { provider: "google.generative-ai", modelId: "gemini-3.5-flash", inputTokens: 0, outputTokens: 1_000_000 },
  ]);
  assert.ok(Math.abs(usd - (0.016 + 0.15 + 9)) < 1e-9);
});

test("derin mod: 4 sorgu, tarama kaynakları havuza girer, önceki bulgular modele verilir, destek tutarı kaynakta olmalı", async () => {
  const fake = fakeSearch([
    [source("https://www.kosgeb.gov.tr/destek", "Girişimcilik Destek Programı", "Destek üst limiti 375.000 TL. Başvurular 31 Aralık 2026 tarihine kadar.")],
    [],
    [],
    [],
  ]);
  const prompts: string[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      prompts.push(JSON.stringify(options.prompt));
      const output: ScanModelOutput = {
        findings: [{ claim: "Önceki bulgu hâlâ geçerli", value: null, unit: null, source_ids: ["g2"] }],
        rows: [
          { program: "Girişimcilik Destek Programı", url: null, amount: "375.000 TL", deadline: "31 Aralık 2026", source_id: "g1" },
          { program: "BiGG", url: null, amount: "900.000 TL", deadline: null, source_id: "g2" },
        ],
        score: { value: 4, rationale: "Uygun programlar var", source_ids: ["g1"] },
        confidence: "medium",
      };
      return {
        content: [{ type: "text", text: JSON.stringify(output) }],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
  const previous = {
    agent: "grants" as const,
    mode: "scan" as const,
    status: "ok" as const,
    findings: [{ claim: "Örnek tarama bulgusu", source_ids: ["g1"] }],
    score: { criterion: "funding" as const, value: 3, rationale: "örnek", source_ids: ["g1"] },
    sources: [{ ...source("https://tubitak.gov.tr/bigg", "BiGG", "BiGG programı genç girişimcilere destek verir."), id: "g1" }],
    confidence: "medium" as const,
    cost_usd: 0,
    errors: [],
  };

  const { output } = await runScanAgent(
    { agent: "grants", definition, locale: "tr", mode: "deep", previous },
    { model, search: fake.search, now: () => NOW },
  );

  assert.equal(fake.calls.length, 4);
  assert.match(prompts[0], /previous_findings/);
  assert.match(prompts[0], /Örnek tarama bulgusu \[g2\]/, "önceki bulgu yeni id'yle");
  assert.equal(output?.mode, "deep");
  assert.equal(output?.sources.length, 2);
  assert.equal(output?.table?.[0].amount, "375.000 TL");
  assert.equal(output?.table?.[1].amount, null, "kaynakta olmayan tutar boşaltılır");
});

// ---------- Odak ipucu (lead ajanı) ----------

test("cleanFocus: kontrol karakterleri ve <> temizlenir, en fazla 200 karakter, boşsa undefined", () => {
  assert.equal(cleanFocus("  KOSGEB\u0000 Ar-Ge\n\tdesteği  "), "KOSGEB Ar-Ge desteği");
  assert.equal(cleanFocus("<b>x</b>"), "b x /b");
  assert.equal(cleanFocus("a".repeat(500))!.length, FOCUS_MAX_CHARS);
  assert.equal(cleanFocus("  \u0007 "), undefined);
  assert.equal(cleanFocus(undefined), undefined);
});

test("focus sadece modelin isteğine ipucu olarak girer; sorgular, kaynak kuralları ve çıktı aynı (ÖRNEK)", async () => {
  const run = async (focus?: string) => {
    const fake = fakeSearch(marketSources);
    const prompts: string[] = [];
    const base = mockModel({
      findings: [{ claim: "Türkiye'de 7 milyon üniversite öğrencisi var", value: 7000000, unit: "öğrenci", source_ids: ["m2"] }],
      rows: [],
      score: { value: 3, rationale: "örnek", source_ids: ["m2"] },
      confidence: "medium",
    });
    const model = new MockLanguageModelV4({
      doGenerate: async (options) => {
        prompts.push(JSON.stringify(options.prompt));
        return base.doGenerate(options);
      },
    });
    const result = await runScanAgent({ agent: "market", definition, locale: "tr", focus }, { model, search: fake.search, now: () => NOW });
    return { result, prompts, queries: fake.calls.map((c) => c.query) };
  };
  const plain = await run();
  const focused = await run("Avrupa ikinci el\u0000 kitap pazarı");
  assert.deepEqual(focused.queries, plain.queries, "sabit sorgular değişmez");
  assert.doesNotMatch(plain.prompts[0], /<focus>/);
  assert.match(focused.prompts[0], /<focus>Avrupa ikinci el kitap pazarı<\/focus>/);
  assert.deepEqual(focused.result.output?.findings, plain.result.output?.findings);
  assert.deepEqual(focused.result.output?.score, plain.result.output?.score);
});

// ---------- Alan adı kontrolü (patent, hibe) ----------

test("hibe ajanı: izinli alan adı ya da alt alanı olmayan kaynaklar atılır ve errors'a not düşülür (ÖRNEK)", async () => {
  const bad = [
    source("https://ukg@tubitak.gov.tr/destek", "Kullanıcı adlı", "BiGG programı genç girişimcilere destek verir."),
    source("https://kosgeb.gov.tr@evil.com/hibe", "Kullanıcı adı alan adı", "KOSGEB desteği."),
    source("https://kosgeb.gov.tr.evil.com/hibe", "Benzer alan adı", "KOSGEB desteği."),
  ];
  const good = source("https://www.kosgeb.gov.tr/destek", "KOSGEB Girişimci Desteği", "Girişimcilik Destek Programı 375.000 TL destek verir. Bkz. https://kosgeb.gov.tr@evil.com/basvuru");
  const fake = fakeSearch([[...bad, good], []]);
  const model = mockModel({
    findings: [{ claim: "Girişimcilik Destek Programı 375.000 TL destek verir", value: null, unit: null, source_ids: ["g1"] }],
    rows: [{ program: "Girişimcilik Destek Programı", url: "https://kosgeb.gov.tr@evil.com/basvuru", amount: "375.000 TL", deadline: null, source_id: "g1" }],
    score: { value: 3, rationale: "Uygun program var", source_ids: ["g1"] },
    confidence: "medium",
  });
  const { output, errors } = await runScanAgent({ agent: "grants", definition, locale: "tr" }, { model, search: fake.search, now: () => NOW });

  assert.deepEqual(output?.sources.map((s) => s.url), ["https://www.kosgeb.gov.tr/destek"]);
  assert.ok(errors.some((e) => /3 kaynak atıldı/.test(e)), errors.join(" | "));
  // Kaynak metnindeki güvensiz adres satıra yazılamaz: kaynağın adresi kullanılır
  assert.equal(output?.table?.[0].url, "https://www.kosgeb.gov.tr/destek");
});

test("alan adı kısıtı olmayan ajan (market): sadece güvensiz adres atılır", async () => {
  const fake = fakeSearch([[source("https://user@example.com/a", "Güvensiz", "x"), ...marketSources[0]], marketSources[1]]);
  const model = mockModel({
    findings: [{ claim: "Türkiye'de 7 milyon üniversite öğrencisi var", value: 7000000, unit: "öğrenci", source_ids: ["m2"] }],
    rows: [],
    score: { value: 3, rationale: "örnek", source_ids: ["m2"] },
    confidence: "medium",
  });
  const { output, errors } = await runScanAgent({ agent: "market", definition, locale: "tr" }, { model, search: fake.search, now: () => NOW });
  assert.ok(output);
  assert.ok(output.sources.every((s) => !s.url.includes("@")));
  assert.ok(errors.some((e) => /1 kaynak atıldı/.test(e)));
});

test("kod hesaplı puan: rakip ajanında modelin puanı yok sayılır; direct etiketi tablodan sayılır (ÖRNEK)", async () => {
  const { search } = fakeSearch([
    [
      source("https://example.com/a", "Örnek A", "Örnek A ikinci el kitap satar."),
      source("https://example.com/b", "Örnek B", "Örnek B ikinci el kitap satar."),
      source("https://example.com/c", "Örnek C", "Örnek C kırtasiye satar."),
    ],
    [],
  ]);
  const prompts: string[] = [];
  const base = mockModel({
    findings: [{ claim: "Örnek A ikinci el kitap satar", value: null, unit: null, source_ids: ["c1"] }],
    rows: [
      { name: "Örnek A", url: null, product: null, price: null, pricing_model: null, difference: null, direct: "true", source_id: "c1" },
      { name: "Örnek B", url: null, product: null, price: null, pricing_model: null, difference: null, direct: "yes", source_id: "c2" },
      { name: "Örnek C", url: null, product: null, price: null, pricing_model: null, difference: null, direct: "false", source_id: "c3" },
    ],
    score: { value: 1, rationale: "Çok rakip", source_ids: ["c1"] },
    confidence: "medium",
  });
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      prompts.push(JSON.stringify(options.prompt));
      return base.doGenerate(options);
    },
  });
  const { output } = await runScanAgent({ agent: "competitors", definition, locale: "tr" }, { model, search });
  assert.equal(output?.score.value, 4, "2 doğrudan rakip -> 4 (modelin 1'i değil)");
  assert.equal(output?.score.rationale, "2 doğrudan rakip bulundu; doğrudan rakip sayısı kullanıldı → 4/5.");
  assert.deepEqual(output?.score.source_ids, ["c1", "c2"]);
  assert.deepEqual(output?.table?.map((r) => r.direct), [true, true, false]);
  assert.match(prompts[0], /Do not return a score/);
});

test("hibe: rolling sadece kaynak metninde yıl boyu açık ifadesi varsa kabul edilir (ÖRNEK)", async () => {
  const fake = fakeSearch([
    [
      source("https://www.kosgeb.gov.tr/a", "Örnek Program A", "Başvurular yıl boyunca alınmaktadır."),
      source("https://www.kosgeb.gov.tr/b", "Örnek Program B", "Program hakkında genel bilgiler."),
    ],
    [],
  ]);
  const model = mockModel({
    findings: [{ claim: "Örnek Program A başvuruları yıl boyunca alınır", value: null, unit: null, source_ids: ["g1"] }],
    rows: [
      { program: "Örnek Program A", url: null, deadline: null, fit: "direct", rolling: "true", source_id: "g1" },
      { program: "Örnek Program B", url: null, deadline: null, fit: "general", rolling: "true", source_id: "g2" },
    ],
    score: { value: 5, rationale: "örnek", source_ids: ["g1"] },
    confidence: "medium",
  });
  const { output } = await runScanAgent({ agent: "grants", definition, locale: "tr" }, { model, search: fake.search, now: () => NOW });
  assert.deepEqual(output?.table?.map((r) => r.rolling), [true, false], "B'nin kaynağında yıl boyu ifadesi yok");
  assert.deepEqual(output?.table?.map((r) => r.fit), ["direct", "general"]);
  assert.equal(output?.score.value, 4, "1 güvenilir (rolling) program -> 4");
  assert.deepEqual(output?.score.source_ids, ["g1"]);
});

test("patent: prompt 'same' tanımını, düşük ilişki kuralını ve 3 örneği içerir; gerekçesiz same 'similar' sayılır (ÖRNEK)", async () => {
  const { search } = fakeSearch([
    [
      source("https://patents.google.com/patent/US1", "Drone for agriculture", "An unmanned aerial vehicle with a spray tank for agriculture."),
      source("https://patents.google.com/patent/US2", "Method of dispatching spraying drones", "A method of booking drones to spray fields on demand."),
      source("https://patents.google.com/patent/US3", "Battery pack", "A battery pack for 3 hours of flight."),
    ],
    [],
  ]);
  const prompts: string[] = [];
  const base = mockModel({
    findings: [{ claim: "Tarım dronları için patentler var", value: null, unit: null, source_ids: ["p1"] }],
    rows: [
      { title: "Drone for agriculture", patent_number: null, url: null, owner: null, relevance: "Donanım", relation: "similar", relation_reason: "Hizmetin kullandığı drone donanımını kapsıyor.", source_id: "p1" },
      { title: "Method of dispatching spraying drones", patent_number: null, url: null, owner: null, relevance: "Yöntem", relation: "same", relation_reason: "Hizmetin rezervasyon ve ilaçlama yöntemini kapsıyor.", source_id: "p2" },
      { title: "Battery pack", patent_number: null, url: null, owner: null, relevance: "Pil", relation: "same", relation_reason: "Pil 4500 mAh kapasiteli.", source_id: "p3" },
    ],
    confidence: "medium",
  });
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      prompts.push(JSON.stringify(options.prompt));
      return base.doGenerate(options);
    },
  });
  const { output } = await runScanAgent({ agent: "patents", definition, locale: "tr" }, { model, search });
  assert.match(prompts[0], /\\"same\\" ONLY if the patent covers the solution the idea itself offers/);
  assert.match(prompts[0], /If unsure, choose the lower relation/);
  assert.match(prompts[0], /Drone for agriculture.*-> similar/);
  assert.match(prompts[0], /relation_reason/);
  // 3. satırın gerekçesindeki "4500" kaynakta yok -> gerekçe boşaltılır -> same sayılmaz
  assert.equal(output?.table?.[2].relation_reason, null);
  assert.equal(output?.table?.[1].relation_reason, "Hizmetin rezervasyon ve ilaçlama yöntemini kapsıyor.");
  assert.equal(output?.score.value, 2, "1 gerekçeli same (p2) -> 2; gerekçesiz same similar sayıldı");
  assert.deepEqual(output?.score.source_ids, ["p2"]);
});

test("provider_count: etiket ve bulguda sağlayıcı sayısı varsa kalır; rekabet 1; iç terim bulgu metninden temizlenir (ÖRNEK)", async () => {
  const { search } = fakeSearch([
    [source("https://example.com/sektor", "Sektör", "Türkiye'de 200+ hizmet firması ikinci el kitap satıyor. Pazar 12 milyar TL.")],
    [],
  ]);
  const prompts: string[] = [];
  const base = mockModel({
    findings: [
      { claim: "Türkiye'de 200+ hizmet firması ikinci el kitap satıyor (tier D kaynak)", value: 200, unit: "firma", source_ids: ["c1"], provider_count: "true" },
      { claim: "Pazar 12 milyar TL", value: 12, unit: "milyar TL", source_ids: ["c1"], provider_count: "true" }, // sağlayıcı sayısı değil
    ],
    rows: [],
    confidence: "medium",
  });
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      prompts.push(JSON.stringify(options.prompt));
      return base.doGenerate(options);
    },
  });
  const { output, errors } = await runScanAgent({ agent: "competitors", definition, locale: "tr" }, { model, search });
  assert.match(prompts[0], /provider_count: \\"true\\" ONLY if/);
  assert.deepEqual(output?.findings.map((f) => f.provider_count), [true, undefined]);
  assert.equal(output?.findings[0].claim, "Türkiye'de 200+ hizmet firması ikinci el kitap satıyor (resmî olmayan kaynak: şirket siteleri, bloglar, basın bültenleri)");
  assert.equal(output?.score.value, 1);
  assert.match(output!.score.rationale, /Sağlayıcı sayısı kullanıldı/);
  assert.ok(errors.some((e) => /iç kaynak sınıfı terimi/.test(e)));
});
