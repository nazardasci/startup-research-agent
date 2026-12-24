import { test } from "node:test";
import assert from "node:assert/strict";
import type { AgentOutput } from "@sra/shared";
import {
  shouldRefreshPage,
  elapsedSeconds,
  mergeJob,
  mergeRuns,
  runSeconds,
  sourceLinks,
  summaryLines,
  toJob,
  toRun,
} from "./progress.ts";

// İlerleme ekranı yardımcıları. Tüm veriler ÖRNEKTİR.

const src = (id: string, url: string, title = "Örnek kaynak") => ({
  id,
  url,
  title,
  snippet: "örnek",
  accessed_at: "2026-11-15T10:00:00.000Z",
});

function output(over: Partial<AgentOutput>): AgentOutput {
  return {
    agent: "market",
    mode: "scan",
    status: "ok",
    findings: [
      { claim: "Örnek bulgu 1", source_ids: ["m1"] },
      { claim: "Örnek bulgu 2", source_ids: ["m1"] },
    ],
    score: { criterion: "market", value: 3, rationale: "örnek", source_ids: ["m1"] },
    sources: [src("m1", "https://www.example.com/a")],
    confidence: "medium",
    cost_usd: 0.01,
    errors: [],
    ...over,
  };
}

const jobRow = (status: string) => ({
  id: "j1",
  type: "scan",
  status,
  created_at: "2026-11-15T10:00:00Z",
  started_at: "2026-11-15T10:00:02Z",
  finished_at: null,
});

test("iş satırı: arayüze bütçe ve maliyet taşınmaz", () => {
  const job = toJob({ ...jobRow("running"), budget_usd: "0.2500", spent_usd: "0.0786", error: "örnek" });
  assert.deepEqual(Object.keys(job).sort(), ["created_at", "finished_at", "id", "started_at", "status", "type"]);
  const run = toRun({ agent: "market", status: "done", output: null, cost_usd: "0.0166", duration_s: "4.78", updated_at: "z" });
  assert.equal(run && "cost_usd" in run, false);
  assert.equal(run?.duration_s, 4.78);
});

test("bitmiş iş, gecikmiş eski okumayla geri çalışıyor olmaz", () => {
  const done = toJob(jobRow("done"));
  assert.equal(mergeJob(done, toJob(jobRow("running"))).status, "done");
  assert.equal(mergeJob(toJob(jobRow("queued")), toJob(jobRow("running"))).status, "running");
});

test("ajan satırları: eski güncelleme yok sayılır, bozuk çıktı gösterilmez, bilinmeyen ajan atılır", () => {
  const newer = toRun({ agent: "market", status: "done", output: output({}), cost_usd: "0.0166", duration_s: "4.78", updated_at: "2026-11-15T10:00:10Z" });
  const older = toRun({ agent: "market", status: "running", output: null, cost_usd: 0, duration_s: null, updated_at: "2026-11-15T10:00:03Z" });
  const runs = mergeRuns(mergeRuns({}, [newer]), [older, toRun({ agent: "x", status: "done", updated_at: "z" })]);
  assert.equal(runs.market?.status, "done");
  assert.equal(runs.market?.duration_s, 4.78);
  assert.equal(Object.keys(runs).length, 1);

  const broken = toRun({ agent: "grants", status: "done", output: { findings: "yok" }, cost_usd: 0, duration_s: 1, updated_at: "2026-11-15T10:00:00Z" });
  assert.equal(broken?.output, null);
});

test("süreler: iş başlamadıysa yok; çalışan ajan son güncellemeden beri sayar", () => {
  const now = Date.parse("2026-11-15T10:01:05Z");
  assert.equal(elapsedSeconds(null, null, now), null);
  assert.equal(elapsedSeconds("2026-11-15T10:00:00Z", null, now), 65);
  assert.equal(elapsedSeconds("2026-11-15T10:00:00Z", "2026-11-15T10:00:11Z", now), 11);
  const running = toRun({ agent: "patents", status: "running", output: null, cost_usd: 0, duration_s: null, updated_at: "2026-11-15T10:01:00Z" })!;
  assert.equal(runSeconds(running, now), 5);
  assert.equal(runSeconds(running, null), null);
  assert.equal(runSeconds({ ...running, status: "done", duration_s: 6.62 }, now), 7);
});

test("özet: rakip adları, patent numaraları, hibe programları; tablo yoksa bulgular", () => {
  const competitors = output({
    agent: "competitors",
    table: [
      { name: "Örnek A", url: null, source_id: "c1" },
      { name: "Örnek B", url: null, source_id: "c1" },
      { name: "Örnek A", url: null, source_id: "c1" },
    ],
  });
  assert.deepEqual(summaryLines(competitors), ["Örnek A", "Örnek B"]);

  const patents = output({
    agent: "patents",
    table: [
      { title: "Örnek sistem", patent_number: "US0000001A1", source_id: "p1" },
      { title: "Numarasız örnek", patent_number: null, source_id: "p1" },
    ],
  });
  assert.deepEqual(summaryLines(patents), ["US0000001A1: Örnek sistem", "Numarasız örnek"]);

  const grants = output({
    agent: "grants",
    table: [1, 2, 3, 4].map(() => ({ program: "Örnek Program", source_id: "g1" })),
  });
  assert.deepEqual(summaryLines(grants), ["Örnek Program"]);

  assert.deepEqual(summaryLines(output({})), ["Örnek bulgu 1", "Örnek bulgu 2"]);
});

test("kaynak bağlantıları: alan adı www'suz, en fazla 4", () => {
  const links = sourceLinks(
    output({ sources: [1, 2, 3, 4, 5].map((i) => src(`m${i}`, `https://www.example.com/${i}`)) }),
  );
  assert.equal(links.length, 4);
  assert.equal(links[0].host, "example.com");
});

test("ön rapor satırı: şemaya uyan içerik ve kodun puanı; bant puandan", async () => {
  const { toReport, isReportPending } = await import("./progress.ts");
  const criteria = ["market", "competition", "differentiation", "patent_risk", "funding", "feasibility"] as const;
  const content = {
    language: "tr",
    summary: "Örnek özet.",
    competitors: [],
    scores: criteria.map((criterion) => ({ criterion, value: 3, rationale: "Örnek.", source_ids: ["m1"] })),
    flags: [],
    recommendation: "improve",
    recommendation_rationale: "Örnek.",
    pivots: [],
    missing_agents: [],
    sources: [src("m1", "https://example.com/m1")],
    errors: [],
  };
  const row = { id: "r1", job_id: "j1", score: "50.00", content, created_at: "2026-11-15T10:00:00Z" };
  const report = toReport(row);
  assert.equal(report?.score, 50);
  assert.equal(report?.band, "medium");
  assert.equal(toReport({ ...row, content: { summary: "eksik" } }), null);
  assert.equal(toReport({ ...row, score: null }), null);

  const done = (agent: string) => toRun({ agent, status: "done", output: null, cost_usd: 0, duration_s: 1, updated_at: "z" });
  const runs = mergeRuns({}, ["market", "competitors", "patents", "grants"].map(done));
  assert.equal(isReportPending(toJob(jobRow("running")), runs), true);
  assert.equal(isReportPending(toJob(jobRow("done")), runs), false);
  assert.equal(isReportPending(toJob(jobRow("running")), mergeRuns({}, [done("market")])), false);
});

test("iş ekran açıkken bitince sayfa bir kez yenilenir (tarama ve derin); döngü yok", () => {
  for (const end of ["done", "partial", "failed"]) {
    assert.equal(shouldRefreshPage("queued", end, false), true, end);
    assert.equal(shouldRefreshPage("running", end, false), true, end);
    // Yenileme sonrası yeni props / tekrar okuma: bir daha yenilenmez
    assert.equal(shouldRefreshPage("running", end, true), false, end);
    // Açılışta zaten bitmiş iş: yenileme yok (sunucu verisi zaten güncel)
    assert.equal(shouldRefreshPage(end, end, false), false, end);
  }
  // İş sürerken yenileme yok
  assert.equal(shouldRefreshPage("queued", "running", false), false);
  assert.equal(shouldRefreshPage("running", "running", false), false);
});
