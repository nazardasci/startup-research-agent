import { useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View, type ScrollViewInstance } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import type { IdeaDefinition } from "@sra/shared";
import type { AskableField, DefineAnswer, DefineQuestion, DefineResult } from "@sra/agents";
import { flattenAnswers, setRoundAnswers, type AnswersByRound } from "../../../../web/src/lib/ideas/answers.ts";
import DefineQuestions from "@/components/DefineQuestions";
import DefinitionForm from "@/components/DefinitionForm";
import QuotaLine from "@/components/QuotaLine";
import { Body, Button, Heading, Loading, Notice } from "@/components/ui";
import { createIdea, defineIdea, fetchQuota, QUOTA_ERRORS, quotaParams, type ApiFailure, type QuotaView } from "@/lib/api";
import { env } from "@/lib/env";
import { useI18n } from "@/lib/i18n";
import { colors, radius, space } from "@/lib/theme";

// Yeni fikir akışı (web'deki IdeaFlow ile aynı):
//   metin -> POST /api/ideas/define -> sorular (en fazla 2 tur) | tanım kartı | ret gerekçesi
//   tanım onaylanınca POST /api/ideas -> /idea/[id] (canlı ilerleme)

type Phase =
  | { kind: "loading" }
  | { kind: "questions"; round: number; questions: DefineQuestion[] }
  | { kind: "definition"; definition: IdeaDefinition; missing: AskableField[] }
  | { kind: "rejected"; reason: string }
  | { kind: "failed" };

function phaseOf(result: DefineResult): Phase {
  if (result.status === "questions") return { kind: "questions", round: result.round, questions: result.questions };
  if (result.status === "definition") return { kind: "definition", definition: result.definition, missing: result.missing };
  return { kind: "rejected", reason: result.reason };
}

export default function NewIdea() {
  const { text: rawText } = useLocalSearchParams<{ text: string }>();
  const text = String(rawText ?? "");
  const { t, locale } = useI18n();
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [answersByRound, setAnswersByRound] = useState<AnswersByRound>({});
  const [error, setError] = useState<ApiFailure | null>(null);
  const [pending, setPending] = useState(false);
  // Çift dokunmayı engeller (React yeniden çizmeden gelen ikinci dokunuş)
  const inFlight = useRef(false);
  const scroll = useRef<ScrollViewInstance>(null);
  // Kalan günlük hak (tarama onaylanınca bir hak düşer); okunamazsa satır gizlenir
  const [quota, setQuota] = useState<QuotaView | null>(null);
  useEffect(() => {
    let active = true;
    void fetchQuota().then((value) => {
      if (active) setQuota(value);
    });
    return () => {
      active = false;
    };
  }, []);

  // İlk tanım adımı
  useEffect(() => {
    let active = true;
    defineIdea({ locale, text, round: 0, answers: [] }).then((result) => {
      if (!active) return;
      if (result.ok) setPhase(phaseOf(result.data));
      else {
        setError(result);
        setPhase({ kind: "failed" });
      }
    });
    return () => {
      active = false;
    };
  }, [locale, text]);

  async function run(task: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    try {
      await task();
    } finally {
      inFlight.current = false;
      setPending(false);
      scroll.current?.scrollTo({ y: 0, animated: true });
    }
  }

  function submitAnswers(round: number, roundAnswers: DefineAnswer[]) {
    const next = setRoundAnswers(answersByRound, round, roundAnswers);
    setAnswersByRound(next);
    void run(async () => {
      const result = await defineIdea({ locale, text, round, answers: flattenAnswers(next) });
      if (result.ok) setPhase(phaseOf(result.data));
      else setError(result);
    });
  }

  function confirm(definition: IdeaDefinition) {
    void run(async () => {
      // Rapor dili: arayüz es/ru ise o dil, değilse Ayarlar'daki varsayılan
      const result = await createIdea(definition, locale);
      if (result.ok) router.replace({ pathname: "/idea/[id]", params: { id: result.data.id } });
      else setError(result);
    });
  }

  /** İlk adım başarısız olduysa (ağ, model) aynı metinle yeniden */
  function retry() {
    void run(async () => {
      const result = await defineIdea({ locale, text, round: 0, answers: [] });
      if (result.ok) {
        setAnswersByRound({});
        setPhase(phaseOf(result.data));
      } else setError(result);
    });
  }

  const startOver = () => router.back();

  const errorText = (failure: ApiFailure) =>
    failure.code === "unreachable"
      ? t("Mobile.flow.unreachable", { url: env.apiUrl })
      : t(`IdeaFlow.errors.${failure.code}`, quotaParams(failure));
  const quotaError = error ? QUOTA_ERRORS.includes(error.code) : false;

  const errorNotice = error && (
    <View style={styles.errorBox} accessibilityRole="alert">
      {quotaError && <Heading style={styles.errorTitle}>{t("Mobile.flow.dailyLimitTitle")}</Heading>}
      <Notice tone="error">{errorText(error)}</Notice>
    </View>
  );

  let body;
  if (phase.kind === "loading") {
    body = (
      <View style={styles.loading}>
        <Loading />
        <Body muted style={styles.center}>
          {t("IdeaFlow.composer.pending")}
        </Body>
      </View>
    );
  } else if (phase.kind === "questions") {
    body = (
      <DefineQuestions
        key={phase.round}
        round={phase.round}
        questions={phase.questions}
        pending={pending}
        onSubmit={(answers) => submitAnswers(phase.round, answers)}
        onStartOver={startOver}
      />
    );
  } else if (phase.kind === "definition") {
    body = (
      <DefinitionForm
        definition={phase.definition}
        missing={phase.missing}
        pending={pending}
        onConfirm={confirm}
        onInvalid={() => setError({ code: "invalidDefinition" })}
        onStartOver={startOver}
      />
    );
  } else if (phase.kind === "rejected") {
    body = (
      <View style={styles.rejected} accessibilityRole="alert">
        <Heading style={styles.errorTitle}>{t("IdeaFlow.rejected.title")}</Heading>
        <Body>{phase.reason}</Body>
        <Body muted>{t("Mobile.flow.rejectedHint")}</Body>
        <Button label={t("IdeaFlow.startOver")} onPress={startOver} />
      </View>
    );
  } else {
    // Günlük kota doluysa tekrar denemenin anlamı yok (model zaten çağrılmadı)
    body = (
      <View style={styles.errorBox}>
        {!quotaError && <Button label={t("Mobile.retry")} onPress={retry} loading={pending} />}
        <Button variant={quotaError ? "secondary" : "ghost"} label={t("IdeaFlow.startOver")} onPress={startOver} disabled={pending} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={96}>
      <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <QuotaLine quota={quota} />
        {errorNotice}
        {body}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl },
  loading: { paddingVertical: space.xxl, gap: space.md },
  center: { textAlign: "center" },
  errorBox: { gap: space.sm },
  errorTitle: { fontSize: 20, lineHeight: 28 },
  rejected: {
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.danger,
  },
});
