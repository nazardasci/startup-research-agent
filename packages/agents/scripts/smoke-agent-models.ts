// SRA_AGENT_MODELS duman testi: her Groq modeli için (yedek yok, doğrudan model)
//   1. tek aramalık agentic döngü (gatherSourcesAgentically): model search_web aracını çağırıyor mu?
//      Tavily ÇAĞRILMAZ; araç sahte (ÖRNEK) sonuç döndürür.
//   2. tarama ajanıyla aynı ayarlarla Türkçe yapılandırılmış çıktı (generateObjectInLanguage)
//      -> şema geçerli mi, kod kurallarından (interpretScanOutput) geçiyor mu, Türkçe mi?
// Anahtar ya da yanıt gövdesi yazdırılmaz.
//
//   node packages/agents/scripts/smoke-agent-models.ts [model ...]

import { z } from "zod";
import type { Source } from "@sra/shared";
import { gatherSourcesAgentically } from "../src/scan/agentic.ts";
import { interpretScanOutput, scanTexts, type ScanModelOutput } from "../src/scan/run.ts";
import { detectLanguage, generateObjectInLanguage, languageInstruction } from "../src/language.ts";
import { createGroqModel, withUsage, type UsageRecord } from "../src/models.ts";
import { describeError } from "../src/errors.ts";
import { groqPacing, withPacing } from "../src/agentModels.ts";
import { loadEnv } from "./env.ts";

loadEnv();

const MODELS = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"];

// ÖRNEK VERİ: gerçek kaynak değil, sadece duman testi için
const FAKE_RESULTS: Omit<Source, "id">[] = [
  {
    title: "ÖRNEK: Türkiye evcil hayvan bakım pazarı raporu",
    url: "https://example.com/ornek-pazar-raporu",
    snippet: "ÖRNEK VERİ. Türkiye'de evcil hayvan bakım pazarının 2025'te 1,2 milyar USD olduğu ve yılda %12 büyüdüğü tahmin ediliyor.",
    accessed_at: new Date().toISOString(),
  },
  {
    title: "ÖRNEK: Evcil hayvan sahipleri anketi",
    url: "https://example.com/ornek-anket",
    snippet: "ÖRNEK VERİ. Ankete katılan evcil hayvan sahiplerinin %40'ı veteriner randevusunu çevrim içi almak istiyor.",
    accessed_at: new Date().toISOString(),
  },
];

const schema = z.object({
  findings: z.array(
    z.object({ claim: z.string(), value: z.number().nullable(), unit: z.string().nullable(), source_ids: z.array(z.string()) }),
  ),
  rows: z.array(z.object({ source_id: z.string() })),
  score: z.object({ value: z.number(), rationale: z.string(), source_ids: z.array(z.string()) }),
  confidence: z.string(),
});

type Row = Record<string, string | number | boolean>;
const rows: Row[] = [];

for (const modelId of MODELS) {
  const usage: UsageRecord[] = [];
  const model = withPacing(withUsage(createGroqModel(process.env, modelId), (u) => usage.push(u)));
  const row: Row = { model: modelId };
  const started = Date.now();

  // 1. Agentic: tek arama
  const queries: string[] = [];
  let sources: Source[] = [];
  try {
    sources = await gatherSourcesAgentically({
      model,
      search: async (query) => {
        queries.push(query);
        return FAKE_RESULTS.map((r, i) => ({ ...r, id: `x${i}` }));
      },
      task: "Estimate the market size and growth for an online vet appointment app for pet owners in Turkey.",
      queryHints: ["Türkiye evcil hayvan pazarı büyüklüğü"],
      idPrefix: "m",
      maxSearches: 1,
      maxResults: 2,
      timeoutMs: 45_000,
    });
    row.tool_called = queries.length > 0;
    row.query = queries[0] ?? "-";
  } catch (error) {
    row.tool_called = queries.length > 0;
    row.agentic_error = JSON.stringify(describeError(error)).slice(0, 200);
  }
  if (!sources.length) sources = FAKE_RESULTS.map((r, i) => ({ ...r, id: `m${i + 1}` }));

  // 2. Türkçe yapılandırılmış çıktı (tarama ajanı ayarları: reasoningEffort low, maxRetries 0)
  try {
    const list = sources.map((s) => `[${s.id}] ${s.title}\n${s.url}\n${s.snippet}`).join("\n\n");
    const { output, rewritten } = await generateObjectInLanguage<ScanModelOutput>({
      model,
      schema,
      instructions: [
        'You are the "market" research agent. Use ONLY the numbered sources. Every finding cites source ids from the list.',
        "Copy numbers exactly as written in the source. Give at most 2 findings.",
        "score: integer 1-5 for market attractiveness, with rationale and source ids. confidence: high, medium or low. rows: empty array.",
        languageInstruction("tr"),
      ].join("\n"),
      prompt: `<idea>\nTitle: Evcil hayvan sahipleri için çevrim içi veteriner randevu uygulaması\nGeography: Türkiye\n</idea>\n\n<sources>\n${list}\n</sources>\n\nAnswer language: Turkish.`,
      locale: "tr",
      texts: scanTexts,
      maxOutputTokens: 1200,
    });
    const first = detectLanguage(scanTexts(output));
    const result = interpretScanOutput(output, { agent: "market", locale: "tr", sources });
    row.json_ok = true;
    row.passes_rules = Boolean(result.output);
    row.findings = result.output?.findings.length ?? 0;
    row.language = first.language;
    row.rewrite = rewritten;
    row.sample = (output.findings[0]?.claim ?? output.score?.rationale ?? "").slice(0, 90);
  } catch (error) {
    row.json_ok = false;
    row.output_error = JSON.stringify(describeError(error)).slice(0, 240);
  }

  // Tempo: Groq başlıklarından okunan kalan token (yoksa başlık gelmedi)
  const pace = groqPacing.get(modelId);
  row.tpm_remaining = pace ? pace.remaining : "başlık yok";
  row.calls = usage.length;
  row.tokens = usage.reduce((n, u) => n + u.inputTokens + u.outputTokens, 0);
  row.seconds = Math.round((Date.now() - started) / 100) / 10;
  rows.push(row);
  console.log(JSON.stringify(row));
}

console.log("\nÖzet:");
console.table(rows.map(({ sample: _s, ...r }) => r));
