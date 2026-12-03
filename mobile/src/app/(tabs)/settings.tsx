import { useCallback, useState, type ReactNode } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import type { KindRemaining } from "../../../../web/src/lib/ideas/quota.ts";
import Chips from "@/components/Chips";
import QuotaLine from "@/components/QuotaLine";
import { Card } from "@/components/Section";
import TabScreen from "@/components/TabScreen";
import { Body, Button, Field, Loading, Notice } from "@/components/ui";
import {
  changePassword,
  deleteAccount,
  exportMyData,
  fetchAccountScreen,
  revokeShareLink,
  saveProfile,
  signOutEverywhere,
  type ShareLinkItem,
} from "@/lib/account";
import type { QuotaView } from "@/lib/api";
import { env } from "@/lib/env";
import { jobLocaleFor } from "@/lib/first-run";
import { useFirstRun, useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { LOCALE_NAMES, LOCALES, type Locale } from "@/lib/translate";
import { useLoader } from "@/lib/use-loader";
import { colors, fonts, radius, space } from "@/lib/theme";

// Ayarlar (mobil). Web'deki /settings ile aynı bölümler ve metinler
// (SettingsPage.*): Profil, Tercihler, Kullanım, Güvenlik, Paylaşım linklerim, Veri.

type Status = { tone: "info" | "error"; text: string } | null;

/** Profildeki dil tercihleri (web ile ortak; veritabanında tr/en) */
type ProfileLanguage = "tr" | "en";
const PROFILE_LANGUAGES: readonly ProfileLanguage[] = ["tr", "en"];

export default function Settings() {
  const { t, locale } = useI18n();
  const loader = useCallback(() => fetchAccountScreen(locale), [locale]);
  const { data, error, refreshing, refresh } = useLoader(loader);

  return (
    <TabScreen title={t("SettingsPage.title")}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.brand} />}
      >
        {error && <Notice tone="error">{t("SettingsPage.loadError")}</Notice>}
        {data ? (
          <>
            <ProfileSection name={data.overview.profile.name} createdAt={data.overview.profile.createdAt} />
            <PreferencesSection reportLanguage={data.overview.profile.reportLanguage} />
            <UsageSection quota={data.quota} ideas={data.overview.ideaCount} reports={data.overview.reportCount} />
            <SecuritySection />
            <SharesSection key={data.shares.map((s) => s.id).join()} initial={data.shares} />
            <DataSection />
            <SignOut />
          </>
        ) : (
          !error && <Loading />
        )}
      </ScrollView>
    </TabScreen>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card>
      <Text accessibilityRole="header" style={styles.sectionTitle}>
        {title}
      </Text>
      {description ? (
        <Body muted style={styles.small}>
          {description}
        </Body>
      ) : null}
      {children}
    </Card>
  );
}

function Row({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text selectable style={styles.rowValue}>
        {value}
      </Text>
      {hint ? <Text style={styles.rowHint}>{hint}</Text> : null}
    </View>
  );
}

function useErrorText() {
  const { t } = useI18n();
  return (code: string) =>
    code === "unreachable" ? t("Mobile.flow.unreachable", { url: env.apiUrl }) : t(`SettingsPage.errors.${code}`);
}

// ---------- Profil ----------

function ProfileSection({ name, createdAt }: { name: string | null; createdAt: string }) {
  const { t, formatDate } = useI18n();
  const { session } = useSession();
  const [value, setValue] = useState(name ?? "");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const tooLong = value.trim().length > 80;

  async function save() {
    setPending(true);
    setStatus(null);
    try {
      const ok = await saveProfile({ name: value });
      setStatus(ok ? { tone: "info", text: t("SettingsPage.profile.saved") } : { tone: "error", text: t("SettingsPage.errors.invalidInput") });
    } catch {
      setStatus({ tone: "error", text: t("SettingsPage.errors.failed") });
    }
    setPending(false);
  }

  return (
    <Section title={t("SettingsPage.profile.title")}>
      <Field
        label={t("SettingsPage.profile.name")}
        value={value}
        onChangeText={setValue}
        placeholder={t("SettingsPage.profile.namePlaceholder")}
        autoComplete="name"
        textContentType="name"
        maxLength={100}
        editable={!pending}
        error={tooLong ? t("SettingsPage.errors.nameTooLong") : undefined}
        hint={t("SettingsPage.profile.nameHint")}
      />
      <Row label={t("SettingsPage.profile.email")} value={session?.user.email ?? ""} hint={t("SettingsPage.profile.emailHint")} />
      <Row label={t("SettingsPage.profile.createdAt")} value={formatDate(createdAt)} />
      {status && <Notice tone={status.tone}>{status.text}</Notice>}
      <Button label={t("SettingsPage.profile.save")} onPress={save} loading={pending} disabled={tooLong} />
    </Section>
  );
}

// ---------- Tercihler ----------

function PreferencesSection({ reportLanguage }: { reportLanguage: ProfileLanguage }) {
  const { t, locale, setLocale } = useI18n();
  const { replayOnboarding } = useFirstRun();
  const [report, setReport] = useState<ProfileLanguage>(reportLanguage);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  // Arayüz: 4 dil, kendi adlarıyla. Varsayılan rapor dili profilde tr/en (web ile ortak);
  // arayüz es/ru iken yeni işler zaten o dilde açılır (jobLocaleFor).
  const uiOptions = LOCALES.map((value) => ({ value, label: LOCALE_NAMES[value] }));
  const reportOptions = PROFILE_LANGUAGES.map((value) => ({ value, label: LOCALE_NAMES[value] }));
  const reportFollowsUi = jobLocaleFor(locale) !== undefined;

  async function changeUi(next: Locale) {
    if (next === locale) return;
    // Telefon hemen yeni dile geçer; tr/en ise profildeki tercih de güncellenir (web ile aynı)
    setLocale(next);
    if (next === "tr" || next === "en") saveProfile({ ui_language: next }).catch(() => {});
  }

  async function changeReport(next: ProfileLanguage) {
    const previous = report;
    setReport(next);
    setPending(true);
    setStatus(null);
    try {
      if (!(await saveProfile({ report_language: next }))) throw new Error("invalid");
      setStatus({ tone: "info", text: t("SettingsPage.preferences.saved") });
    } catch {
      setReport(previous);
      setStatus({ tone: "error", text: t("SettingsPage.errors.failed") });
    }
    setPending(false);
  }

  return (
    <Section title={t("SettingsPage.preferences.title")}>
      <View style={styles.group}>
        <Text style={styles.groupTitle}>{t("SettingsPage.preferences.uiLanguage")}</Text>
        <Chips
          label={t("SettingsPage.preferences.uiLanguage")}
          options={uiOptions}
          value={locale}
          onChange={(value) => void changeUi(value as Locale)}
        />
        <Body muted style={styles.small}>
          {t("SettingsPage.preferences.uiLanguageHint")}
        </Body>
      </View>
      <View style={styles.group}>
        <Text style={styles.groupTitle}>{t("SettingsPage.preferences.reportLanguage")}</Text>
        <Chips
          label={t("SettingsPage.preferences.reportLanguage")}
          options={reportOptions}
          value={report}
          disabled={pending}
          onChange={(value) => void changeReport(value as ProfileLanguage)}
        />
        <Body muted style={styles.small}>
          {reportFollowsUi ? t("Mobile.settings.reportFollowsUi") : t("SettingsPage.preferences.reportLanguageHint")}
        </Body>
      </View>
      {status && <Notice tone={status.tone}>{status.text}</Notice>}
      <View style={styles.divider} />
      <Button variant="secondary" icon="play-circle-outline" label={t("Mobile.settings.replayOnboarding")} onPress={replayOnboarding} />
      <Body muted style={styles.small}>
        {t("Mobile.settings.replayHint")}
      </Body>
    </Section>
  );
}

// ---------- Kullanım ----------

function UsageSection({ quota, ideas, reports }: { quota: QuotaView | null; ideas: number; reports: number }) {
  const { t, formatNumber, formatDateTime } = useI18n();
  return (
    <Section title={t("SettingsPage.usage.title")}>
      <QuotaLine quota={quota} />
      {quota && (
        <>
          <QuotaStat label={t("SettingsPage.usage.today")} kind={quota.scan} unlimited={quota.unlimited} />
          <QuotaStat label={t("SettingsPage.usage.todayDeep")} kind={quota.deep} unlimited={quota.unlimited} />
          <Text style={styles.rowHint}>{t("SettingsPage.usage.resets", { time: formatDateTime(quota.resetsAt) })}</Text>
        </>
      )}
      <View style={styles.stats}>
        <View style={[styles.stat, styles.flex]}>
          <Text style={styles.statLabel}>{t("SettingsPage.usage.ideas")}</Text>
          <Text style={styles.statValue}>{formatNumber(ideas)}</Text>
        </View>
        <View style={[styles.stat, styles.flex]}>
          <Text style={styles.statLabel}>{t("SettingsPage.usage.reports")}</Text>
          <Text style={styles.statValue}>{formatNumber(reports)}</Text>
        </View>
      </View>
      <Body muted style={styles.small}>
        {t("SettingsPage.usage.resetsNote")}
      </Body>
    </Section>
  );
}

function QuotaStat({ label, kind, unlimited }: { label: string; kind: KindRemaining; unlimited: boolean }) {
  const { t } = useI18n();
  const ratio = unlimited ? 1 : kind.limit ? kind.remaining / kind.limit : 0;
  const empty = !unlimited && kind.remaining === 0;
  return (
    <View
      style={styles.stat}
      accessible
      accessibilityLabel={unlimited ? label : t("SettingsPage.usage.remainingAria", { remaining: kind.remaining, limit: kind.limit })}
    >
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{unlimited ? "∞" : t("SettingsPage.usage.remaining", { remaining: kind.remaining, limit: kind.limit })}</Text>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.round(ratio * 100)}%`, backgroundColor: empty ? colors.danger : colors.brand }]} />
      </View>
    </View>
  );
}

// ---------- Güvenlik ----------

function SecuritySection() {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  async function submit() {
    setPending(true);
    setStatus(null);
    const result = await changePassword(current, next).catch(() => ({ ok: false as const, code: "failed" as const }));
    if (result.ok) {
      setCurrent("");
      setNext("");
      setStatus({ tone: "info", text: t("SettingsPage.security.changed") });
    } else {
      setStatus({ tone: "error", text: errorText(result.code) });
    }
    setPending(false);
  }

  async function signOutAll() {
    setSigningOut(true);
    try {
      await signOutEverywhere();
    } finally {
      setSigningOut(false);
      router.replace("/login");
    }
  }

  return (
    <Section title={t("SettingsPage.security.title")}>
      <View style={styles.group}>
        <Text style={styles.groupTitle}>{t("SettingsPage.security.password")}</Text>
        <Body muted style={styles.small}>
          {t("SettingsPage.security.passwordBody")}
        </Body>
      </View>
      <Field
        label={t("SettingsPage.security.currentPassword")}
        value={current}
        onChangeText={setCurrent}
        secure
        autoComplete="current-password"
        textContentType="password"
        editable={!pending}
      />
      <Field
        label={t("SettingsPage.security.newPassword")}
        value={next}
        onChangeText={setNext}
        secure
        autoComplete="new-password"
        textContentType="newPassword"
        maxLength={72}
        editable={!pending}
        hint={t("SettingsPage.security.newPasswordHint")}
      />
      {status && <Notice tone={status.tone}>{status.text}</Notice>}
      <Button
        label={t("SettingsPage.security.change")}
        onPress={submit}
        loading={pending}
        disabled={!current || next.length < 8}
      />

      <View style={styles.divider} />
      <View style={styles.group}>
        <Text style={styles.groupTitle}>{t("SettingsPage.security.signOutAll")}</Text>
        <Body muted style={styles.small}>
          {t("SettingsPage.security.signOutAllBody")}
        </Body>
      </View>
      {confirmSignOut ? (
        <>
          <Body>{t("SettingsPage.security.signOutAllConfirm")}</Body>
          <Button variant="danger" icon="log-out-outline" label={t("SettingsPage.security.signOutAllYes")} onPress={signOutAll} loading={signingOut} />
          <Button variant="secondary" label={t("SettingsPage.data.cancel")} onPress={() => setConfirmSignOut(false)} disabled={signingOut} />
        </>
      ) : (
        <Button variant="secondary" icon="log-out-outline" label={t("SettingsPage.security.signOutAll")} onPress={() => setConfirmSignOut(true)} />
      )}
    </Section>
  );
}

// ---------- Paylaşım linklerim ----------

function SharesSection({ initial }: { initial: ShareLinkItem[] }) {
  const { t, locale, formatDateTime } = useI18n();
  const [links, setLinks] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState(false);

  async function revoke(id: string) {
    setBusy(id);
    setError(false);
    try {
      setLinks(await revokeShareLink(id, locale));
    } catch {
      setError(true);
    }
    setBusy(null);
  }

  return (
    <Section title={t("SettingsPage.shares.title")} description={t("SettingsPage.shares.description")}>
      {error && <Notice tone="error">{t("SettingsPage.errors.failed")}</Notice>}
      {links.length === 0 ? (
        <Body muted>{t("SettingsPage.shares.empty")}</Body>
      ) : (
        links.map((link) => {
          const title = link.title || t("SettingsPage.shares.untitled");
          return (
            <View key={link.id} style={styles.share}>
              <Pressable
                accessibilityRole="link"
                accessibilityHint={t("SettingsPage.shares.openReport")}
                onPress={() => router.push(`/report/${link.reportId}`)}
                style={({ pressed }) => [styles.flex, pressed && styles.pressed]}
              >
                <Text style={styles.shareTitle} numberOfLines={2}>
                  {title}
                </Text>
                <Text style={styles.rowHint}>
                  {t("SettingsPage.shares.expires", { date: formatDateTime(link.expiresAt) })} ·{" "}
                  {t("SettingsPage.shares.views", { count: link.viewCount })}
                </Text>
              </Pressable>
              <Button
                variant="danger"
                icon="close"
                label={t("SettingsPage.shares.revoke")}
                accessibilityLabel={t("SettingsPage.shares.revokeAria", { title })}
                onPress={() => revoke(link.id)}
                loading={busy === link.id}
                disabled={busy !== null && busy !== link.id}
                style={styles.revoke}
              />
            </View>
          );
        })
      )}
    </Section>
  );
}

// ---------- Veri ----------

function DataSection() {
  const { t } = useI18n();
  const errorText = useErrorText();
  const { session } = useSession();
  const email = session?.user.email ?? "";
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [step, setStep] = useState<"idle" | "confirm">("idle");
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const matches = Boolean(email) && typed.trim().toLowerCase() === email.trim().toLowerCase();

  async function download() {
    setExporting(true);
    setExportError(null);
    const result = await exportMyData(t("SettingsPage.data.export")).catch(() => "failed" as const);
    if (result !== "ok") setExportError(errorText(result));
    setExporting(false);
  }

  async function remove() {
    setDeleting(true);
    setDeleteError(null);
    const result = await deleteAccount(typed).catch(() => ({ ok: false as const, code: "failed" as const }));
    if (result.ok) {
      router.replace("/login");
      return;
    }
    setDeleteError(errorText(result.code));
    setDeleting(false);
  }

  return (
    <Section title={t("SettingsPage.data.title")}>
      <Body muted style={styles.small}>
        {t("SettingsPage.data.exportBody")}
      </Body>
      {exportError && <Notice tone="error">{exportError}</Notice>}
      <Button
        variant="secondary"
        icon="download-outline"
        label={exporting ? t("SettingsPage.data.exporting") : t("SettingsPage.data.export")}
        onPress={download}
        loading={exporting}
      />

      <View style={styles.danger}>
        <Text accessibilityRole="header" style={[styles.groupTitle, { color: colors.danger }]}>
          {t("SettingsPage.data.deleteTitle")}
        </Text>
        <Body style={styles.small}>{t("SettingsPage.data.deleteBody")}</Body>
        <Text style={styles.warning}>
          <Ionicons name="warning-outline" size={14} color={colors.danger} /> {t("SettingsPage.data.deleteWarning")}
        </Text>
        {step === "idle" ? (
          <Button variant="danger" icon="trash-outline" label={t("SettingsPage.data.deleteStart")} onPress={() => setStep("confirm")} />
        ) : (
          <>
            <Body>{t("SettingsPage.data.deleteConfirmTitle")}</Body>
            <Field
              label={t("SettingsPage.data.deleteConfirmLabel", { email })}
              value={typed}
              onChangeText={setTyped}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              keyboardType="email-address"
              editable={!deleting}
              autoFocus
            />
            {deleteError && <Notice tone="error">{deleteError}</Notice>}
            <Button
              variant="danger"
              icon="trash-outline"
              label={deleting ? t("SettingsPage.data.deleting") : t("SettingsPage.data.deleteConfirm")}
              onPress={remove}
              loading={deleting}
              disabled={!matches}
            />
            <Button
              variant="secondary"
              label={t("SettingsPage.data.cancel")}
              disabled={deleting}
              onPress={() => {
                setStep("idle");
                setTyped("");
                setDeleteError(null);
              }}
            />
          </>
        )}
      </View>
    </Section>
  );
}

// ---------- Çıkış (bu cihaz) ----------

function SignOut() {
  const { t } = useI18n();
  const { session } = useSession();
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    try {
      await supabase.auth.signOut();
    } finally {
      setSigningOut(false);
      router.replace("/login");
    }
  }

  return (
    <View style={styles.group}>
      {session?.user.email && <Body muted>{t("Mobile.settings.signedInAs", { email: session.user.email })}</Body>}
      <Button variant="secondary" icon="log-out-outline" label={t("Auth.signOut")} onPress={signOut} loading={signingOut} />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.lg, paddingBottom: space.xxl, gap: space.lg },
  sectionTitle: { fontFamily: fonts.heading, fontSize: 17, color: colors.text },
  small: { fontSize: 14 },
  group: { gap: space.sm },
  groupTitle: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
  row: { gap: 2 },
  rowLabel: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
  rowValue: { fontFamily: fonts.body, fontSize: 16, color: colors.text },
  rowHint: { fontFamily: fonts.body, fontSize: 13, color: colors.muted },
  stats: { flexDirection: "row", gap: space.md },
  stat: { gap: space.xs, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface2 },
  statLabel: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
  statValue: { fontFamily: fonts.heading, fontSize: 22, color: colors.text, fontVariant: ["tabular-nums"] },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.bg, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 3 },
  flex: { flex: 1 },
  divider: { height: 1, backgroundColor: colors.line, marginVertical: space.sm },
  share: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: colors.line },
  shareTitle: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
  revoke: { paddingHorizontal: space.md },
  pressed: { opacity: 0.7 },
  danger: { gap: space.md, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.danger },
  warning: { fontFamily: fonts.semibold, fontSize: 14, color: colors.danger },
});
