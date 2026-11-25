import "server-only";
import { FullReportSchema, type FullReport } from "@sra/shared";
import { localizeWithTexts, pdfPathFor, type ReportLocale } from "@/lib/reports/localize";
import { getScoreBand, type ScoreBand } from "@/lib/score";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Detaylı rapor (reports, kind "full"): sayfa ve PDF route'u aynı okumayı kullanır.
// RLS: kullanıcı sadece kendi fikrinin raporunu okur. Paylaşım linkinde
// (giriş yok) link doğrulandıktan sonra service role ile okunur (asAdmin).
// İçerik arayüz dilinde döner (önbellekteki çeviri); çeviri yoksa orijinal
// döner ve needsTranslation true olur.

export type FullReportRecord = {
  id: string;
  kind: "full";
  score: number;
  band: ScoreBand;
  /** Arayüz dilindeki içerik (çeviri yoksa orijinal) */
  content: FullReport;
  /** Rapor bu dilde değil ve çevirisi henüz yok */
  needsTranslation: boolean;
  /** Bu dilin PDF'i (reports.pdf_paths[locale]) */
  pdfPath: string | null;
  createdAt: string;
  ideaId: string;
  ideaTitle: string;
};

export type ReportLookup =
  | { status: "full"; report: FullReportRecord }
  | { status: "preliminary"; ideaId: string }
  | { status: "notFound" };

type Row = {
  id: string;
  kind: string;
  score: number | string | null;
  content: unknown;
  translations: unknown;
  pdf_paths: unknown;
  created_at: string;
  idea_versions: { idea_id: string; ideas: { title: string } | null } | null;
};

const REPORT_COLUMNS =
  "id, kind, score, content, translations, pdf_paths, created_at, idea_versions ( idea_id, ideas ( title ) )";

export async function getReport(
  id: string,
  locale: ReportLocale,
  /** client: istek istemcisi (mobil Bearer, lib/supabase/request.ts); verilmezse çerez istemcisi */
  options: { asAdmin?: boolean; client?: SupabaseClient } = {},
): Promise<ReportLookup> {
  const supabase = options.asAdmin ? createAdminClient() : (options.client ?? (await createClient()));
  const { data, error } = await supabase.from("reports").select(REPORT_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error("Rapor yüklenemedi");
  const row = data as unknown as Row | null;
  if (!row?.idea_versions) return { status: "notFound" };
  if (row.kind === "preliminary") return { status: "preliminary", ideaId: row.idea_versions.idea_id };
  const parsed = FullReportSchema.safeParse(row.content);
  if (row.kind !== "full" || row.score === null || !parsed.success) return { status: "notFound" };
  const score = Number(row.score);
  const title = row.idea_versions.ideas?.title ?? "";
  const local = localizeWithTexts(parsed.data, row.translations, locale, FullReportSchema);
  return {
    status: "full",
    report: {
      id: row.id,
      kind: "full",
      score,
      band: getScoreBand(score),
      content: local.content,
      needsTranslation: local.needsTranslation,
      // Çeviri eksikse eski PDF kullanılmaz (başlığı eski dilde kalabilir)
      pdfPath: local.needsTranslation ? null : pdfPathFor(row.pdf_paths, locale),
      createdAt: row.created_at,
      ideaId: row.idea_versions.idea_id,
      ideaTitle: local.texts[title] ?? title,
    },
  };
}

/** Kaynak adresinin kısa gösterimi (alan adı); geçersizse adresin kendisi */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
