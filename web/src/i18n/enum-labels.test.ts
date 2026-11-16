import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  AgentNameSchema,
  CriterionSchema,
  IdeaStageSchema,
  RecommendationSchema,
  ReportFlagSchema,
} from "@sra/shared";
import { AGENTS } from "../lib/jobs/progress.ts";

// Veritabanında kod olarak duran sabit etiketler (bayrak, öneri, kriter, durum,
// ajan, aşama) ekranda ham görünmesin: her kodun iki dilde de çevirisi olmalı.
// Modelin yazdığı İngilizce etiketler kullanılmaz; ekran bu kodları çevirir.

type Messages = { [key: string]: string | Messages };
const webDir = join(import.meta.dirname, "..", "..");
const load = (locale: string) => JSON.parse(readFileSync(join(webDir, "messages", `${locale}.json`), "utf8")) as Messages;

function get(messages: Messages, path: string): unknown {
  return path.split(".").reduce<unknown>((node, key) => (node as Messages | undefined)?.[key], messages);
}

const GROUPS: [string, readonly string[]][] = [
  ["IdeaDetailPage.report.flag", ReportFlagSchema.options],
  ["IdeaDetailPage.report.choice", RecommendationSchema.options],
  ["IdeaDetailPage.report.criterion", CriterionSchema.options],
  ["IdeaDetailPage.report.agents", AgentNameSchema.options],
  ["IdeaDetailPage.progress.agents", AGENTS],
  ["IdeaDetailPage.progress.runStatus", ["waiting", "running", "done", "partial", "failed"]],
  ["IdeaDetailPage.jobStatus", ["queued", "running", "done", "partial", "failed"]],
  ["IdeaDetailPage.jobType", ["scan", "deep"]],
  ["Dashboard.recent.kind", ["preliminary", "full"]],
  ["Score.bands", ["good", "medium", "weak"]],
  ["IdeaFlow.stages", IdeaStageSchema.options],
];

test("her kodun tr ve en çevirisi var ve kodun kendisi değil", () => {
  const missing: string[] = [];
  for (const locale of ["tr", "en"]) {
    const messages = load(locale);
    for (const [group, codes] of GROUPS) {
      for (const code of codes) {
        const value = get(messages, `${group}.${code}`);
        if (typeof value !== "string" || !value.trim() || value === code) missing.push(`${locale}: ${group}.${code}`);
      }
    }
  }
  assert.deepEqual(missing, []);
});
