import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { ArrowLeftIcon, PlusIcon } from "lucide-react";
import PageHeader from "@/components/app/PageHeader";
import BatchTable from "@/components/batches/BatchTable";
import Loading from "@/components/Loading";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { isBatchOwner, MAX_BATCH_FILES } from "@/lib/batches/access";
import { requireBatchUser } from "@/lib/batches/page";
import { getBatchRows, getOwnBatch } from "@/lib/batches/queries";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

// Grup sayfası: grubun kriter setiyle (sütunlar, önemler, formül) ön eleme puanına göre sıralı tablo, kaynaklı ön tarama seçimi,
// detaylı rapor, CSV. Veriler kullanıcının oturumuyla (RLS) okunur; başkasının
// grubu 404. Sadece izinli hesaplar (SRA_BATCH_USER_IDS).
export default function BatchPage({ params }: PageProps<"/[locale]/batches/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Batch params={params} />
    </Suspense>
  );
}

async function Batch({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireBatchUser();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const t = await getTranslations("Batches.detail");
  const supabase = await createClient();
  const batch = await getOwnBatch(supabase, id);
  if (!batch) notFound();
  const rows = await getBatchRows(supabase, batch.id);
  // Kurum grubu başkasınınsa salt okunur (belge ekleme / tarama yok; rotalar da reddeder)
  const owner = isBatchOwner(batch, user.id);

  return (
    <div data-wide>
      <PageHeader title={batch.name} description={t("count", { count: rows.length })} />
      <div className="mb-6 flex flex-wrap gap-2">
        <Link href="/batches" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "bg-card")}>
          <ArrowLeftIcon aria-hidden="true" />
          {t("back")}
        </Link>
        {owner && rows.length < MAX_BATCH_FILES && (
          <Link href={`/batches/new?batch=${batch.id}`} className={cn(buttonVariants({ variant: "outline", size: "lg" }), "bg-card")}>
            <PlusIcon aria-hidden="true" />
            {t("addMore")}
          </Link>
        )}
      </div>
      {rows.length === 0 ? <p className="text-muted-foreground">{t("empty")}</p> : <BatchTable batchId={batch.id} rows={rows} criteria={batch.criteria} readOnly={!owner} />}
    </div>
  );
}
