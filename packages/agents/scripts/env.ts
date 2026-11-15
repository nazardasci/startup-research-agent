import { existsSync } from "node:fs";
import { resolve } from "node:path";

// Script'ler için ortam dosyasını yükler (worker/.env.local, yoksa web/.env.local).
// Değerleri process.env'e koyar; hiçbir değeri yazdırmaz, sadece dosya yolunu.
export function loadEnv(explicitPath?: string): string {
  const root = resolve(import.meta.dirname, "../../..");
  const candidates = explicitPath
    ? [resolve(process.cwd(), explicitPath)]
    : [resolve(root, "worker/.env.local"), resolve(root, "web/.env.local")];

  const envFile = candidates.find((path) => existsSync(path));
  if (!envFile) {
    console.log("Ortam dosyası bulunamadı (worker/.env.local veya web/.env.local).");
    process.exit(1);
  }
  process.loadEnvFile(envFile);
  console.log(`Ortam dosyası: ${envFile.replace(root, ".")}`);
  return envFile;
}
