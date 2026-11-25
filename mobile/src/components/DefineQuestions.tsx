import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import type { DefineAnswer, DefineQuestion } from "@sra/agents";
import Chips from "@/components/Chips";
import { Body, Button, Field, Heading } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { colors, fonts, radius, space } from "@/lib/theme";

// Netleştirici sorular (web'deki DefineQuestions ile aynı kurallar): seçenekli
// sorularda düğmeler, her soruda ayrıca kısa metin alanı. Boş bırakılan soru
// gönderilmez (kullanıcı bilmiyorsa atlayabilir). En fazla 2 tur.
const MAX_ROUNDS = 2;

export default function DefineQuestions({
  round,
  questions,
  pending,
  onSubmit,
  onStartOver,
}: {
  round: number;
  questions: DefineQuestion[];
  pending: boolean;
  onSubmit: (answers: DefineAnswer[]) => void;
  onStartOver: () => void;
}) {
  const { t } = useI18n();
  const [values, setValues] = useState<string[]>(() => questions.map(() => ""));
  const setValue = (index: number, value: string) => setValues((prev) => prev.map((v, i) => (i === index ? value : v)));

  function submit() {
    onSubmit(
      questions.flatMap((q, i) => {
        const answer = values[i].trim();
        return answer ? [{ field: q.field, question: q.text, answer }] : [];
      }),
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={styles.titleRow}>
          <Heading style={styles.title}>{t("IdeaFlow.questions.title")}</Heading>
          <Text style={styles.round}>{t("IdeaFlow.questions.round", { round, max: MAX_ROUNDS })}</Text>
        </View>
        <Body muted>{t("IdeaFlow.questions.intro")}</Body>
      </View>
      {questions.map((q, i) => (
        <View key={q.field} style={styles.question}>
          {q.options.length > 0 && (
            <>
              <Body>{q.text}</Body>
              <Chips
                label={q.text}
                options={q.options.map((o) => ({ value: o, label: o }))}
                value={values[i]}
                onChange={(v) => setValue(i, v)}
                disabled={pending}
                toggle
              />
            </>
          )}
          <Field
            label={q.options.length > 0 ? t("IdeaFlow.questions.otherPlaceholder") : q.text}
            placeholder={q.options.length > 0 ? t("IdeaFlow.questions.otherPlaceholder") : t("IdeaFlow.questions.placeholder")}
            value={values[i]}
            onChangeText={(v) => setValue(i, v)}
            maxLength={1000}
            editable={!pending}
          />
        </View>
      ))}
      <View style={styles.actions}>
        <Button
          label={pending ? t("IdeaFlow.questions.pending") : t("IdeaFlow.questions.submit")}
          onPress={submit}
          loading={pending}
        />
        <Button variant="ghost" label={t("IdeaFlow.startOver")} onPress={onStartOver} disabled={pending} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.lg, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  head: { gap: space.xs },
  titleRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: space.sm, flexWrap: "wrap" },
  title: { fontSize: 20, lineHeight: 28, flexShrink: 1 },
  round: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
  question: { gap: space.sm, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.line },
  actions: { gap: space.sm },
});
