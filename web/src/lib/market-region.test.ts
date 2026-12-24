import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { getOwnBatch } from "./batches/queries.ts";
import { createBatchIdeaRecord } from "./batches/record.ts";
import { isMissingRegionColumn, MARKET_REGION_MIGRATION, regionOf, withRegionFallback } from "./market-region.ts";

// Hedef pazar bölgesi (docs/regions.md): migration uygulanmadan TR'ye düşme, grup bölgesinin
// değiştirilememesi, metinler. Ağ yok; veritabanı sahte istemci. Veriler ÖRNEKTİR.

const webDir = join(import.meta.dirname, "..", "..");
const repoDir = join(webDir, "..");
const missingRegion = { code: "42703", message: "column evaluation_batches.market_region does not exist" };
const missingCriteria = { code: "42703", message: "column evaluation_batches.criteria does not exist" };

test("withRegionFallback: sütun yoksa bölgesiz tekrar eder ve 'migration ... uygulanmalı' loglar", async () => {
  const calls: boolean[] = [];
  const warnings: string[] = [];
  const result = await withRegionFallback(
    "ideas",
    async (withRegion) => {
      calls.push(withRegion);
      return withRegion ? { data: null, error: missingRegion } : { data: { id: "i1" }, error: null };
    },
    (m) => warnings.push(m),
  );
  assert.deepEqual(calls, [true, false]);
  assert.deepEqual(result.data, { id: "i1" });
  assert.equal(result.regionSaved, false);
  assert.match(warnings[0], new RegExp(`TR varsayıldı \\(migration ${MARKET_REGION_MIGRATION} uygulanmalı\\)`));
});

test("withRegionFallback: sütun varsa tek yazma; başka sütun eksikse (criteria) tekrar yok", async () => {
  const ok = await withRegionFallback("ideas", async () => ({ data: { id: "i1" }, error: null }), () => assert.fail("log yok"));
  assert.equal(ok.regionSaved, true);
  let count = 0;
  const other = await withRegionFallback("batches", async () => (count++, { data: null, error: missingCriteria }), () => assert.fail("log yok"));
  assert.equal(count, 1);
  assert.equal(other.error, missingCriteria);
  assert.equal(isMissingRegionColumn(missingCriteria), false);
  assert.equal(isMissingRegionColumn({ code: "PGRST204", message: "Could not find the 'market_region' column" }), true);
});

/** Sırayla yanıt veren sahte Supabase istemcisi */
function sequenceClient(results: { data?: unknown; error?: unknown }[]) {
  const calls: { table: string; ops: unknown[][] }[] = [];
  let i = 0;
  const client = {
    from(table: string) {
      const call = { table, ops: [] as unknown[][] };
      calls.push(call);
      const next = () => results[Math.min(i++, results.length - 1)];
      const builder: Record<string, unknown> = {};
      for (const op of ["select", "eq", "insert"]) {
        builder[op] = (...args: unknown[]) => {
          call.ops.push([op, ...args]);
          return builder;
        };
      }
      builder.maybeSingle = async () => {
        const r = next();
        return { data: r.data ?? null, error: r.error ?? null };
      };
      builder.then = (resolve: (value: unknown) => void) => {
        const r = next();
        resolve({ data: r.data ?? null, error: r.error ?? null, status: r.error ? 400 : 201 });
      };
      return builder;
    },
  };
  return { client: client as never, calls };
}

const batchRow = { id: "b1", name: "Örnek grup", created_at: "2026-12-24T10:00:00Z", criteria: null };

test("grup okuma: bölge sütunla gelir; sütun yoksa (migration uygulanmamış) TR", async (t) => {
  const us = sequenceClient([{ data: { ...batchRow, market_region: "US" } }]);
  assert.equal((await getOwnBatch(us.client, "b1"))?.market_region, "US");
  assert.match(String(us.calls[0].ops[0][1]), /market_region/);

  t.mock.method(console, "warn", () => {});
  const old = sequenceClient([{ error: missingRegion }, { data: batchRow }]);
  const batch = await getOwnBatch(old.client, "b1");
  assert.equal(batch?.market_region, "TR");
  assert.equal(old.calls.length, 2);
  assert.doesNotMatch(String(old.calls[1].ops[0][1]), /market_region/);
  // Eski satır (değer yok / bilinmeyen) TR
  assert.equal((await getOwnBatch(sequenceClient([{ data: { ...batchRow, market_region: null } }]).client, "b1"))?.market_region, "TR");
});

test("toplu belge kaydı: fikir grubun bölgesini alır; sütun yoksa bölgesiz yazılır ve loglanır", async () => {
  const record = { userId: "u1", batchId: "b1", title: "Örnek", prescreen: {}, fileName: "ornek.pdf", definition: {} };
  const ok = sequenceClient([{}]);
  const saved = await createBatchIdeaRecord(ok.client, { ...record, marketRegion: "US" }, { newId: () => "i1", sleep: async () => {} });
  assert.equal(saved.ok, true);
  assert.equal((ok.calls[0].ops[0][1] as { market_region?: string }).market_region, "US");

  const logs: string[] = [];
  const old = sequenceClient([{ error: { ...missingRegion, message: "column ideas.market_region does not exist" } }, {}, {}]);
  const fallback = await createBatchIdeaRecord(old.client, { ...record, marketRegion: "US" }, {
    newId: () => "i1",
    sleep: async () => {},
    log: (label) => logs.push(label),
  });
  assert.equal(fallback.ok, true);
  assert.equal("market_region" in (old.calls[1].ops[0][1] as object), false);
  assert.match(logs[0], /migration 20261224000001 uygulanmalı/);
});

test("migration: additive, varsayılan TR, kontrol, değişmezlik trigger'ı, sadece insert izni", () => {
  const sql = readFileSync(join(repoDir, "supabase", "migrations", "20261224000001_market_region.sql"), "utf8");
  for (const table of ["ideas", "evaluation_batches"]) {
    assert.match(sql, new RegExp(`alter table public\\.${table}\\s+add column market_region text not null default 'TR'`));
    assert.match(sql, new RegExp(`before update of market_region on public\\.${table}`));
    assert.match(sql, new RegExp(`grant insert \\(market_region\\) on public\\.${table} to authenticated;`));
  }
  assert.match(sql, /check \(market_region in \('TR', 'US'\)\)/);
  assert.match(sql, /if new\.market_region is distinct from old\.market_region then\s+raise exception/);
  // Grup / fikir açıldıktan sonra değiştirilemez: update izni yok, RLS ve veri değişmez
  assert.doesNotMatch(sql, /grant [^;]*update[^;]*to authenticated/i);
  assert.doesNotMatch(sql, /(drop|alter) policy|disable row level security|\bupdate public\.|delete from/i);
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !name.endsWith(".test.ts") ? [path] : [];
  });
}

test("bölge sadece açılışta yazılır: kodda market_region güncellemesi yok", () => {
  for (const file of sourceFiles(join(webDir, "src"))) {
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(source, /\.update\(\{[^}]*market_region/, file);
  }
  const ideas = readFileSync(join(webDir, "src", "app", "api", "ideas", "route.ts"), "utf8");
  assert.match(ideas, /market_region: MarketRegionBodySchema/);
  assert.match(ideas, /parsed\.data\.market_region \?\? "TR"/, "mobil göndermez: TR");
});

test("raporun bölgesi: kaydı olmayan eski rapor TR / TRY", () => {
  assert.deepEqual(regionOf(undefined), { code: "TR", currency: "TRY" });
  assert.deepEqual(regionOf({ code: "US", currency: "USD" }), { code: "US", currency: "USD" });
});

test("metinler: tr/en hedef pazar seçimi ve rapor satırı; ABD kurum türleri", () => {
  for (const locale of ["tr", "en", "es", "ru"]) {
    const m = JSON.parse(readFileSync(join(webDir, "messages", `${locale}.json`), "utf8"));
    for (const key of ["label", "hint", "reportLine", "notesTitle"]) assert.equal(typeof m.MarketRegion[key], "string", `${locale}.${key}`);
    assert.equal(typeof m.MarketRegion.options.US, "string");
    assert.equal(typeof m.MarketRegion.options.TR, "string");
    for (const type of ["sbdc", "score", "economic_development"]) {
      assert.equal(typeof m.ReportPage.plan.institutionType[type], "string", `${locale}.${type}`);
    }
  }
  const tr = JSON.parse(readFileSync(join(webDir, "messages", "tr.json"), "utf8"));
  assert.deepEqual(tr.MarketRegion.options, { US: "ABD", TR: "Türkiye" });
});
