import { test } from "node:test";
import assert from "node:assert/strict";
import { getModel, selectLlmForUser, type AgentModel, type ModelEnv } from "@sra/agents";
import type { Logger } from "./log.ts";
import type { ScanJobDeps } from "./scan-job.ts";
import type { JobRow, JobStore } from "./store.ts";
import { depsForJob } from "./worker.ts";

// İşin sahibine göre sağlayıcı (SRA_CLAUDE_USER_IDS). Ağ isteği yok; id'ler ve
// anahtarlar ÖRNEKTİR.

const OWNER = "11111111-aaaa-4bbb-8ccc-000000000001";
const OTHER = "22222222-aaaa-4bbb-8ccc-000000000002";
const env = (ids?: string): ModelEnv => ({
  GOOGLE_GENERATIVE_AI_API_KEY: "test-google",
  GROQ_API_KEY: "test-groq",
  SRA_LLM_PROVIDER: "anthropic",
  ANTHROPIC_API_KEY: "test-anthropic",
  SRA_CLAUDE_USER_IDS: ids,
});

const job = { id: "job-1", idea_version_id: "v1", type: "scan" } as JobRow;

function setup(ids: string | undefined, owner: string | null | Error, orgClaude: boolean | Error = false) {
  const lines: { message: string; fields?: Record<string, unknown> }[] = [];
  const log: Logger = {
    info: (message, fields) => void lines.push({ message, fields }),
    warn: () => {},
    error: (message) => void lines.push({ message }),
  };
  const store = {
    loadJobOwner: async () => {
      if (owner instanceof Error) throw owner;
      return owner;
    },
    loadOwnerOrgClaude: async () => {
      if (orgClaude instanceof Error) throw orgClaude;
      return orgClaude;
    },
  } as unknown as JobStore;
  const makeMain = (e: ModelEnv) => () => getModel("main", e) as AgentModel;
  const base = selectLlmForUser(null, env(ids)).env;
  const deps = {
    store,
    log,
    makeMainModel: makeMain(base),
    modelsForOwner: (ownerId: string | null, context?: { orgClaudeEnabled?: boolean }) => {
      const s = selectLlmForUser(ownerId, env(ids), context);
      return { provider: s.provider, reason: s.reason, deps: { makeMainModel: makeMain(s.env) } };
    },
  } as unknown as ScanJobDeps;
  return { deps, lines };
}

const mainModelId = async (deps: ScanJobDeps) => deps.makeMainModel(() => {}, () => {}).modelId;

test("iş sahibi listedeyse Claude; log id'nin sadece ilk 8 karakteri", async () => {
  const { deps, lines } = setup(`${OTHER},${OWNER}`, OWNER);
  const jobDeps = await depsForJob(job, deps);
  assert.equal(await mainModelId(jobDeps), "claude-sonnet-5-5");
  const line = lines.find((l) => l.message === "model sağlayıcı seçildi");
  assert.deepEqual(line?.fields, { job: "job-1", user: "11111111", provider: "anthropic", reason: "allowed_user" });
  assert.ok(!JSON.stringify(lines).includes(OWNER));
});

test("iş sahibi listede değilse legacy (Gemini zinciri)", async () => {
  const { deps, lines } = setup(OTHER, OWNER);
  assert.equal(await mainModelId(await depsForJob(job, deps)), "gemini-3.5-flash");
  assert.equal(lines.find((l) => l.message === "model sağlayıcı seçildi")?.fields?.reason, "not_allowed");
});

test("liste boşsa kimse Claude kullanmaz; sahip okunamazsa legacy", async () => {
  for (const ids of [undefined, ""]) {
    const { deps, lines } = setup(ids, OWNER);
    assert.equal(await mainModelId(await depsForJob(job, deps)), "gemini-3.5-flash");
    assert.equal(lines.find((l) => l.message === "model sağlayıcı seçildi")?.fields?.reason, "not_allowed");
  }
  const { deps, lines } = setup(OWNER, new Error("ağ hatası"));
  assert.equal(await mainModelId(await depsForJob(job, deps)), "gemini-3.5-flash");
  assert.ok(lines.some((l) => l.message === "iş sahibi / kurumu okunamadı; legacy model"));
  assert.equal(lines.find((l) => l.message === "model sağlayıcı seçildi")?.fields?.reason, "no_user");
});

test("kurum: sahibin kurumu claude_enabled ise Claude (allowed_org); kurum okunamazsa legacy", async () => {
  const { deps, lines } = setup(OTHER, OWNER, true);
  assert.equal(await mainModelId(await depsForJob(job, deps)), "claude-sonnet-5-5");
  assert.equal(lines.find((l) => l.message === "model sağlayıcı seçildi")?.fields?.reason, "allowed_org");
  const off = setup(OTHER, OWNER, false);
  assert.equal(await mainModelId(await depsForJob(job, off.deps)), "gemini-3.5-flash");
  assert.equal(off.lines.find((l) => l.message === "model sağlayıcı seçildi")?.fields?.reason, "not_allowed");
  const broken = setup(OTHER, OWNER, new Error("ağ hatası"));
  assert.equal(await mainModelId(await depsForJob(job, broken.deps)), "gemini-3.5-flash");
});
