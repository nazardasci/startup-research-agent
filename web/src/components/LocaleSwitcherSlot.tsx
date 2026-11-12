import { Suspense } from "react";
import LocaleSwitcher from "@/components/LocaleSwitcher";
import { cn } from "@/lib/utils";

// LocaleSwitcher adres bilgisi okur; dinamik sayfalarda (ör. /ideas/[id])
// cacheComponents bunun <Suspense> içinde olmasını ister. Yüklenene kadar
// aynı boyutta boş yer tutucu gösterilir (sayfa kaymasın diye).
export default function LocaleSwitcherSlot({ className }: { className?: string }) {
  return (
    <Suspense fallback={<span aria-hidden="true" className={cn("inline-block h-7 w-16", className)} />}>
      <LocaleSwitcher className={className} />
    </Suspense>
  );
}
