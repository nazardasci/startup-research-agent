import { useRef, useState } from "react";
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { PivotReason } from "../../../web/src/lib/ideas/versions.ts";
import { Card, Label, Tag } from "@/components/Section";
import { Body, Button, Field, Heading, Notice } from "@/components/ui";
import { decide, quotaParams, type ApiFailure, type DecisionBody, type DecisionError } from "@/lib/api";
import { env } from "@/lib/env";
import { useI18n } from "@/lib/i18n";
import type { DecisionView } from "@/lib/idea-detail";
import { colors, fonts, radius, space, TOUCH } from "@/lib/theme";

// Ön rapordan sonra üç karar (web'deki DecisionPanel ile aynı API ve kurallar):
//   Ele: onay sorulur, fikir arşivlenir.
//   İyileştir: pivot önerileri rapordaki ilgili kriterle birlikte seçilir ya da
//     serbest metin yazılır; yeni sürüm ve yeni tarama. En fazla 2 tur; dolunca
//     buton devre dışı ve neden yazılı.
//   Kabul et: derin araştırma kuyruğa alınır.
// Başarılı olunca onChanged fikri yeniden okur (yeni iş canlı izlenir).

type Failure = ApiFailure<DecisionError>;

export function useDecisionError() {
  const { t } = useI18n();
  return (failure: Failure) =>
    failure.code === "unreachable"
      ? t("Mobile.flow.unreachable", { url: env.apiUrl })
      : t(`IdeaDetailPage.decision.errors.${failure.code}`, quotaParams(failure));
}

const CUSTOM = "custom";

export default function DecisionArea({
  ideaId,
  reportId,
  reasons,
  view,
  onChanged,
}: {
  ideaId: string;
  reportId: string;
  reasons: PivotReason[];
  view: DecisionView;
  onChanged: () => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const d = (key: string, params?: Record<string, string | number>) => t(`IdeaDetailPage.decision.${key}`, params);
  const errorText = useDecisionError();
  const [pending, setPending] = useState<DecisionBody["choice"] | null>(null);
  const [error, setError] = useState<Failure | null>(null);
  const [improveOpen, setImproveOpen] = useState(false);
  const inFlight = useRef(false);

  if (view.kind === "acceptedReady") {
    return (
      <View style={styles.area}>
        <Heading style={styles.title}>{d("acceptedReadyTitle")}</Heading>
        <Body muted>{d("acceptedReadyBody")}</Body>
      </View>
    );
  }
  if (view.kind === "accepted") {
    return (
      <View style={styles.area}>
        <Notice>
          {d("acceptedTitle")} {d("acceptedBody")}
        </Notice>
      </View>
    );
  }
  if (view.kind === "rejected" || view.kind === "decided") {
    return (
      <View style={styles.area}>
        <Body muted>{d(view.kind === "rejected" ? "rejectedNote" : "decidedNote")}</Body>
      </View>
    );
  }

  const { roundsLeft } = view;

  async function submit(body: DecisionBody): Promise<boolean> {
    if (inFlight.current) return false;
    inFlight.current = true;
    setPending(body.choice);
    setError(null);
    try {
      const result = await decide(ideaId, body);
      if (!result.ok) {
        setError(result);
        return false;
      }
      await onChanged();
      return true;
    } finally {
      inFlight.current = false;
      setPending(null);
    }
  }

  function confirmReject() {
    Alert.alert(d("reject"), d("rejectConfirm"), [
      { text: d("cancel"), style: "cancel" },
      { text: d("rejectYes"), style: "destructive", onPress: () => void submit({ choice: "reject", reportId }) },
    ]);
  }

  const busy = pending !== null;
  return (
    <View style={styles.area}>
      <Heading style={styles.title}>{d("title")}</Heading>
      {error && !improveOpen && <Notice tone="error">{errorText(error)}</Notice>}
      <Text style={styles.otherLabel}>{t("Mobile.reportScreen.otherChoices")}</Text>
      <Button
        variant="secondary"
        icon="git-branch-outline"
        label={d("improve")}
        onPress={() => {
          setError(null);
          setImproveOpen(true);
        }}
        disabled={busy || roundsLeft === 0}
        accessibilityHint={roundsLeft > 0 ? d("roundsLeft", { count: roundsLeft }) : d("noRoundsLeft")}
      />
      <Button variant="danger" icon="archive-outline" label={d("reject")} onPress={confirmReject} loading={pending === "reject"} disabled={busy} />
      <Body muted style={styles.small}>
        {roundsLeft > 0 ? d("roundsLeft", { count: roundsLeft }) : d("noRoundsLeft")}
      </Body>
      {/* Kabul = derin araştırma: ekranın en altında, turkuaz ana buton */}
      <Button
        label={t("Mobile.reportScreen.deepResearch")}
        icon="sparkles-outline"
        accessibilityHint={t("Mobile.reportScreen.deepResearchHint")}
        onPress={() => void submit({ choice: "accept", reportId, locale })}
        loading={pending === "accept"}
        disabled={busy}
        style={styles.deep}
      />
      <ImproveSheet
        visible={improveOpen}
        reasons={reasons}
        roundsLeft={roundsLeft}
        pending={pending === "improve"}
        error={improveOpen && error ? errorText(error) : null}
        onClose={() => setImproveOpen(false)}
        onSubmit={async (change) => {
          if (await submit({ choice: "improve", reportId, locale, change })) setImproveOpen(false);
        }}
      />
    </View>
  );
}

function ImproveSheet({
  visible,
  reasons,
  roundsLeft,
  pending,
  error,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  reasons: PivotReason[];
  roundsLeft: number;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (change: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const d = (key: string, params?: Record<string, string | number>) => t(`IdeaDetailPage.decision.${key}`, params);
  const r = (key: string) => t(`IdeaDetailPage.report.${key}`);
  const [selected, setSelected] = useState<string>(reasons.length ? "0" : CUSTOM);
  const [custom, setCustom] = useState("");
  const change = selected === CUSTOM ? custom.trim() : (reasons[Number(selected)]?.pivot ?? "");
  // Model çalışırken pencere kapanmasın
  const close = () => {
    if (!pending) onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <KeyboardAvoidingView style={styles.sheet} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={styles.sheetHead}>
          <Heading style={styles.title}>{d("improveTitle")}</Heading>
          <Pressable accessibilityRole="button" accessibilityLabel={d("cancel")} onPress={close} disabled={pending} style={styles.close}>
            <Ionicons name="close" size={24} color={colors.text} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
          {error && <Notice tone="error">{error}</Notice>}
          <Body muted style={styles.small}>
            {d("improveLegend")}
          </Body>
          <View accessibilityRole="radiogroup" style={styles.options}>
            {reasons.map((reason, i) => {
              const checked = selected === String(i);
              return (
                <Pressable
                  key={i}
                  accessibilityRole="radio"
                  accessibilityState={{ checked, disabled: pending }}
                  disabled={pending}
                  onPress={() => setSelected(String(i))}
                  style={({ pressed }) => [styles.option, checked && styles.optionChecked, pressed && styles.pressed]}
                >
                  <Ionicons name={checked ? "radio-button-on" : "radio-button-off"} size={20} color={checked ? colors.brand : colors.muted} accessible={false} />
                  <View style={styles.optionText}>
                    <Text style={styles.pivot}>{reason.pivot}</Text>
                    <Text style={styles.reason}>
                      {d(reason.linked ? "pivotLinked" : "pivotWeakest", { criterion: r(`criterion.${reason.criterion}`), value: reason.value })}
                    </Text>
                    {reason.flag && (
                      <Tag icon={<Ionicons name="flag-outline" size={12} color={colors.medium} accessible={false} />}>{r(`flag.${reason.flag}`)}</Tag>
                    )}
                    <Text style={styles.reason} numberOfLines={2}>
                      {reason.rationale}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: selected === CUSTOM, disabled: pending }}
              disabled={pending}
              onPress={() => setSelected(CUSTOM)}
              style={({ pressed }) => [styles.option, selected === CUSTOM && styles.optionChecked, pressed && styles.pressed]}
            >
              <Ionicons
                name={selected === CUSTOM ? "radio-button-on" : "radio-button-off"}
                size={20}
                color={selected === CUSTOM ? colors.brand : colors.muted}
                accessible={false}
              />
              <Text style={styles.pivot}>{d("customOption")}</Text>
            </Pressable>
          </View>
          {selected === CUSTOM && (
            <Field
              label={d("customLabel")}
              placeholder={d("customPlaceholder")}
              value={custom}
              onChangeText={setCustom}
              maxLength={1000}
              multiline
              editable={!pending}
              autoFocus
              style={styles.textarea}
            />
          )}
          <Card style={styles.note}>
            <Label>{d("improveNote", { count: roundsLeft })}</Label>
          </Card>
          <Button label={pending ? d("improving") : d("improveSubmit")} onPress={() => void onSubmit(change)} loading={pending} disabled={change.length < 3} />
          <Button variant="ghost" label={d("cancel")} onPress={close} disabled={pending} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Tarama rapor üretemediyse: aynı sürüm için yeni tarama (tur harcamaz, günlük haktan düşer) */
export function RetryScan({ ideaId, onChanged }: { ideaId: string; onChanged: () => Promise<void> }) {
  const { t, locale } = useI18n();
  const errorText = useDecisionError();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Failure | null>(null);
  async function retry() {
    if (pending) return;
    setPending(true);
    setError(null);
    const result = await decide(ideaId, { choice: "retry", locale });
    if (result.ok) await onChanged();
    else setError(result);
    setPending(false);
  }
  return (
    <Card>
      <Heading style={styles.title}>{t("IdeaDetailPage.decision.retryTitle")}</Heading>
      <Body muted>{t("IdeaDetailPage.decision.retryBody")}</Body>
      {error && <Notice tone="error">{errorText(error)}</Notice>}
      <Button icon="refresh-outline" label={t("IdeaDetailPage.decision.retry")} onPress={() => void retry()} loading={pending} />
    </Card>
  );
}

const styles = StyleSheet.create({
  // Ön raporun altında ayrı kart (rapor kartlarından sonra gelir)
  area: { gap: space.md, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  otherLabel: { fontFamily: fonts.medium, fontSize: 14, color: colors.muted },
  deep: { minHeight: 56, marginTop: space.sm },
  title: { fontSize: 18, lineHeight: 26 },
  small: { fontSize: 14, lineHeight: 20 },
  sheet: { flex: 1, backgroundColor: colors.bg },
  sheetHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    paddingBottom: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  close: { width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center" },
  sheetBody: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  options: { gap: space.sm },
  option: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: space.md,
    minHeight: TOUCH,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  optionChecked: { borderColor: colors.brand, borderWidth: 2, backgroundColor: colors.surface2 },
  pressed: { opacity: 0.8 },
  optionText: { flex: 1, gap: 6 },
  pivot: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 15, lineHeight: 22, color: colors.text },
  reason: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.muted },
  textarea: { minHeight: 96, textAlignVertical: "top", paddingTop: space.md },
  note: { padding: space.md },
});
