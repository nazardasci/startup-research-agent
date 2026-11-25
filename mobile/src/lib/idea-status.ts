// Fikirler listesindeki durum (saf; test edilir). Kaynak: ideas.status
// (kararı karar API'si yazar) ve son sürümün son işi + ön raporu.

export type IdeaListStatus = "queued" | "scanning" | "reportReady" | "noReport" | "failed" | "accepted" | "rejected";

export type IdeaRow = {
  id: string;
  title: string;
  status: string;
  created_at: string;
  idea_versions:
    | {
        version_no: number;
        jobs: { status: string; type: string; created_at: string }[] | null;
        reports: { kind: string }[] | null;
      }[]
    | null;
};

export type IdeaListItem = { id: string; title: string; createdAt: string; status: IdeaListStatus };

const latest = <T>(items: T[], key: (item: T) => number) => [...items].sort((a, b) => key(b) - key(a))[0];

export function ideaStatus(row: IdeaRow): IdeaListStatus {
  if (row.status === "accepted") return "accepted";
  // Karar API'si elenen fikri arşivler (ideas.status = "archived")
  if (row.status === "rejected" || row.status === "archived") return "rejected";
  const version = latest(row.idea_versions ?? [], (v) => v.version_no);
  const job = version && latest(version.jobs ?? [], (j) => Date.parse(j.created_at));
  if (!job || job.status === "queued") return "queued";
  if (job.status === "running") return "scanning";
  if (job.status === "failed") return "failed";
  return version.reports?.some((r) => r.kind === "preliminary") ? "reportReady" : "noReport";
}

export const toIdeaItem = (row: IdeaRow): IdeaListItem => ({
  id: row.id,
  title: row.title,
  createdAt: row.created_at,
  status: ideaStatus(row),
});
