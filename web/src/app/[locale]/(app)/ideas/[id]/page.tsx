import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getFormatter, getTranslations } from "next-intl/server";
import { z } from "zod";
import ActionNote from "@/components/app/ActionNote";
import PageHeader from "@/components/app/PageHeader";
import Loading from "@/components/Loading";
import JobProgress from "@/components/ideas/JobProgress";
import { JOB_COLUMNS, mergeRuns, RUN_COLUMNS, toJob, toRun } from "@/lib/jobs/progress";
import { createClient } from "@/lib/supabase/server";

// Fikir detayı: başlık, son versiyon ve son işin canlı ilerlemesi.
// İş ve ajan satırları burada veritabanından okunur (yenilemede doğru durum);
// sonraki değişiklikleri JobProgress Realtime ile izler.
// id ve veri istek anında okunur; bu yüzden <Suspense> içinde (cacheComponents).

type IdeaRow = {
  id: string;
  title: string;
  created_at: string;
  idea_versions: { version_no: number; jobs: Record<string, unknown>[] }[];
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
    .select(`id, title, created_at, idea_versions ( version_no, jobs ( ${JOB_COLUMNS} ) )`)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("Fikir yüklenemedi");
  if (!data) notFound();

  const idea = data as unknown as IdeaRow;
  const latest = [...idea.idea_versions].sort((a, b) => b.version_no - a.version_no)[0];
  const job = (latest?.jobs ?? []).map(toJob).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];

  const { data: runRows, error: runsError } = job
    ? await supabase.from("agent_runs").select(RUN_COLUMNS).eq("job_id", job.id)
    : { data: [], error: null };
  if (runsError) throw new Error("Ajan durumları yüklenemedi");
  const runs = mergeRuns({}, (runRows ?? []).map(toRun));

  return (
    <>
      <PageHeader
        title={idea.title}
        description={t("createdAt", { date: format.dateTime(new Date(idea.created_at), { dateStyle: "long" }) })}
      />

      {job ? (
        <section aria-labelledby="job-status" className="border-y border-border py-6">
          {/* key: başka bir işe geçilirse durum sıfırlansın */}
          <JobProgress key={job.id} initialJob={job} initialRuns={runs} versionNo={latest?.version_no ?? null} />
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
