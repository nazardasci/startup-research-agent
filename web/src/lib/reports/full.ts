import "server-only";
import { FullReportSchema, type FullReport } from "@sra/shared";
import { getScoreBand, type ScoreBand } from "@/lib/score";
import { createClient } from "@/lib/supabase/server";

// Detaylı rapor (reports, kind "full"): sayfa ve PDF route'u aynı okumayı kullanır.
// RLS: kullanıcı sadece kendi fikrinin raporunu okur.

export type FullReportRecord = {
  id: string;
  kind: "full";
  score: number;
  band: ScoreBand;
  content: FullReport;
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
  pdf_path: string | null;
  created_at: string;
  idea_versions: { idea_id: string; ideas: { title: string } | null } | null;
};

export async function getReport(id: string): Promise<ReportLookup> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("reports")
    .select("id, kind, score, content, pdf_path, created_at, idea_versions ( idea_id, ideas ( title ) )")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("Rapor yüklenemedi");
  const row = data as unknown as Row | null;
  if (!row?.idea_versions) return { status: "notFound" };
  if (row.kind === "preliminary") return { status: "preliminary", ideaId: row.idea_versions.idea_id };
  const parsed = FullReportSchema.safeParse(row.content);
  if (row.kind !== "full" || row.score === null || !parsed.success) return { status: "notFound" };
  const score = Number(row.score);
  return {
    status: "full",
    report: {
      id: row.id,
      kind: "full",
      score,
      band: getScoreBand(score),
      content: parsed.data,
      pdfPath: row.pdf_path,
      createdAt: row.created_at,
      ideaId: row.idea_versions.idea_id,
      ideaTitle: row.idea_versions.ideas?.title ?? "",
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

