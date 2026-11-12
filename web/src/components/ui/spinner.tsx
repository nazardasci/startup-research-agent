import { cn } from "cn"
import { Loader2Icon } from "lucide-react"

// Not: shadcn'in orijinalinde sabit İngilizce aria-label="Loading" vardı.
// Spinner her zaman çevrilmiş bir metnin yanında kullanıldığı için ekran
// okuyuculardan gizlenir; durumu yanındaki metin anlatır.
function Spinner({ className, ...props }: React.ComponentProps<"svg">) {
  return (
    <Loader2Icon data-slot="spinner" aria-hidden="true" className={cn("size-4 animate-spin", className)} {...props} />
  )
}

export { Spinner }
