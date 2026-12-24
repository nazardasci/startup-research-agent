"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { AdminOrg } from "@/lib/orgs/admin";
import type { OrgInput } from "@/lib/orgs/admin-schemas";

// Yönetim ekranı: kurum oluştur / düzenle, davet linki üret / iptal et, üyeler ve bu ayın
// kullanımı. Tüm değişiklikler /api/admin/* uçlarıyla (sunucuda yönetici kontrolü).

const EMPTY: OrgInput = {
  name: "",
  market_region: "US",
  monthly_scan_quota: 0,
  monthly_deep_quota: 0,
  monthly_doc_quota: 0,
  monthly_budget_usd: 0,
  claude_enabled: false,
};

async function send(url: string, method: string, body?: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const response = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { ok: response.ok, data: (await response.json().catch(() => ({}))) as Record<string, unknown> };
}

export default function AdminView({ orgs }: { orgs: AdminOrg[] }) {
  const t = useTranslations("Admin");
  return (
    <div className="flex flex-col gap-8">
      <section className="rounded-lg border border-border bg-card p-5">
        <h2 className="mb-4 text-lg font-semibold">{t("createOrg")}</h2>
        <OrgForm initial={EMPTY} />
      </section>
      {orgs.length === 0 ? <p className="text-muted-foreground">{t("noOrgs")}</p> : orgs.map((org) => <OrgCard key={org.id} org={org} />)}
    </div>
  );
}

function OrgForm({ initial, orgId }: { initial: OrgInput; orgId?: string }) {
  const t = useTranslations("Admin");
  const router = useRouter();
  const [value, setValue] = useState<OrgInput>(initial);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const set = <K extends keyof OrgInput>(key: K, v: OrgInput[K]) => setValue((prev) => ({ ...prev, [key]: v }));
  const num = (key: "monthly_scan_quota" | "monthly_deep_quota" | "monthly_doc_quota" | "monthly_budget_usd", step = "1") => (
    <label className="flex flex-col gap-1 text-sm">
      {t(`fields.${key}`)}
      <Input type="number" min={0} step={step} value={value[key]} onChange={(e) => set(key, Number(e.target.value))} required />
    </label>
  );

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setStatus("saving");
    const result = orgId ? await send(`/api/admin/orgs/${orgId}`, "PATCH", value) : await send("/api/admin/orgs", "POST", value);
    setStatus(result.ok ? "saved" : "error");
    if (result.ok) {
      if (!orgId) setValue(EMPTY);
      router.refresh();
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1 text-sm">
        {t("fields.name")}
        <Input value={value.name} onChange={(e) => set("name", e.target.value)} required maxLength={120} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t("fields.market_region")}
        <select
          className="h-9 rounded-md border border-input bg-background px-2"
          value={value.market_region}
          onChange={(e) => set("market_region", e.target.value === "TR" ? "TR" : "US")}
        >
          <option value="US">US</option>
          <option value="TR">TR</option>
        </select>
      </label>
      {num("monthly_scan_quota")}
      {num("monthly_deep_quota")}
      {num("monthly_doc_quota")}
      {num("monthly_budget_usd", "0.01")}
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" checked={value.claude_enabled} onChange={(e) => set("claude_enabled", e.target.checked)} />
        {t("fields.claude_enabled")}
      </label>
      <div className="flex items-center gap-3 sm:col-span-2">
        <Button type="submit" disabled={status === "saving"}>
          {orgId ? t("save") : t("create")}
        </Button>
        {status === "saved" && <span className="text-sm text-muted-foreground">{t("saved")}</span>}
        {status === "error" && <span className="text-sm text-destructive">{t("error")}</span>}
      </div>
    </form>
  );
}

function OrgCard({ org }: { org: AdminOrg }) {
  const t = useTranslations("Admin");
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"member" | "owner">("member");
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const date = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium" });
  const usd = (n: number) => format.number(n, { style: "currency", currency: "USD" });

  async function invite(event: React.FormEvent) {
    event.preventDefault();
    setError(false);
    const result = await send(`/api/admin/orgs/${org.id}/invitations`, "POST", { email, role, locale });
    if (!result.ok || typeof result.data.link !== "string") return setError(true);
    setLink(result.data.link);
    setEmail("");
    router.refresh();
  }

  async function revoke(id: string) {
    const result = await send(`/api/admin/invitations/${id}`, "DELETE");
    if (!result.ok) setError(true);
    router.refresh();
  }

  return (
    <section className="flex flex-col gap-5 rounded-lg border border-border bg-card p-5">
      <h2 className="text-lg font-semibold">{org.name}</h2>
      <p className="text-sm text-muted-foreground">
        {org.usage
          ? t("usage", {
              scan: org.usage.scan,
              scanMax: org.monthly_scan_quota,
              deep: org.usage.deep,
              deepMax: org.monthly_deep_quota,
              doc: org.usage.doc,
              docMax: org.monthly_doc_quota,
              spent: usd(org.usage.spentUsd),
              budget: usd(org.monthly_budget_usd),
            })
          : t("usageUnavailable")}
      </p>
      <OrgForm
        orgId={org.id}
        initial={{
          name: org.name,
          market_region: org.market_region,
          monthly_scan_quota: org.monthly_scan_quota,
          monthly_deep_quota: org.monthly_deep_quota,
          monthly_doc_quota: org.monthly_doc_quota,
          monthly_budget_usd: org.monthly_budget_usd,
          claude_enabled: org.claude_enabled,
        }}
      />

      <div>
        <h3 className="mb-2 font-medium">{t("members")}</h3>
        {org.members.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noMembers")}</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {org.members.map((m) => (
              <li key={m.userId}>
                {m.name ?? "—"} · {m.email ?? "—"} · {t(`roles.${m.role}`)} · {date(m.createdAt)}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <h3 className="mb-2 font-medium">{t("invitations")}</h3>
        <form onSubmit={invite} className="mb-3 flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-sm">
            {t("fields.email")}
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={254} />
          </label>
          <select
            aria-label={t("fields.role")}
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            value={role}
            onChange={(e) => setRole(e.target.value === "owner" ? "owner" : "member")}
          >
            <option value="member">{t("roles.member")}</option>
            <option value="owner">{t("roles.owner")}</option>
          </select>
          <Button type="submit">{t("invite")}</Button>
        </form>
        {link && (
          <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            <span>{t("linkReady")}</span>
            <Input readOnly value={link} className="max-w-md" onFocus={(e) => e.target.select()} />
            <Button type="button" variant="outline" onClick={() => navigator.clipboard?.writeText(link)}>
              {t("copy")}
            </Button>
          </div>
        )}
        {error && <p className="mb-2 text-sm text-destructive">{t("error")}</p>}
        {org.invitations.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noInvitations")}</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {org.invitations.map((inv) => (
              <li key={inv.id} className="flex flex-wrap items-center gap-2">
                {inv.email} · {t(`roles.${inv.role}`)} · {t(`status.${inv.status}`)} · {t("expires", { date: date(inv.expires_at) })}
                {inv.status === "pending" && (
                  <Button type="button" size="sm" variant="ghost" onClick={() => revoke(inv.id)}>
                    {t("revoke")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
