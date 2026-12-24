"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { CheckCircle2Icon, CircleAlertIcon, DownloadIcon, LogOutIcon, TrashIcon, XIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { revokeMyShare, saveProfile, signOutEverywhere } from "@/lib/account/actions";
import type { AccountOverview, ShareLinkItem } from "@/lib/account/queries";
import type { KindRemaining, QuotaView } from "@/lib/ideas/quota";
import type { OrgRemaining } from "@/lib/orgs/org-quota";
import { cn } from "@/lib/utils";

// Ayarlar (web). Mobilde aynı bölümler aynı sırayla (mobile/src/app/(tabs)/settings.tsx):
// Profil, Tercihler, Kullanım, Güvenlik, Paylaşım linklerim, Veri.

type Locale = "tr" | "en";
const LOCALES: Locale[] = ["tr", "en"];

export default function SettingsView({
  overview,
  quota,
  org,
  shares,
  email,
}: {
  overview: AccountOverview;
  /** null: kota okunamadı (bölüm yine toplamları gösterir) */
  quota: QuotaView | null;
  /** Kurum üyesinde kurumun bu ay kalan hakları (kişisel günlük kotanın yerine geçer) */
  org?: OrgRemaining | null;
  shares: ShareLinkItem[];
  email: string | null;
}) {
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <ProfileSection name={overview.profile.name} email={email} createdAt={overview.profile.createdAt} />
      <PreferencesSection reportLanguage={overview.profile.reportLanguage} />
      <UsageSection overview={overview} quota={org ? null : quota} org={org ?? null} />
      <SecuritySection />
      <SharesSection initial={shares} />
      <DataSection email={email} />
    </div>
  );
}

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-5 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:p-6">
      <div className="flex flex-col gap-1">
        <h2 id={id} className="font-heading text-lg font-semibold text-foreground">
          {title}
        </h2>
        {description && <p className="max-w-[72ch] text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function Status({ kind, children }: { kind: "ok" | "error"; children: ReactNode }) {
  if (kind === "error") {
    return (
      <Alert variant="destructive">
        <CircleAlertIcon />
        <AlertDescription>{children}</AlertDescription>
      </Alert>
    );
  }
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-score-good">
      <CheckCircle2Icon className="size-4" aria-hidden="true" />
      {children}
    </p>
  );
}

const inputClass = "h-10 bg-background px-3 text-base sm:text-sm";

// ---------- Profil ----------

function ProfileSection({ name, email, createdAt }: { name: string | null; email: string | null; createdAt: string }) {
  const t = useTranslations("SettingsPage");
  const format = useFormatter();
  const ids = useId();
  const [value, setValue] = useState(name ?? "");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const tooLong = value.trim().length > 80;

  async function submit() {
    setPending(true);
    setStatus(null);
    const result = await saveProfile({ name: value });
    setPending(false);
    setStatus(result.status === "ok" ? { kind: "ok", text: t("profile.saved") } : { kind: "error", text: t(`errors.${result.error}`) });
  }

  return (
    <Section id={`${ids}-profile`} title={t("profile.title")}>
      <form
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!tooLong) void submit();
        }}
      >
        <Field data-invalid={tooLong || undefined}>
          <FieldLabel htmlFor={`${ids}-name`}>{t("profile.name")}</FieldLabel>
          <Input
            id={`${ids}-name`}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder={t("profile.namePlaceholder")}
            autoComplete="name"
            maxLength={100}
            aria-invalid={tooLong || undefined}
            aria-describedby={`${ids}-name-hint`}
            className={inputClass}
            disabled={pending}
          />
          {tooLong ? (
            <FieldError id={`${ids}-name-hint`}>{t("errors.nameTooLong")}</FieldError>
          ) : (
            <FieldDescription id={`${ids}-name-hint`}>{t("profile.nameHint")}</FieldDescription>
          )}
        </Field>
        <dl className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <dt className="text-sm text-muted-foreground">{t("profile.email")}</dt>
            <dd className="break-all text-foreground">{email}</dd>
            <dd className="text-xs text-muted-foreground">{t("profile.emailHint")}</dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="text-sm text-muted-foreground">{t("profile.createdAt")}</dt>
            <dd className="text-foreground">{format.dateTime(new Date(createdAt), { dateStyle: "long" })}</dd>
          </div>
        </dl>
        {status && <Status kind={status.kind}>{status.text}</Status>}
        <Button type="submit" size="lg" className="self-start" disabled={pending || tooLong}>
          {pending && <Spinner />}
          {pending ? t("profile.saving") : t("profile.save")}
        </Button>
      </form>
    </Section>
  );
}

// ---------- Tercihler ----------

function LanguageChoice({
  legend,
  hint,
  value,
  onChange,
  disabled,
}: {
  legend: string;
  hint: string;
  value: Locale;
  onChange: (locale: Locale) => void;
  disabled: boolean;
}) {
  const t = useTranslations("SettingsPage");
  const name = useId();
  return (
    <fieldset className="flex flex-col gap-2" disabled={disabled}>
      <legend className="mb-1 text-sm font-medium text-foreground">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {LOCALES.map((locale) => (
          <label
            key={locale}
            className="cursor-pointer rounded-lg px-3 py-2 text-sm text-muted-foreground ring-1 ring-border has-checked:bg-brand/15 has-checked:text-foreground has-checked:ring-brand has-focus-visible:outline-2 has-focus-visible:outline-ring has-disabled:opacity-60"
          >
            <input type="radio" name={name} value={locale} checked={value === locale} onChange={() => onChange(locale)} className="sr-only" />
            {t(`preferences.languages.${locale}`)}
          </label>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </fieldset>
  );
}

function PreferencesSection({ reportLanguage }: { reportLanguage: Locale }) {
  const t = useTranslations("SettingsPage");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const pathname = usePathname();
  const ids = useId();
  const [report, setReport] = useState<Locale>(reportLanguage);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function changeUi(next: Locale) {
    if (next === locale) return;
    setPending(true);
    setStatus(null);
    const result = await saveProfile({ ui_language: next });
    if (result.status === "ok") {
      // Aynı sayfa yeni dilde açılır
      router.replace(pathname, { locale: next });
      return;
    }
    setPending(false);
    setStatus({ kind: "error", text: t(`errors.${result.error}`) });
  }

  async function changeReport(next: Locale) {
    const previous = report;
    setReport(next);
    setPending(true);
    setStatus(null);
    const result = await saveProfile({ report_language: next });
    setPending(false);
    if (result.status === "ok") setStatus({ kind: "ok", text: t("preferences.saved") });
    else {
      setReport(previous);
      setStatus({ kind: "error", text: t(`errors.${result.error}`) });
    }
  }

  return (
    <Section id={`${ids}-preferences`} title={t("preferences.title")}>
      <LanguageChoice
        legend={t("preferences.uiLanguage")}
        hint={t("preferences.uiLanguageHint")}
        value={locale}
        onChange={(next) => void changeUi(next)}
        disabled={pending}
      />
      <LanguageChoice
        legend={t("preferences.reportLanguage")}
        hint={t("preferences.reportLanguageHint")}
        value={report}
        onChange={(next) => void changeReport(next)}
        disabled={pending}
      />
      {status && <Status kind={status.kind}>{status.text}</Status>}
    </Section>
  );
}

// ---------- Kullanım ----------

function UsageSection({ overview, quota, org }: { overview: AccountOverview; quota: QuotaView | null; org: OrgRemaining | null }) {
  const t = useTranslations("SettingsPage");
  const tq = useTranslations("Quota");
  const format = useFormatter();
  const ids = useId();
  const card = "flex flex-col gap-2 rounded-lg bg-surface-2 p-4";
  const value = "font-heading text-2xl font-semibold text-foreground tabular-nums";
  return (
    <Section id={`${ids}-usage`} title={t("usage.title")}>
      {org && (
        <p className="text-sm text-foreground">
          {t("usage.org", {
            org: org.orgName,
            scan: org.scan.remaining,
            deep: org.deep.remaining,
            doc: org.doc.remaining,
            budget: format.number(org.budget.remainingUsd, { style: "currency", currency: "USD" }),
          })}{" "}
          <span className="text-muted-foreground">
            {t("usage.orgResets", { date: format.dateTime(new Date(org.resetsAt), { dateStyle: "medium" }) })}
          </span>
        </p>
      )}
      {quota && (
        <p className="text-sm text-foreground">
          {quota.unlimited
            ? tq("unlimited")
            : quota.systemBusy
              ? tq("systemBusy")
              : tq("remaining", { scan: quota.scan.remaining, deep: quota.deep.remaining })}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {quota && (
          <>
            <QuotaCard label={t("usage.today")} kind={quota.scan} unlimited={quota.unlimited} />
            <QuotaCard label={t("usage.todayDeep")} kind={quota.deep} unlimited={quota.unlimited} />
          </>
        )}
        <div className={card}>
          <p className="text-sm text-muted-foreground">{t("usage.ideas")}</p>
          <p className={value}>{format.number(overview.ideaCount)}</p>
        </div>
        <div className={card}>
          <p className="text-sm text-muted-foreground">{t("usage.reports")}</p>
          <p className={value}>{format.number(overview.reportCount)}</p>
        </div>
      </div>
      {quota && (
        <p className="text-xs text-muted-foreground">
          {t("usage.resets", { time: format.dateTime(new Date(quota.resetsAt), { dateStyle: "medium", timeStyle: "short" }) })}
        </p>
      )}
      <p className="max-w-[72ch] text-sm text-muted-foreground">{t("usage.resetsNote")}</p>
    </Section>
  );
}

function QuotaCard({ label, kind, unlimited }: { label: string; kind: KindRemaining; unlimited: boolean }) {
  const t = useTranslations("SettingsPage");
  const ratio = unlimited ? 1 : kind.limit ? kind.remaining / kind.limit : 0;
  const empty = !unlimited && kind.remaining === 0;
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-surface-2 p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p
        className="font-heading text-2xl font-semibold text-foreground tabular-nums"
        aria-label={unlimited ? undefined : t("usage.remainingAria", { remaining: kind.remaining, limit: kind.limit })}
      >
        {unlimited ? "∞" : t("usage.remaining", { remaining: kind.remaining, limit: kind.limit })}
      </p>
      <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-background">
        <span className={cn("block h-full rounded-full", empty ? "bg-score-weak" : "bg-brand")} style={{ width: `${Math.round(ratio * 100)}%` }} />
      </span>
    </div>
  );
}

// ---------- Güvenlik ----------

function SecuritySection() {
  const t = useTranslations("SettingsPage");
  const locale = useLocale() as Locale;
  const ids = useId();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  async function submit() {
    setPending(true);
    setStatus(null);
    try {
      const response = await fetch("/api/account/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      if (response.ok) {
        setCurrent("");
        setNext("");
        setStatus({ kind: "ok", text: t("security.changed") });
      } else {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        setStatus({ kind: "error", text: t.has(`errors.${body?.error}`) ? t(`errors.${body?.error}`) : t("errors.failed") });
      }
    } catch {
      setStatus({ kind: "error", text: t("errors.failed") });
    }
    setPending(false);
  }

  return (
    <Section id={`${ids}-security`} title={t("security.title")}>
      <form
        className="flex flex-col gap-4"
        aria-labelledby={`${ids}-password`}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="flex flex-col gap-1">
          <h3 id={`${ids}-password`} className="font-medium text-foreground">
            {t("security.password")}
          </h3>
          <p className="text-sm text-muted-foreground">{t("security.passwordBody")}</p>
        </div>
        {/* Parola yöneticileri için gizli kullanıcı adı alanı yok; e-posta değişmez */}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor={`${ids}-current`}>{t("security.currentPassword")}</FieldLabel>
            <Input
              id={`${ids}-current`}
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(event) => setCurrent(event.target.value)}
              className={inputClass}
              disabled={pending}
              required
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${ids}-new`}>{t("security.newPassword")}</FieldLabel>
            <Input
              id={`${ids}-new`}
              type="password"
              autoComplete="new-password"
              minLength={8}
              maxLength={72}
              value={next}
              onChange={(event) => setNext(event.target.value)}
              aria-describedby={`${ids}-new-hint`}
              className={inputClass}
              disabled={pending}
              required
            />
            <FieldDescription id={`${ids}-new-hint`}>{t("security.newPasswordHint")}</FieldDescription>
          </Field>
        </div>
        {status && <Status kind={status.kind}>{status.text}</Status>}
        <Button type="submit" size="lg" className="self-start" disabled={pending || !current || next.length < 8}>
          {pending && <Spinner />}
          {pending ? t("security.changing") : t("security.change")}
        </Button>
      </form>

      <div className="flex flex-col gap-3 border-t border-border pt-5">
        <div className="flex flex-col gap-1">
          <h3 className="font-medium text-foreground">{t("security.signOutAll")}</h3>
          <p className="text-sm text-muted-foreground">{t("security.signOutAllBody")}</p>
        </div>
        {confirmSignOut ? (
          <form
            action={async () => {
              setSigningOut(true);
              await signOutEverywhere(locale);
            }}
            className="flex flex-col gap-3"
          >
            <p className="text-sm text-foreground">{t("security.signOutAllConfirm")}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="destructive" size="lg" disabled={signingOut}>
                {signingOut ? <Spinner /> : <LogOutIcon aria-hidden="true" />}
                {signingOut ? t("security.signingOut") : t("security.signOutAllYes")}
              </Button>
              <Button type="button" variant="ghost" size="lg" disabled={signingOut} onClick={() => setConfirmSignOut(false)}>
                {t("data.cancel")}
              </Button>
            </div>
          </form>
        ) : (
          <Button type="button" variant="outline" size="lg" className="self-start" onClick={() => setConfirmSignOut(true)}>
            <LogOutIcon aria-hidden="true" />
            {t("security.signOutAll")}
          </Button>
        )}
      </div>
    </Section>
  );
}

// ---------- Paylaşım linklerim ----------

function SharesSection({ initial }: { initial: ShareLinkItem[] }) {
  const t = useTranslations("SettingsPage");
  const format = useFormatter();
  const locale = useLocale() as Locale;
  const ids = useId();
  const [links, setLinks] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const date = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" });

  async function revoke(id: string) {
    setBusy(id);
    setError(null);
    const result = await revokeMyShare(id, locale);
    if (result.status === "ok") setLinks(result.links);
    else setError(t(`errors.${result.error}`));
    setBusy(null);
  }

  return (
    <Section id={`${ids}-shares`} title={t("shares.title")} description={t("shares.description")}>
      {error && <Status kind="error">{error}</Status>}
      {links.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("shares.empty")}</p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {links.map((link) => {
            const title = link.title || t("shares.untitled");
            return (
              <li key={link.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <Link href={`/reports/${link.reportId}`} className="truncate font-medium text-foreground hover:text-brand">
                    {title}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {t("shares.expires", { date: date(link.expiresAt) })} · {t("shares.views", { count: link.viewCount })}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={busy !== null}
                  aria-label={t("shares.revokeAria", { title })}
                  onClick={() => void revoke(link.id)}
                >
                  {busy === link.id ? <Spinner /> : <XIcon aria-hidden="true" />}
                  {busy === link.id ? t("shares.revoking") : t("shares.revoke")}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

// ---------- Veri ----------

function DataSection({ email }: { email: string | null }) {
  const t = useTranslations("SettingsPage");
  const ids = useId();
  const router = useRouter();
  const [step, setStep] = useState<"idle" | "confirm">("idle");
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const matches = Boolean(email) && typed.trim().toLowerCase() === email?.trim().toLowerCase();

  async function remove() {
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmEmail: typed }),
      });
      if (response.ok) {
        // Oturum çerezleri sunucuda temizlendi; ana sayfaya
        router.replace("/");
        router.refresh();
        return;
      }
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      setError(t.has(`errors.${body?.error}`) ? t(`errors.${body?.error}`) : t("errors.failed"));
    } catch {
      setError(t("errors.failed"));
    }
    setPending(false);
  }

  return (
    <Section id={`${ids}-data`} title={t("data.title")}>
      <div className="flex flex-col gap-3">
        <p className="max-w-[72ch] text-sm text-muted-foreground">{t("data.exportBody")}</p>
        {/* Çerezli GET: tarayıcı dosyayı indirir (Content-Disposition) */}
        <a
          href="/api/account/export"
          download
          className="inline-flex h-9 items-center gap-1.5 self-start rounded-lg border border-border px-2.5 text-sm font-medium text-foreground hover:bg-muted dark:border-input dark:bg-input/30 dark:hover:bg-input/50"
        >
          <DownloadIcon className="size-4" aria-hidden="true" />
          {t("data.export")}
        </a>
      </div>

      <div className="flex flex-col gap-3 rounded-lg p-4 ring-1 ring-destructive/40">
        <h3 id={`${ids}-delete`} className="font-medium text-destructive">
          {t("data.deleteTitle")}
        </h3>
        <p className="max-w-[72ch] text-sm text-foreground">{t("data.deleteBody")}</p>
        <p className="max-w-[72ch] text-sm font-medium text-destructive">{t("data.deleteWarning")}</p>
        {step === "idle" ? (
          <Button
            type="button"
            variant="destructive"
            size="lg"
            className="self-start"
            onClick={() => {
              setStep("confirm");
              setTimeout(() => input.current?.focus(), 0);
            }}
          >
            <TrashIcon aria-hidden="true" />
            {t("data.deleteStart")}
          </Button>
        ) : (
          <form
            className="flex flex-col gap-3"
            aria-labelledby={`${ids}-delete`}
            onSubmit={(event) => {
              event.preventDefault();
              if (matches) void remove();
            }}
          >
            <p className="font-medium text-foreground">{t("data.deleteConfirmTitle")}</p>
            <Field>
              <FieldLabel htmlFor={`${ids}-confirm`}>{t("data.deleteConfirmLabel", { email: email ?? "" })}</FieldLabel>
              <Input
                ref={input}
                id={`${ids}-confirm`}
                type="email"
                autoComplete="off"
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                className={inputClass}
                disabled={pending}
              />
            </Field>
            {error && <Status kind="error">{error}</Status>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="destructive" size="lg" disabled={!matches || pending}>
                {pending ? <Spinner /> : <TrashIcon aria-hidden="true" />}
                {pending ? t("data.deleting") : t("data.deleteConfirm")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="lg"
                disabled={pending}
                onClick={() => {
                  setStep("idle");
                  setTyped("");
                  setError(null);
                }}
              >
                {t("data.cancel")}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Section>
  );
}
