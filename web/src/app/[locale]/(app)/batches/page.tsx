import { Suspense } from "react";
import { getFormatter, getTranslations } from "next-intl/server";
import { PlusIcon } from "lucide-react";
import PageHeader from "@/components/app/PageHeader";
import Loading from "@/components/Loading";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireBatchUser } from "@/lib/batches/page";
import { listOwnBatches, type BatchSummary } from "@/lib/batches/queries";
import { createClient } from "@/lib/supabase/server";
import { ownerNames } from "@/lib/orgs/names";
import { cn } from "@/lib/utils";

// Toplu değerlendirme: kullanıcının grupları ve (kurum üyesiyse) kurumunun grupları (RLS),
// "Yeni değerlendirme". Başkasının açtığı kurum grubunda açanın adı yazar. Sadece izinli
// hesaplar (SRA_BATCH_USER_IDS) ve kurum üyeleri; diğerlerine 404.
export default function BatchesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Batches />
    </Suspense>
  );
}

async function Batches() {
  const user = await requireBatchUser();
  const t = await getTranslations("Batches");
  const format = await getFormatter();
  let batches: BatchSummary[] | null = null;
  let owners = new Map<string, string>();
  try {
    batches = await listOwnBatches(await createClient());
    owners = await ownerNames(batches.map((b) => b.owner_id).filter((id): id is string => Boolean(id) && id !== user.id));
  } catch {
    batches = null;
  }

  return (
    <>
      <PageHeader title={t("listTitle")} description={t("listDescription")} />
      <div className="mb-6">
        <Link href="/batches/new" className={cn(buttonVariants({ size: "lg" }), "h-10 px-4")}>
          <PlusIcon aria-hidden="true" />
          {t("newBatch")}
        </Link>
      </div>
      {batches === null ? (
        <Alert variant="destructive">
          <AlertDescription>{t("loadError")}</AlertDescription>
        </Alert>
      ) : batches.length === 0 ? (
        <p className="text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {batches.map((batch) => (
            <li key={batch.id}>
              <Link href={`/batches/${batch.id}`} className="flex flex-col gap-0.5 px-5 py-4 hover:bg-surface-2">
                <span className="font-medium text-foreground">{batch.name}</span>
                <span className="text-sm text-muted-foreground">
                  {t("createdAt", { date: format.dateTime(new Date(batch.created_at), { dateStyle: "medium", timeStyle: "short" }) })}
                  {batch.owner_id && batch.owner_id !== user.id && (
                    <> · {t("openedBy", { name: owners.get(batch.owner_id) ?? t("unknownMember") })}</>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
