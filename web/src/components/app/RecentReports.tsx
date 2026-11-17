import { getFormatter, getTranslations } from "next-intl/server";
import ScoreMeter from "@/components/ScoreMeter";
import { Link } from "@/i18n/navigation";
import { getRecentReports } from "@/lib/data/reports";

// "Son raporlar" listesi. Veritabanı okuduğu için <Suspense> içinde kullanılır.
export default async function RecentReports({ limit = 5 }: { limit?: number }) {
  const t = await getTranslations("Dashboard.recent");
  const format = await getFormatter();
  const { reports, error } = await getRecentReports(limit);

  if (error) {
    return (
      <p role="alert" className="border-y border-border py-6 text-muted-foreground">
        {t("loadError")}
      </p>
    );
  }

  if (reports.length === 0) {
    return <p className="border-y border-border py-6 text-muted-foreground">{t("empty")}</p>;
  }

  return (
    <ul className="divide-y divide-border border-y border-border">
      {reports.map((report) => (
        <li key={report.id}>
          <Link
            // Ön rapor ve kararı fikir sayfasında; detaylı rapor kendi sayfasında
            href={report.kind === "full" || !report.ideaId ? `/reports/${report.id}` : `/ideas/${report.ideaId}`}
            className="flex flex-col gap-1 rounded-sm py-4 hover:bg-accent/40 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
          >
            <span className="min-w-0">
              <span className="block truncate font-medium text-foreground">
                {report.ideaTitle ?? t("untitled")}
              </span>
              <span className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <span
                  className={
                    report.kind === "full"
                      ? "rounded-sm px-1.5 py-0.5 text-xs font-medium text-brand ring-1 ring-brand/40"
                      : "rounded-sm bg-surface-2 px-1.5 py-0.5 text-xs text-foreground"
                  }
                >
                  {t(`kind.${report.kind}`)}
                </span>
                {format.dateTime(new Date(report.createdAt), { dateStyle: "medium" })}
              </span>
            </span>
            {report.score !== null ? (
              <ScoreMeter score={report.score} size="sm" />
            ) : (
              <span className="text-sm text-muted-foreground">{t("noScore")}</span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}
