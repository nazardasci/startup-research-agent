import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { computeBatchScore, type BatchCriteriaSet } from "@sra/agents/batch-criteria";
import { computeScore } from "@sra/agents/score";
import type { Prescreen } from "@sra/agents";
import {
  batchGate,
  batchHasRoom,
  batchUserIdsFromEnv,
  checkBatchFile,
  DEFAULT_SCAN_SELECTION,
  filesThatFit,
  isBatchUser,
  MAX_BATCH_FILES,
  MAX_SCAN_SELECTION,
} from "./access.ts";
import { buildBatchDefinition } from "./definition.ts";
import { countBatchIdeas, getBatchRows, getOwnBatch, getScanCandidates, listOwnBatches } from "./queries.ts";
import { checkCriteriaDraft, canAddCustom, canEnablePreset, draftToRawSet, initialCriteriaDraft, selectedCount } from "./criteria-draft.ts";
import {
  checkSelection,
  criteriaColumns,
  csvCell,
  defaultSelection,
  sortRows,
  toBatchRow,
  toCsv,
  toggleSelection,
  type BatchIdeaRow,
  type BatchRow,
  type CsvLabels,
} from "./table.ts";
import { BATCH_ERRORS, encodeEvent, readEvents, type BatchDocumentEvent } from "./types.ts";
import { MAX_DOCUMENT_BYTES } from "../documents/types.ts";

// Toplu değerlendirme testleri. Kullanıcı id'leri, fikirler, dosya adları ve
// puanlar ÖRNEK VERİDİR. Ağ ve veritabanı yok: Supabase yerine sahte istemci.

// ---------- Erişim ----------

test("erişim: sadece SRA_BATCH_USER_IDS listesindeki hesaplar; boş liste herkese kapalı", () => {
  const env = { SRA_BATCH_USER_IDS: " kurum-1 , kurum-2,, " };
  assert.deepEqual([...batchUserIdsFromEnv(env)], ["kurum-1", "kurum-2"]);
  assert.equal(isBatchUser("kurum-1", env), true);
  assert.equal(isBatchUser("baska", env), false);
  assert.equal(isBatchUser(null, env), false);
  assert.equal(isBatchUser("kurum-1", {}), false);
  // Kota muafiyet listesi toplu erişim vermez (ayrı liste)
  assert.equal(isBatchUser("muaf", { SRA_QUOTA_BYPASS_USER_IDS: "muaf" }), false);
});

test("erişim: API oturum yoksa 401, listede değilse 403, izinliyse geçer", () => {
  const env = { SRA_BATCH_USER_IDS: "kurum-1" };
  assert.deepEqual(batchGate(null, env), { ok: false, status: 401, error: "unauthorized" });
  assert.deepEqual(batchGate("baska", env), { ok: false, status: 403, error: "forbidden" });
  assert.deepEqual(batchGate("kurum-1", env), { ok: true });
});

test("erişim: tüm rotalar erişimi aynı yardımcıyla (authorizeBatchRequest) kontrol eder", () => {
  const api = join(import.meta.dirname, "..", "..", "app", "api", "batches");
  for (const file of ["route.ts", "[id]/documents/route.ts", "[id]/scan/route.ts"]) {
    const source = readFileSync(join(api, file), "utf8");
    assert.match(source, /const auth = await authorizeBatchRequest\(request\);\r?\n\s+if \(auth instanceof Response\) return auth;/, file);
  }
});

// ---------- 10 dosya ve 4 MB sınırı ----------

test("sınır: grupta en fazla 10 belge", () => {
  assert.equal(MAX_BATCH_FILES, 10);
  assert.equal(batchHasRoom(9), true);
  assert.equal(batchHasRoom(10), false);
  assert.equal(batchHasRoom(12), false);
  // Seçim: gruptaki + seçilmiş + yeni en fazla 10
  assert.equal(filesThatFit(0, 0, 12), 10);
  assert.equal(filesThatFit(0, 7, 5), 3);
  assert.equal(filesThatFit(8, 0, 5), 2);
  assert.equal(filesThatFit(10, 0, 1), 0);
  assert.equal(filesThatFit(4, 0, 3), 3);
});

test("sınır: dosya başına 4 MB, PDF/DOCX/TXT", () => {
  assert.equal(MAX_DOCUMENT_BYTES, 4 * 1024 * 1024);
  assert.equal(checkBatchFile("a.pdf", MAX_DOCUMENT_BYTES), null);
  assert.equal(checkBatchFile("a.pdf", MAX_DOCUMENT_BYTES + 1), "tooLarge");
  assert.equal(checkBatchFile("a.DOCX", 10), null);
  assert.equal(checkBatchFile("a.txt", 0), "empty");
  assert.equal(checkBatchFile("a.doc", 10), "unsupportedType");
  assert.equal(checkBatchFile("a.png", 10), "unsupportedType");
});

// ---------- Tanım (soru-cevap yok) ----------

const prescreenFields: Prescreen["definition"] = {
  value_proposition: null,
  sector: "Tarım",
  geography: null,
  keywords_tr: ["tarım"],
  keywords_en: [],
};

test("tanım: belgede olmayan alan 'Belgede belirtilmemiş'; aşama yoksa 'idea' ve eksik olarak işaretlenir", () => {
  const { definition, missing } = buildBatchDefinition(
    { title: "Örnek Girişim", problem: "Örnek problem", target_customer: null, solution: "Örnek çözüm", revenue_model: null, team: null, stage: null },
    prescreenFields,
    "tr",
    "dosya",
  );
  assert.equal(definition.title, "Örnek Girişim");
  assert.equal(definition.target_customer, "Belgede belirtilmemiş");
  assert.equal(definition.revenue_model, "Belgede belirtilmemiş");
  assert.equal(definition.value_proposition, "Belgede belirtilmemiş");
  assert.equal(definition.geography, "Belgede belirtilmemiş");
  assert.equal(definition.sector, "Tarım");
  assert.equal(definition.stage, "idea");
  assert.deepEqual(definition.keywords_en, ["Örnek Girişim"]);
  assert.deepEqual(
    [...missing].sort(),
    ["geography", "keywords_en", "revenue_model", "stage", "target_customer", "team_resources", "value_proposition"],
  );
});

test("tanım: İngilizce ve başlık yoksa dosya adı", () => {
  const { definition, missing } = buildBatchDefinition(
    { title: null, problem: "p", target_customer: "c", solution: "s", revenue_model: "r", team: "t", stage: "mvp" },
    { ...prescreenFields, keywords_en: ["agritech"] },
    "en",
    "application-3",
  );
  assert.equal(definition.title, "application-3");
  assert.equal(definition.geography, "Not stated in the document");
  assert.ok(missing.includes("title"));
});

// ---------- Tablo: satır, sıralama, seçim ----------

const prescreen = (values: number[], flags: string[] = []) => {
  const criteria = (["market", "competition", "differentiation", "patent_risk", "funding", "feasibility"] as const).map((criterion, i) => ({
    criterion,
    value: values[i],
    rationale: "Örnek gerekçe.",
    flags: i === 0 ? flags : [],
  }));
  return { ...computeScore(criteria), criteria, flags };
};

let seq = 0;
function idea(partial: Partial<BatchIdeaRow> & { values?: number[] } = {}): BatchIdeaRow {
  seq++;
  const { values = [3, 3, 3, 3, 3, 3], ...rest } = partial;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`,
    title: `Örnek fikir ${seq}`,
    status: "draft",
    source_file_name: `ornek-${seq}.pdf`,
    prescreen: prescreen(values),
    created_at: `2026-12-10T10:00:${String(seq % 60).padStart(2, "0")}Z`,
    idea_versions: [{ id: `v-${seq}`, version_no: 1, jobs: [], reports: [] }],
    ...rest,
  };
}

test("ön eleme puanı tabloya kodun hesapladığı toplamla gelir; bozuk jsonb tabloyu kırmaz", () => {
  const row = toBatchRow(idea({ values: [5, 5, 5, 5, 5, 5] }));
  assert.equal(row.prescreenScore, 100);
  assert.equal(row.criteria.market?.value, 5);
  assert.equal(row.status, "prescreened");
  assert.equal(row.canScan, true);
  const broken = toBatchRow(idea({ prescreen: { score: "çok iyi" } }));
  assert.equal(broken.prescreenScore, null);
});

test("durum: kuyrukta, taranıyor, kaynaklı puan hazır, başarısız, detaylı rapor", () => {
  const job = (status: string, type = "scan") => ({ id: `j-${status}-${type}`, type, status, created_at: "2026-12-10T11:00:00Z" });
  const withJobs = (jobs: ReturnType<typeof job>[], reports: { id: string; kind: string; score: number | string | null; created_at: string }[] = []) =>
    toBatchRow(idea({ idea_versions: [{ id: "v", version_no: 1, jobs, reports }] }));

  assert.equal(withJobs([job("queued")]).status, "scanQueued");
  assert.equal(withJobs([job("running")]).status, "scanRunning");
  assert.equal(withJobs([job("failed")]).status, "scanFailed");
  const scanned = withJobs([job("done")], [{ id: "r1", kind: "preliminary", score: "72.00", created_at: "2026-12-10T12:00:00Z" }]);
  assert.equal(scanned.status, "scanned");
  assert.equal(scanned.sourcedScore, 72);
  assert.equal(scanned.canScan, false);
  assert.equal(scanned.canAccept, true);
  assert.equal(scanned.preliminaryReportId, "r1");
  const deep = withJobs([job("done"), job("running", "deep")], [{ id: "r1", kind: "preliminary", score: 72, created_at: "2026-12-10T12:00:00Z" }]);
  assert.equal(deep.status, "deepRunning");
  assert.equal(deep.canAccept, false);
});

const row = (id: string, prescreenScore: number | null, sourcedScore: number | null = null, canScan = true): BatchRow => ({
  ideaId: id,
  title: id,
  fileName: `${id}.pdf`,
  createdAt: `2026-12-10T10:00:0${id.length % 10}Z`,
  prescreenScore,
  criteria: {},
  flags: [],
  sourcedScore,
  status: sourcedScore === null ? "prescreened" : "scanned",
  canScan,
  canAccept: false,
  preliminaryReportId: null,
  fullReportId: null,
});

test("sıralama: ön eleme puanına göre azalan; puansız en sonda", () => {
  const rows = [row("a", 40), row("b", 80), row("c", null), row("d", 60)];
  assert.deepEqual(sortRows(rows, "prescreen").map((r) => r.ideaId), ["b", "d", "a", "c"]);
  // Girdi değişmez
  assert.deepEqual(rows.map((r) => r.ideaId), ["a", "b", "c", "d"]);
});

test("sıralama: kaynaklı puana göre yeniden sıralanır; kaynaklı puanı olmayanlar sonra (ön elemeye göre)", () => {
  const rows = [row("a", 90, 50), row("b", 80, 75), row("c", 95), row("d", 30)];
  assert.deepEqual(sortRows(rows, "sourced").map((r) => r.ideaId), ["b", "a", "c", "d"]);
  assert.deepEqual(sortRows(rows, "prescreen").map((r) => r.ideaId), ["c", "a", "b", "d"]);
});

test("seçim: varsayılan ilk 3 (taranabilir), en fazla 5", () => {
  assert.equal(DEFAULT_SCAN_SELECTION, 3);
  assert.equal(MAX_SCAN_SELECTION, 5);
  const rows = [row("a", 10), row("b", 90), row("c", 70, null, false), row("d", 50), row("e", 60), row("f", null)];
  assert.deepEqual(defaultSelection(rows), ["b", "e", "d"]);

  let selected: string[] = [];
  for (const id of ["a", "b", "c", "d", "e", "f", "g"]) selected = toggleSelection(selected, id);
  assert.deepEqual(selected, ["a", "b", "c", "d", "e"]);
  // Çıkarınca yer açılır
  selected = toggleSelection(selected, "b");
  selected = toggleSelection(selected, "g");
  assert.deepEqual(selected, ["a", "c", "d", "e", "g"]);
});

test("seçim: sunucu 0, 6 ve tekrarlı seçimi reddeder", () => {
  assert.deepEqual(checkSelection([]), { ok: false, error: "emptySelection" });
  assert.deepEqual(checkSelection(["1", "2", "3", "4", "5", "6"]), { ok: false, error: "tooMany" });
  assert.deepEqual(checkSelection(["1", "1"]), { ok: false, error: "duplicate" });
  assert.deepEqual(checkSelection(["1", "2", "3", "4", "5"]), { ok: true, ideaIds: ["1", "2", "3", "4", "5"] });
});

// ---------- CSV ----------

const names = { market: "Pazar", competition: "Rekabet", differentiation: "Farklılaşma", patent_risk: "Patent", funding: "Fon", feasibility: "Uygulanabilirlik" };

const labels: CsvLabels = {
  rank: "Sıra",
  title: "Fikir",
  fileName: "Dosya",
  prescreenScore: "Ön eleme",
  sourcedScore: "Kaynaklı puan",
  flags: "Bayraklar",
  status: "Durum",
  statuses: {
    prescreened: "Ön elemede",
    scanQueued: "q",
    scanRunning: "r",
    scanned: "Kaynaklı puan hazır",
    scanFailed: "f",
    deepRunning: "d",
    fullReady: "h",
    archived: "a",
  },
  basisNote: "Ön eleme: yalnızca belgeye dayalı, kaynaklı değil",
  formulaNote: "Kriterler ve formül (örnek)",
  criterion: (c) => `${c.custom?.name ?? names[c.key as keyof typeof names]} · ${c.importance === null ? `%${c.legacyWeightPct}` : `önem ${c.importance}`}`,
};

test("CSV: BOM, not satırı, başlık, sıra; tırnak ve formül hücreleri güvenli", () => {
  const rows = toBatchRow(idea({ title: '=HYPERLINK("x")', source_file_name: "a,b.pdf", values: [5, 4, 3, 2, 1, 5] }));
  const csv = toCsv([rows], criteriaColumns(null), labels);
  assert.ok(csv.startsWith('\uFEFF"Ön eleme: yalnızca belgeye dayalı, kaynaklı değil"\r\nKriterler ve formül (örnek)\r\n'));
  const lines = csv.trimEnd().split("\r\n");
  // Eski grup (kriter seti null): 6 hazır kriter, eski sabit ağırlıklar
  assert.equal(
    lines[2],
    "Sıra,Fikir,Dosya,Ön eleme,Kaynaklı puan,Pazar · %20,Rekabet · %20,Farklılaşma · %15,Patent · %15,Fon · %10,Uygulanabilirlik · %20,Bayraklar,Durum",
  );
  assert.match(lines[3], /^1,"'=HYPERLINK\(""x""\)","a,b\.pdf",\d+,,5,4,3,2,1,5,,Ön elemede$/);
  assert.equal(csvCell("-1+1"), "'-1+1");
  assert.equal(csvCell(-1), "-1");
});

// ---------- Sorgular: RLS'e uygun (kullanıcının istemcisi, sahiplik filtresi) ----------

type Call = { table: string; ops: [string, ...unknown[]][] };

/** Supabase sorgu kurucusunu taklit eder; çağrıları kaydeder. */
function fakeClient(result: { data?: unknown; count?: number; error?: { message: string } | null }) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const builder: Record<string, unknown> = {};
      for (const op of ["select", "eq", "in", "order", "limit", "insert", "update", "delete"]) {
        builder[op] = (...args: unknown[]) => {
          call.ops.push([op, ...args]);
          return builder;
        };
      }
      builder.maybeSingle = async () => ({ data: result.data ?? null, error: result.error ?? null });
      builder.then = (resolve: (value: unknown) => void) =>
        resolve({ data: result.data ?? null, count: result.count ?? null, error: result.error ?? null });
      return builder;
    },
  };
  return { client: client as never, calls };
}

const opsOf = (call: Call) => call.ops.map(([op]) => op);

test("sorgular: sadece okuma; grup id ve batch_id ile filtrelenir (RLS sahipliği sağlar)", async () => {
  const one = fakeClient({ data: { id: "b1", name: "Örnek grup", created_at: "2026-12-10T10:00:00Z" } });
  assert.equal((await getOwnBatch(one.client, "b1"))?.name, "Örnek grup");
  assert.equal(one.calls[0].table, "evaluation_batches");
  assert.deepEqual(one.calls[0].ops[1], ["eq", "id", "b1"]);

  const count = fakeClient({ count: 4 });
  assert.equal(await countBatchIdeas(count.client, "b1"), 4);
  assert.equal(count.calls[0].table, "ideas");
  assert.deepEqual(count.calls[0].ops[1], ["eq", "batch_id", "b1"]);

  const rows = fakeClient({ data: [idea()] });
  assert.equal((await getBatchRows(rows.client, "b1")).length, 1);
  assert.deepEqual(rows.calls[0].ops[1], ["eq", "batch_id", "b1"]);

  const candidates = fakeClient({
    data: [{ id: "i1", status: "draft", idea_versions: [{ id: "v1", version_no: 1, jobs: [{ type: "scan" }] }] }],
  });
  assert.deepEqual(await getScanCandidates(candidates.client, "b1", ["i1"]), [
    { ideaId: "i1", versionId: "v1", status: "draft", hasScan: true },
  ]);
  assert.deepEqual(candidates.calls[0].ops.slice(1), [
    ["eq", "batch_id", "b1"],
    ["in", "id", ["i1"]],
  ]);

  const list = fakeClient({ data: [] });
  await listOwnBatches(list.client);
  // Hiçbir sorgu yazma yapmaz; kullanıcı filtresi RLS'e bırakılır (owner_id = auth.uid())
  for (const call of [...one.calls, ...count.calls, ...rows.calls, ...candidates.calls, ...list.calls]) {
    assert.ok(!opsOf(call).some((op) => ["insert", "update", "delete"].includes(op)), call.table);
  }
});

test("sorgular: başkasının grubu (RLS boş döner) null; veritabanı hatası fırlatılır", async () => {
  assert.equal(await getOwnBatch(fakeClient({ data: null }).client, "b2"), null);
  await assert.rejects(getOwnBatch(fakeClient({ error: { message: "db down" } }).client, "b1"));
});

test("sorgular modülü service role (admin) istemcisi kullanmaz", () => {
  const source = readFileSync(join(import.meta.dirname, "queries.ts"), "utf8");
  assert.doesNotMatch(source, /createAdminClient|supabase\/admin|SECRET/);
});

test("migration: RLS açık, kullanıcı sadece kendi gruplarını görür, ideas izinleri genişlemez", () => {
  const sql = readFileSync(
    join(import.meta.dirname, "..", "..", "..", "..", "supabase", "migrations", "20261210000001_evaluation_batches.sql"),
    "utf8",
  );
  assert.match(sql, /alter table public\.evaluation_batches enable row level security;/);
  assert.match(sql, /for select to authenticated\s+using \(owner_id = \(select auth\.uid\(\)\)\)/);
  assert.match(sql, /for insert to authenticated\s+with check \(owner_id = \(select auth\.uid\(\)\)\)/);
  assert.doesNotMatch(sql, /grant (insert|update)[^;]*on public\.ideas/i);
  assert.doesNotMatch(sql, /\bupdate public\.ideas\b|\bdelete from\b/i);
});

// ---------- Metinler ----------

const webDir = join(import.meta.dirname, "..", "..", "..");
const messages = (locale: string) => JSON.parse(readFileSync(join(webDir, "messages", `${locale}.json`), "utf8"));

test("metinler: tr/en hata kodları, menü ve 'kaynaklı değil' uyarısı", () => {
  for (const locale of ["tr", "en"]) {
    const m = messages(locale);
    for (const code of [...BATCH_ERRORS, "acceptFailed"]) assert.equal(typeof m.Batches.errors[code], "string", `${locale}: ${code}`);
    assert.equal(typeof m.Nav.batches, "string");
  }
  assert.equal(messages("tr").Batches.basisNote, "Ön eleme: yalnızca belgeye dayalı, kaynaklı değil");
  assert.equal(messages("en").Batches.basisNote, "Pre-screening: based on the document only, not sourced");
});

// ---------- Demo belgeleri (tests/fixtures/batch; KURGUSAL) ----------

test("demo belgeleri: 6 belge (TR/EN, PDF/DOCX) okunur ve kurgusal olarak işaretli", async () => {
  const { extractDocumentText } = await import("../documents/extract.ts");
  const dir = join(webDir, "..", "tests", "fixtures", "batch");
  const expected: [string, "pdf" | "docx", RegExp][] = [
    ["01-guclu-akilli-sulama-tr.pdf", "pdf", /tasarruf oranını[\s\S]*Fikri Mülkiyet/],
    ["02-strong-clinic-scheduling-en.docx", "docx", /no-show prediction/],
    ["03-orta-kafe-stok-tr.docx", "docx", /StokKahve/],
    ["04-medium-pet-sitting-en.pdf", "pdf", /co-founders \(made-up\)/],
    ["05-zayif-sosyal-ag-tr.pdf", "pdf", /milyonlarca kullanıcıya/],
    ["06-weak-crypto-rewards-en.docx", "docx", /crypto token/],
  ];
  for (const [name, kind, pattern] of expected) {
    const result = await extractDocumentText(name, new Uint8Array(readFileSync(join(dir, name))));
    assert.ok(result.ok, name);
    if (!result.ok) continue;
    assert.equal(result.kind, kind, name);
    assert.match(result.text, pattern, name);
    assert.match(result.text, /ÖRNEK \/ KURGUSAL|EXAMPLE \/ MADE-UP/, `${name}: kurgusal uyarısı`);
  }
});

test("toplu tarama rotası global sınırı korur: skipUserQuota + jobCount, sıralı ekleme, globalLimit 429", () => {
  const source = readFileSync(join(import.meta.dirname, "..", "..", "app", "api", "batches", "[id]", "scan", "route.ts"), "utf8");
  assert.match(source, /skipUserQuota: true,\s+jobCount: candidates\.length/);
  assert.match(source, /for \(const candidate of candidates\)/);
  // Kota reddi: global sınır -> globalLimit, kurum kotası / bütçesi -> orgLimit (429)
  assert.match(source, /if \(error === "globalLimit"\) return "globalLimit";/);
  assert.match(source, /if \(!quota\.ok\) return batchFail\(batchQuotaError\(quota\.error\)\);/);
  assert.doesNotMatch(source, /skipQuota/);
  const server = readFileSync(join(import.meta.dirname, "server.ts"), "utf8");
  assert.match(server, /globalLimit: 429/);
  assert.match(server, /orgLimit: 429/);
});

// ---------- Belge isteği: tek istek, paralel çağrılar, durum akışı ----------

test("akış: NDJSON olayları parça parça gelse de okunur; 'done' olmadan biterse null", async () => {
  const events: BatchDocumentEvent[] = [
    { type: "summarized" },
    { type: "done", status: "error", error: "notAnIdea", reason: "Örnek gerekçe" },
  ];
  const bytes = new Uint8Array(events.flatMap((e) => [...encodeEvent(e)]));
  // Satırları ortadan bölen parçalar (ağdan böyle gelebilir)
  const chunks = [bytes.slice(0, 7), bytes.slice(7, 30), bytes.slice(30)];
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(chunk));
      controller.close();
    },
  });
  const seen: string[] = [];
  const done = await readEvents(stream, (event) => seen.push(event.type));
  assert.deepEqual(seen, ["summarized", "done"]);
  assert.deepEqual(done, events[1]);

  const cut = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encodeEvent({ type: "summarized" }));
      controller.close();
    },
  });
  assert.equal(await readEvents(cut, () => {}), null);
});

test("belge rotası: özet ve ön eleme AYNI ANDA, ikisi de Lite ile başlar (Flash günlük kotası); eski rotalar yok", () => {
  const api = join(import.meta.dirname, "..", "..", "app", "api", "batches", "[id]");
  const source = readFileSync(join(api, "documents", "route.ts"), "utf8");
  assert.match(source, /Promise\.allSettled\(\[summaryTask, prescreenTask\]\)/);
  assert.match(source, /batchModel\("document_summary", "batch-summarize", \{ liteFirst: true, userId: auth\.userId \}\)/);
  assert.match(source, /batchModel\("prescreen", "batch-prescreen", \{ liteFirst: true, userId: auth\.userId \}\)/);
  assert.match(source, /application\/x-ndjson/);
  // Süre logu: içerik ve dosya adı yok
  assert.match(source, /console\.info\("\[batch-documents\] süre", JSON\.stringify\(\{ \.\.\.timings/);
  assert.doesNotMatch(source, /timings\.(fileName|text)\s*=/);
  for (const old of ["summarize", "prescreen"]) {
    assert.throws(() => readFileSync(join(api, old, "route.ts")), `${old} rotası kaldırılmış olmalı`);
  }
});

test("metinler: 'belirtilmemiş' açıklaması koddaki sabit puanlarla aynı (tr/en)", async () => {
  const { NOT_STATED_VALUE } = await import("@sra/agents");
  const twos = Object.entries(NOT_STATED_VALUE).filter(([, v]) => v === 2).map(([k]) => k).sort();
  const threes = Object.entries(NOT_STATED_VALUE).filter(([, v]) => v === 3).map(([k]) => k).sort();
  assert.deepEqual(twos, ["differentiation", "feasibility", "market"]);
  assert.deepEqual(threes, ["competition", "funding", "patent_risk"]);
  assert.match(messages("tr").Batches.detail.notStatedLegend, /pazar, farklılaşma ve uygulanabilirlik 2; rekabet, patent riski ve fon 3/);
  assert.match(messages("en").Batches.detail.notStatedLegend, /market, differentiation and feasibility 2; competition, patent risk and funding 3/);
});

test("belge rotası: kayıtlar createBatchIdeaRecord ile (service role, yeniden deneme, ayrıntılı log); kullanıcı istemcisiyle yazma yok", () => {
  const source = readFileSync(join(import.meta.dirname, "..", "..", "app", "api", "batches", "[id]", "documents", "route.ts"), "utf8");
  assert.match(source, /createBatchIdeaRecord\(createAdminClient\(\), \{\s+userId: auth\.userId,\s+batchId: batch\.id,/);
  assert.doesNotMatch(source, /auth\.supabase\s*\.from\(/);
});

test("tarayıcı: bağlantı kopması 'connectionLost' (sunucu logunda görünmeyen durum ayrı mesaj alır)", () => {
  const source = readFileSync(join(import.meta.dirname, "..", "..", "components", "batches", "BatchUpload.tsx"), "utf8");
  assert.match(source, /if \(!done\) return update\(item\.key, \{ status: "error", error: "connectionLost" \}\)/);
  assert.doesNotMatch(source.slice(source.indexOf("async function processItem")), /error: "createFailed"/);
});

// ---------- Kriter seti: sütunlar, CSV, form taslağı ----------

const criteriaSet: BatchCriteriaSet = [
  { key: "market", importance: 5 },
  { key: "funding", importance: 1 },
  { key: "custom_1", name: "+Sosyal etki", description: "Örnek açıklama", importance: 4 },
];

/** Kriter setiyle puanlanmış ÖRNEK ön eleme (toplamı kod hesaplar) */
const setPrescreen = (values: number[], stated: boolean[]) => {
  const criteria = criteriaSet.map((c, i) => ({
    criterion: c.key,
    value: values[i],
    rationale: "Örnek gerekçe.",
    flags: [],
    stated: stated[i],
    importance: c.importance,
  }));
  const { score, band, formula } = computeBatchScore(criteriaSet, criteria.map((c) => ({ key: c.criterion, value: c.value })));
  return { score, band, formula, criteria_set: criteriaSet, criteria, flags: [] };
};

test("kriter sütunları: setin sırasıyla, önemleriyle; eski grupta 6 hazır kriter ve sabit ağırlıklar", () => {
  assert.deepEqual(
    criteriaColumns(criteriaSet).map((c) => [c.key, c.importance, c.custom?.name ?? null]),
    [
      ["market", 5, null],
      ["funding", 1, null],
      ["custom_1", 4, "+Sosyal etki"],
    ],
  );
  const legacy = criteriaColumns(null);
  assert.deepEqual(
    legacy.map((c) => c.key),
    ["market", "competition", "differentiation", "patent_risk", "funding", "feasibility"],
  );
  assert.deepEqual(
    legacy.map((c) => c.legacyWeightPct),
    [20, 20, 15, 15, 10, 20],
  );
  assert.ok(legacy.every((c) => c.importance === null && c.custom === null));
});

test("kriter seti: tablo ve CSV grubun sütunlarını kullanır; belirtilmemiş '*'; özel kriter adı formül hücresi olamaz", () => {
  const strong = toBatchRow(idea({ prescreen: setPrescreen([5, 1, 4], [true, true, true]) }));
  const weak = toBatchRow(idea({ prescreen: setPrescreen([2, 5, 2], [true, true, false]) }));
  // Σ(önem × 4) = 40. Güçlü: (5×4 + 1×0 + 4×3) / 40 × 100 = 80; zayıf: (5×1 + 1×4 + 4×1) / 40 × 100 = 32,5 -> 33
  assert.equal(strong.prescreenScore, 80);
  assert.equal(weak.prescreenScore, 33);
  assert.deepEqual(
    sortRows([weak, strong], "prescreen").map((r) => r.prescreenScore),
    [80, 33],
  );
  const csv = toCsv(sortRows([weak, strong], "prescreen"), criteriaColumns(criteriaSet), labels);
  const lines = csv.trimEnd().split("\r\n");
  assert.equal(lines[2], "Sıra,Fikir,Dosya,Ön eleme,Kaynaklı puan,Pazar · önem 5,Fon · önem 1,'+Sosyal etki · önem 4,Bayraklar,Durum");
  assert.match(lines[3], /^1,[^,]+,[^,]+,80,,5,1,4,,Ön elemede$/);
  assert.match(lines[4], /^2,[^,]+,[^,]+,33,,2,5,2\*,,Ön elemede$/);
});

test("form taslağı: varsayılan 6 hazır kriter Orta; en fazla 4 özel, toplam 10; anahtarlar koddan", () => {
  const draft = initialCriteriaDraft();
  assert.equal(selectedCount(draft), 6);
  assert.ok(Object.values(draft.presets).every((p) => p.enabled && p.importance === 3));
  const check = checkCriteriaDraft(draft);
  assert.ok(check.ok);
  assert.equal(check.set.length, 6);

  const custom = (n: number) => ({ id: `id-${n}`, name: `Örnek ${n}`, description: "Örnek açıklama", importance: 3 });
  const full = { ...draft, custom: [1, 2, 3, 4].map(custom) };
  assert.equal(selectedCount(full), 10);
  assert.equal(canAddCustom(full), false);
  assert.ok(checkCriteriaDraft(full).ok);
  assert.deepEqual(
    (draftToRawSet(full) as { key: string }[]).slice(6).map((c) => c.key),
    ["custom_1", "custom_2", "custom_3", "custom_4"],
  );
  // Bir hazır kriter kapatılınca (9) yeniden açılabilir; 4 özel dolu olduğu için yeni özel eklenemez
  const nine = { ...full, presets: { ...full.presets, market: { enabled: false, importance: 3 } } };
  assert.equal(canEnablePreset(nine, "market"), true);
  assert.equal(canAddCustom(nine), false);

  const none: typeof draft = {
    custom: [],
    presets: Object.fromEntries(Object.keys(draft.presets).map((k) => [k, { enabled: false, importance: 3 }])) as typeof draft.presets,
  };
  assert.deepEqual(checkCriteriaDraft(none), { ok: false, error: "none" });
  assert.ok(checkCriteriaDraft({ ...none, custom: [custom(1)] }).ok, "tek özel kriter yeterli");
  assert.deepEqual(checkCriteriaDraft({ ...draft, custom: [{ ...custom(1), name: "" }] }), { ok: false, error: "text" });
  assert.deepEqual(checkCriteriaDraft({ ...draft, custom: [{ ...custom(1), name: "<x>" }] }), { ok: false, error: "text" });
  assert.deepEqual(checkCriteriaDraft({ ...draft, custom: [custom(1), { ...custom(2), name: "örnek 1" }] }), { ok: false, error: "duplicate" });
  assert.deepEqual(checkCriteriaDraft({ ...draft, custom: [1, 2, 3, 4, 5].map(custom) }), { ok: false, error: "tooMany" });
});

test("grup açma rotası: kriter seti sunucuda zod ile doğrulanır; yoksa varsayılan set", () => {
  const source = readFileSync(join(import.meta.dirname, "..", "..", "app", "api", "batches", "route.ts"), "utf8");
  assert.match(source, /criteria: BatchCriteriaSetSchema\.optional\(\)/);
  assert.match(source, /criteria: parsed\.data\.criteria \?\? DEFAULT_CRITERIA_SET,/);
  // Bölge: gövdeden (yoksa TR); sütun yoksa bölgesiz tekrar (withRegionFallback)
  assert.match(source, /market_region: MarketRegionBodySchema/);
  assert.match(source, /\.\.\.\(withRegion \? \{ market_region: region \} : \{\}\)/);
  // Kullanıcının oturumuyla (RLS), service role değil
  assert.doesNotMatch(source, /createAdminClient/);
});

test("belge rotası: ön eleme grubun kriter setiyle (eski grupta null)", () => {
  const source = readFileSync(join(import.meta.dirname, "..", "..", "app", "api", "batches", "[id]", "documents", "route.ts"), "utf8");
  assert.match(source, /prescreenDocument\(\{ text, locale, criteria: batch\.criteria \}/);
});

test("sorgular: grup kriter setiyle okunur; null eski grup; bozuk set hata", async () => {
  const withSet = fakeClient({ data: { id: "b1", name: "Örnek", created_at: "2026-12-16T10:00:00Z", criteria: criteriaSet } });
  const batch = await getOwnBatch(withSet.client, "b1");
  assert.deepEqual(batch?.criteria, criteriaSet);
  assert.match(String(withSet.calls[0].ops[0][1]), /criteria/);
  const legacy = await getOwnBatch(fakeClient({ data: { id: "b1", name: "Örnek", created_at: "2026-12-16T10:00:00Z", criteria: null } }).client, "b1");
  assert.equal(legacy?.criteria, null);
  await assert.rejects(getOwnBatch(fakeClient({ data: { id: "b1", name: "x", created_at: "x", criteria: [{ key: "x" }] } }).client, "b1"));
});

test("migration (kriterler): additive, şekil kontrolü, değişmezlik, insert izni criteria; update izni ve RLS değişmez", () => {
  const sql = readFileSync(
    join(import.meta.dirname, "..", "..", "..", "..", "supabase", "migrations", "20261216000001_batch_criteria.sql"),
    "utf8",
  );
  assert.match(sql, /add column criteria jsonb/);
  assert.doesNotMatch(sql, /criteria jsonb not null/);
  assert.match(sql, /check \(public\.evaluation_batch_criteria_valid\(criteria\)\)/);
  assert.match(sql, /before update of criteria on public\.evaluation_batches/);
  assert.match(sql, /grant insert \(criteria\) on public\.evaluation_batches to authenticated;/);
  assert.doesNotMatch(sql, /grant [^;]*update[^;]*to authenticated/i);
  assert.doesNotMatch(sql, /(drop|alter) policy|disable row level security|\bupdate public\.|delete from/i);
  assert.doesNotMatch(sql, /on public\.ideas/);
});

test("metinler (kriterler): tr/en aynı anahtarlar; 5 önem seviyesi; formül notu", () => {
  const keys = (o: Record<string, unknown>, prefix = ""): string[] =>
    Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? keys(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`]));
  assert.deepEqual(keys(messages("tr").Batches.criteria).sort(), keys(messages("en").Batches.criteria).sort());
  assert.deepEqual(Object.values(messages("tr").Batches.criteria.levels), ["Düşük", "Az", "Orta", "Yüksek", "Çok yüksek"]);
  assert.match(messages("tr").Batches.criteria.formulaNote, /Σ\(önem × \(puan − 1\)\) \/ Σ\(önem × 4\) × 100/);
  assert.match(messages("en").Batches.criteria.formulaNote, /Σ\(importance × \(score − 1\)\) \/ Σ\(importance × 4\) × 100/);
  for (const code of ["none", "tooMany", "duplicate", "text"]) {
    assert.equal(typeof messages("tr").Batches.criteria.errors[code], "string");
    assert.equal(typeof messages("en").Batches.criteria.errors[code], "string");
  }
});
