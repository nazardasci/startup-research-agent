import { test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import type { AgentName, AgentOutput, Criterion, IdeaDefinition, TableRow } from "@sra/shared";
import { claimsOpen, fixDeadlineSentence, grantDeadlines } from "./deadline-wording.ts";
import { runFullReportAgent, SECTION_IDS, type FullModelOutput } from "./full.ts";
import { runPreliminaryAgent, type PreliminaryModelOutput } from "./preliminary.ts";
import { SCORE_CRITERIA } from "./score.ts";

// Hibe ifadeleri: doğrulanmamış son başvuru tarihi "açık" yazılmaz. Sahte model (ağ yok).
// Fikir, program adları, ajan çıktıları ve model çıktıları ÖRNEK VERİDİR.

const definition: IdeaDefinition = {
  title: "Örnek Akıllı Sulama",
  problem: "Su verimsiz kullanılıyor",
  target_customer: "Küçük çiftçiler",
  solution: "Sensörlü sulama",
  value_proposition: "Daha az su",
  sector: "Tarım",
  geography: "Türkiye",
  revenue_model: "Abonelik",
  stage: "idea",
  keywords_tr: ["akıllı sulama"],
  keywords_en: ["smart irrigation"],
};

const AT = "2026-11-15T10:00:00.000Z";
const CRITERION: Record<AgentName, Criterion> = { market: "market", competitors: "competition", patents: "patent_risk", grants: "funding" };

function outputs(grantRows: TableRow[], mode: "scan" | "deep" = "scan"): AgentOutput[] {
  return (["market", "competitors", "patents", "grants"] as const).map((agent) => {
    const id = `${agent[0]}1`;
    return {
      agent,
      mode,
      status: "ok",
      findings: [{ claim: `Örnek ${agent} bulgusu`, source_ids: [id] }],
      ...(agent === "grants" ? { table: grantRows.map((row) => ({ ...row, source_id: id })) } : {}),
      score: { criterion: CRITERION[agent], value: 3, rationale: `Ajan gerekçesi (${agent})`, source_ids: [id] },
      sources: [{ id, url: `https://example.com/${id}`, title: `Örnek ${id}`, snippet: "örnek", accessed_at: AT }],
      confidence: "medium",
      cost_usd: 0,
      errors: [],
    };
  });
}

const UNVERIFIED = [{ program: "Örnek BiGG", url: null, amount: null, deadline: null, deadline_verified: false }];
const MIXED = [...UNVERIFIED, { program: "Örnek Ar-Ge Desteği", url: null, amount: null, deadline: "31 Aralık 2026", deadline_verified: true }];

function mockModel(json: unknown) {
  const prompts: string[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      prompts.push(JSON.stringify(options.prompt));
      return {
        content: [{ type: "text", text: JSON.stringify(json) }],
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

const IDS: Record<Criterion, string> = { market: "m1", competition: "c1", differentiation: "c1", patent_risk: "p1", funding: "g1", feasibility: "m1" };

/** fundingRationale modelin farklılaşma gerekçesine yazılır (fon gerekçesini kod yazar) */
function preliminaryOutput(summary: string, fundingRationale: string): PreliminaryModelOutput {
  return {
    summary,
    competitors: [],
    scores: SCORE_CRITERIA.map((criterion) => ({
      criterion,
      value: 3,
      rationale: criterion === "differentiation" ? fundingRationale : `Örnek ${criterion} gerekçesi.`,
      source_ids: [IDS[criterion]],
    })),
    flags: [],
    recommendation: "improve",
    recommendation_rationale: "Fikir umut verici.",
    pivots: ["Pilot bölgeyle başlayın."],
  };
}

// ---------- İfade tanıma ----------

test("claimsOpen: dört dilde 'açık' ifadeleri; hibe dışı 'açık' sayılmaz", () => {
  for (const text of [
    "Örnek BiGG programı şu anda başvuruya açık.",
    "BAŞVURULAR AÇIK.",
    "The program is currently open for applications.",
    "The grant is still open.",
    "La convocatoria está abierta.",
    "Приём заявок открыт.",
  ]) {
    assert.equal(claimsOpen(text), true, text);
  }
  for (const text of ["Pazar yeni girişimlere açık.", "The market is open to new entrants.", "Açık kaynak yazılım kullanılır.", "Son başvuru tarihi doğrulanmadı."]) {
    assert.equal(claimsOpen(text), false, text);
  }
});

test("fixDeadlineSentence: doğrulanmış program yoksa düzeltir; doğrulanmış programı anan cümle kalır", () => {
  const none = grantDeadlines(outputs(UNVERIFIED));
  assert.deepEqual(none, { verified: [], unverified: ["Örnek BiGG"] });
  assert.equal(fixDeadlineSentence("Örnek BiGG programı başvuruya açık.", none, "tr"), "Örnek BiGG: son başvuru tarihi doğrulanmadı.");
  assert.equal(fixDeadlineSentence("Uygun programlar başvuruya açık.", none, "tr"), "Programların son başvuru tarihi doğrulanmadı.");
  assert.equal(fixDeadlineSentence("Örnek BiGG programı uygun.", none, "tr"), null);

  const mixed = grantDeadlines(outputs(MIXED));
  assert.equal(fixDeadlineSentence("Örnek Ar-Ge Desteği başvuruya açık.", mixed, "tr"), null, "doğrulanmış program");
  assert.equal(fixDeadlineSentence("Örnek BiGG başvuruya açık.", mixed, "tr"), "Örnek BiGG: son başvuru tarihi doğrulanmadı.");
  assert.equal(fixDeadlineSentence("Programlar başvuruya açık.", mixed, "tr"), null, "hangi program olduğu belirsiz, doğrulanmış biri var");
});

// ---------- Ön rapor ----------

test("ön rapor: doğrulanmamış program 'açık' denmez (özet ve kriter gerekçesi); prompt kuralı gider", async () => {
  const { model, prompts } = mockModel(
    preliminaryOutput("Pazar büyüyor. Örnek BiGG programı şu anda başvuruya açık. Rakipler güçlü.", "Uygun hibe programları başvuruya açık."),
  );
  const { report, score, errors } = await runPreliminaryAgent({ definition, outputs: outputs(UNVERIFIED), missing: [], locale: "tr" }, { model });

  assert.equal(report.summary, "Pazar büyüyor. Örnek BiGG: son başvuru tarihi doğrulanmadı. Rakipler güçlü.");
  // Fon gerekçesini artık KOD yazar ("açık" demez); modelin gerekçesi yok sayılır
  const funding = report.scores.find((s) => s.criterion === "funding")!;
  assert.match(funding.rationale, /0 güvenilir uygun program/);
  assert.deepEqual(funding.source_ids, ["g1"]);
  assert.equal(funding.value, 3, "kod: uygun program var ama tarihi doğrulanmamış");
  assert.ok(score.score > 0);
  // Model gerekçesindeki "açık" cümlesi de düzeltilir (özet + farklılaşma gerekçesi = 2)
  assert.equal(report.scores.find((s) => s.criterion === "differentiation")!.rationale, "Programların son başvuru tarihi doğrulanmadı.");
  assert.ok(errors.some((e) => /2 cümle düzeltildi/.test(e)));
  assert.match(prompts[0], /deadline_verified: true/);
  assert.doesNotMatch(prompts[0], /fitting open support/);
});

test("ön rapor: doğrulanmış program 'açık' yazılabilir; hibe dışı 'açık' değişmez (en)", async () => {
  const { model } = mockModel(
    preliminaryOutput("The market is open to new entrants. Örnek Ar-Ge Desteği is open for applications.", "Örnek BiGG is currently open for applications."),
  );
  const { report, errors } = await runPreliminaryAgent({ definition, outputs: outputs(MIXED), missing: [], locale: "en" }, { model });
  assert.equal(report.summary, "The market is open to new entrants. Örnek Ar-Ge Desteği is open for applications.");
  assert.equal(report.scores.find((s) => s.criterion === "differentiation")!.rationale, "Örnek BiGG: the application deadline was not verified.");
  assert.ok(errors.some((e) => /1 sentence\(s\)/.test(e)));
});

// ---------- Detaylı rapor ----------

test("detaylı rapor: hibe bölümü ve kriter gerekçesi düzeltilir, cümlenin kaynağı korunur", async () => {
  const json: FullModelOutput = {
    sections: SECTION_IDS.map((id) => ({
      id,
      paragraphs:
        id === "grants"
          ? ["Örnek BiGG programı başvurulara açık [s4]. Program erken aşama girişimlere uygun [s4]."]
          : [`Örnek ${id} metni [s1].`],
    })),
    scores: SCORE_CRITERIA.map((criterion) => ({
      criterion,
      value: 3,
      rationale: criterion === "funding" ? "Hibe çağrısı açık [s4]." : `Örnek ${criterion} gerekçesi [s1].`,
      source_ids: [],
    })),
  };
  const { model, prompts } = mockModel(json);
  const { report, errors } = await runFullReportAgent(
    { definition, outputs: outputs(UNVERIFIED, "deep"), missing: [], locale: "tr", preliminary: null },
    { model },
  );
  const grants = report.sections.find((s) => s.id === "grants")!;
  assert.deepEqual(
    grants.paragraphs[0].map((s) => [s.text, s.source_ids]),
    [
      ["Örnek BiGG: son başvuru tarihi doğrulanmadı.", ["s4"]],
      ["Program erken aşama girişimlere uygun.", ["s4"]],
    ],
  );
  assert.match(report.scores.find((s) => s.criterion === "funding")!.rationale, /0 güvenilir uygun program/);
  assert.equal(report.grants[0].deadline_verified, false);
  assert.ok(errors.some((e) => /1 cümle düzeltildi/.test(e)));
  assert.ok(prompts.every((p) => /deadline_verified: true/.test(p)));
});
