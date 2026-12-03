import { ReportLanguageSchema, type ReportLanguage } from "@sra/shared";

// İşin (tarama, iyileştirme, derin araştırma) rapor dili. Saf: jobs.ts ve rotalar
// kullanır, node --test ile sınanır.
//   - Web arayüzü tr/en'dir (routing.locales) ve isteğe locale koymaz ya da tr/en koyar.
//   - Mobil arayüz es/ru ise locale: "es" | "ru" gönderir; rapor o dilde yazılır.
//   - locale yoksa profildeki varsayılan rapor dili (tr/en), o da okunamazsa tr.

/** İstek gövdelerindeki isteğe bağlı locale alanı */
export const JobLocaleSchema = ReportLanguageSchema.optional();

export function jobReportLanguage(requested: ReportLanguage | undefined, profileLanguage: unknown): ReportLanguage {
  if (requested) return requested;
  // Profil sütunu tr/en kısıtlıdır (web ile ortak tercih)
  return profileLanguage === "en" ? "en" : "tr";
}
