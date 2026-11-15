import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { z } from "zod";
import ActionNote from "@/components/app/ActionNote";
import PageHeader from "@/components/app/PageHeader";
import Loading from "@/components/Loading";
import { createClient } from "@/lib/supabase/server";

// Fikir detayı: başlık, son versiyon ve tarama işinin durumu.
// Şimdilik iş "kuyrukta" kalır; worker işi aldığında durum burada değişir.
// id ve veri istek anında okunur; bu yüzden <Suspense> içinde (cacheComponents).

type JobStatus = "queued" | "running" | "done" | "partial" | "failed";

type IdeaRow = {
  id: string;
  title: string;
  created_at: string;
  idea_versions: {
    version_no: number;
    jobs: { id: string; type: "scan" | "deep"; status: JobStatus; created_at: string }[];
  }[];
};

export default function IdeaDetailPage({ params }: PageProps<"/[locale]/ideas/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <IdeaDetail params={params} />
    </Suspense>
  );
}

async function IdeaDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const t = await getTranslations("IdeaDetailPage");
  const format = await getFormatter();
  const supabase = await createClient();

  // RLS: kullanıcı sadece kendi fikrini görür; başkasının fikri "bulunamadı" olur
  const { data, error } = await supabase
    .from("ideas")
    .select("id, title, created_at, idea_versions ( version_no, jobs ( id, type, status, created_at ) )")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("Fikir yüklenemedi");
  if (!data) notFound();

  const idea = data as unknown as IdeaRow;
  const latest = [...idea.idea_versions].sort((a, b) => b.version_no - a.version_no)[0];
  const job = [...(latest?.jobs ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];

  return (
    <>
      <PageHeader
        title={idea.title}
        description={t("createdAt", { date: format.dateTime(new Date(idea.created_at), { dateStyle: "long" }) })}
      />

      {job ? (
        <section aria-labelledby="job-status" className="flex flex-col gap-3 border-y border-border py-6">
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="job-status" className="text-lg font-semibold text-foreground">
              {t(`jobType.${job.type}`)}
            </h2>
            <span className="rounded-md bg-surface-2 px-2 py-0.5 text-sm text-foreground">
              {t(`jobStatus.${job.status}`)}
            </span>
          </div>
          <p className="max-w-prose text-muted-foreground">{t(`jobBody.${job.status}`)}</p>
          {latest && (
            <p className="text-sm text-muted-foreground">{t("version", { number: latest.version_no })}</p>
          )}
        </section>
      ) : (
        <ActionNote
          title={t("empty.title")}
          body={t("empty.body")}
          action={{ label: t("empty.action"), href: "/ideas" }}
        />
      )}
    </>
  );
}
