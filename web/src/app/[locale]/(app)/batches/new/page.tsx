import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import type { BatchCriteriaSet } from "@sra/agents/batch-criteria";
import PageHeader from "@/components/app/PageHeader";
import BatchUpload from "@/components/batches/BatchUpload";
import Loading from "@/components/Loading";
import { isBatchOwner, MAX_BATCH_FILES } from "@/lib/batches/access";
import { membershipOf } from "@/lib/orgs/server";
import { requireBatchUser } from "@/lib/batches/page";
import { countBatchIdeas, getOwnBatch } from "@/lib/batches/queries";
import { createClient } from "@/lib/supabase/server";

// Yeni toplu değerlendirme: grup adı + en fazla 10 belge. ?batch=<id> ile
// mevcut gruba belge eklenir (kalan yer kadar; grubun kriter seti aynen kullanılır,
// değiştirilemez). Yeni grupta kurum kriterlerini seçer. Sadece izinli hesaplar.
export default function NewBatchPage({ searchParams }: PageProps<"/[locale]/batches/new">) {
  return (
    <Suspense fallback={<Loading />}>
      <NewBatch searchParams={searchParams} />
    </Suspense>
  );
}

async function NewBatch({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireBatchUser();
  const t = await getTranslations("Batches.new");
  const raw = (await searchParams).batch;
  const batchId = typeof raw === "string" && z.uuid().safeParse(raw).success ? raw : null;

  let existing: { id: string; name: string; count: number; criteria: BatchCriteriaSet | null } | null = null;
  if (batchId) {
    const supabase = await createClient();
    const batch = await getOwnBatch(supabase, batchId).catch(() => null);
    // Sadece kendi grubuna belge eklenir (kurum grubu başkasınınsa yeni grup formu)
    if (batch && isBatchOwner(batch, user.id)) {
      existing = { id: batch.id, name: batch.name, count: await countBatchIdeas(supabase, batch.id).catch(() => 0), criteria: batch.criteria };
    }
  }

  return (
    <>
      <PageHeader title={existing?.name ?? t("title")} description={t("description", { max: MAX_BATCH_FILES })} />
      <BatchUpload existing={existing} defaultRegion={(await membershipOf(user.id))?.org.market_region} />
    </>
  );
}
