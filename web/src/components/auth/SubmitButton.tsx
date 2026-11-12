import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

// Formun gönder düğmesi: gönderilirken spinner + "…ediliyor" metni gösterir
export default function SubmitButton({
  pending,
  label,
  pendingLabel,
}: {
  pending: boolean;
  label: string;
  pendingLabel: string;
}) {
  return (
    <Button
      type="submit"
      size="lg"
      disabled={pending}
      aria-disabled={pending}
      className="h-10 w-full text-sm font-medium"
    >
      {pending && <Spinner />}
      {pending ? pendingLabel : label}
    </Button>
  );
}
