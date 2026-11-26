import "server-only";
import { after } from "next/server";
import { dispatchWorkerWorkflow } from "./worker-dispatch";

/**
 * Kuyruğa iş yazıldıktan sonra çağrılır: yanıt gönderildikten sonra (after)
 * GitHub Actions worker'ını tetikler. İsteği bekletmez; hata kullanıcıya
 * gösterilmez, sadece sunucu loguna yazılır. Env yoksa sessizce atlanır.
 * Laptop worker'ı ve 15 dakikalık zamanlanmış çalıştırma yedek olarak kalır.
 */
export function triggerWorker(): void {
  after(async () => {
    try {
      await dispatchWorkerWorkflow(process.env);
    } catch (error) {
      console.error("[trigger-worker]", error instanceof Error ? error.message : String(error));
    }
  });
}
