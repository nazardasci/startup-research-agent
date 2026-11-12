import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

// Boş durumlar için: ne olacağını söyleyen kısa metin + yapılacak bir eylem.
export default function ActionNote({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: { label: string; href: string };
}) {
  return (
    <div className="border-y border-border py-6">
      <p className="font-heading text-lg font-semibold text-foreground">{title}</p>
      <p className="mt-1 max-w-prose text-muted-foreground">{body}</p>
      {action && (
        <Link
          href={action.href}
          className={cn(buttonVariants({ variant: "outline" }), "mt-4 h-9 bg-card px-4")}
        >
          {action.label}
        </Link>
      )}
    </div>
  );
}
