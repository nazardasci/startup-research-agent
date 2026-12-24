import { createClient } from "@supabase/supabase-js";
import { PreliminaryReportSchema } from "@sra/shared";
import { loadWorkerEnv } from "./env.ts";
import { rescoreJob } from "./rescore.ts";
import { loadAgentOutputs } from "./store.ts";

// Sadece okur: son N tamamlanmış taramanın kayıtlı ajan çıktılarından kod hesaplı
// kriterleri (rekabet, patent riski, fon, pazar üst sınırı) puanlama sürüm 2
// kurallarıyla hesaplar ve eski/yeni tabloyu yazdırır. Model çağırmaz, veritabanına
// yazmaz. Eski çıktılarda direct/relation/fit etiketi yoksa "etiket yok", bulgularda
// provider_count etiketi yoksa "provider_count yok" yazar. "dayanak" sütunu: rekabette doğrudan
// rakip sayısı mı sağlayıcı sayısı mı (hangi ajanın bulgusu) kullanıldı; patentte gerekçeli
// satır sayısı ve gerekçesiz olduğu için "similar" sayılan "same" satırları.
//
//   npm run rescore-compare --workspace=@sra/worker -- --limit 10
//
// Yazdırılan: işin id'sinin ilk 8 karakteri, kriter, puanlar, sayımlar. Fikir metni ve anahtar yazılmaz.

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

try {
  loadWorkerEnv();
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

const limit = Math.min(100, Math.max(1, Number(arg("--limit") ?? 10) || 10));
const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});

const { data: jobs, error } = await db
  .from("jobs")
  .select("id, status, created_at")
  .eq("type", "scan")
  .in("status", ["done", "partial"])
  .order("created_at", { ascending: false })
  .limit(limit);
if (error) {
  console.error(`İşler okunamadı: ${error.message}`);
  process.exit(1);
}

const lines: string[][] = [["iş", "kriter", "eski", "yeni", "fark", "dayanak", "not"]];
let changed = 0;
let total = 0;
for (const job of jobs ?? []) {
  const { outputs } = await loadAgentOutputs(db, job.id);
  const { data: report } = await db.from("reports").select("content").eq("job_id", job.id).eq("kind", "preliminary").maybeSingle();
  const parsed = report ? PreliminaryReportSchema.safeParse(report.content) : null;
  for (const row of rescoreJob(outputs, parsed?.success ? parsed.data.scores : null)) {
    total++;
    const diff = row.old !== null && row.new !== null ? row.new - row.old : null;
    if (diff) changed++;
    lines.push([
      String(job.id).slice(0, 8),
      row.criterion,
      row.old === null ? "-" : String(row.old),
      row.new === null ? "-" : String(row.new),
      diff === null ? "-" : diff > 0 ? `+${diff}` : String(diff),
      row.basis,
      row.note,
    ]);
  }
}

const widths = lines[0].map((_, i) => Math.max(...lines.map((l) => l[i].length)));
for (const line of lines) console.log(line.map((cell, i) => cell.padEnd(widths[i])).join("  "));
console.log(`\n${jobs?.length ?? 0} iş, ${total} satır, ${changed} puan değişir. (Sadece okundu; hiçbir şey yazılmadı.)`);
