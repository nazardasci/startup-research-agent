import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { IdeaStageSchema, type IdeaDefinition } from "@sra/shared";
import type { AskableField } from "@sra/agents";
import Chips from "@/components/Chips";
import { Body, Button, Field, Heading } from "@/components/ui";
import { DEFINITION_FIELDS as FIELDS, definitionFromForm, formValues, type FormValues as Values } from "@/lib/definition-form";
import { useI18n } from "@/lib/i18n";
import { colors, fonts, radius, space } from "@/lib/theme";

// Düzenlenebilir tanım kartı (web'deki DefinitionCard ile aynı alanlar ve
// doğrulama). Metinde olmayan alanlar işaretlenir ("Belirtilmedi" yazıyor,
// uydurulmadı); kullanıcı düzeltir, onaylayınca tarama kuyruğa alınır.

export default function DefinitionForm({
  definition,
  missing,
  pending,
  onConfirm,
  onInvalid,
  onStartOver,
}: {
  definition: IdeaDefinition;
  missing: AskableField[];
  pending: boolean;
  onConfirm: (definition: IdeaDefinition) => void;
  onInvalid: () => void;
  onStartOver: () => void;
}) {
  const { t } = useI18n();
  const missingSet = new Set<string>(missing);
  const [values, setValues] = useState<Values>(() => formValues(definition));
  const set = (key: keyof Values) => (value: string) => setValues((prev) => ({ ...prev, [key]: value }));

  function confirm() {
    const parsed = definitionFromForm(values);
    if (!parsed.success) return onInvalid();
    onConfirm(parsed.data);
  }

  const label = (field: keyof IdeaDefinition, optional?: boolean) =>
    `${t(`IdeaFlow.fields.${field}`)}${optional ? ` ${t("IdeaFlow.optional")}` : ""}`;
  const missingNote = (field: keyof IdeaDefinition) => (missingSet.has(field) ? t("IdeaFlow.definition.missingNote") : undefined);

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Heading style={styles.title}>{t("IdeaFlow.definition.title")}</Heading>
        <Body muted>{t("IdeaFlow.definition.intro")}</Body>
      </View>

      {FIELDS.map(({ field, long, optional, max }) => (
        <Field
          key={field}
          label={label(field, optional)}
          hint={missingNote(field)}
          value={values[field]}
          onChangeText={set(field)}
          maxLength={max}
          multiline={long}
          editable={!pending}
          style={long ? styles.multiline : undefined}
        />
      ))}

      <View style={styles.group}>
        <Text style={styles.label}>{label("stage")}</Text>
        {missingNote("stage") && <Text style={styles.hint}>{missingNote("stage")}</Text>}
        <Chips
          label={label("stage")}
          options={IdeaStageSchema.options.map((stage) => ({ value: stage, label: t(`IdeaFlow.stages.${stage}`) }))}
          value={values.stage}
          onChange={set("stage")}
          disabled={pending}
        />
      </View>

      {(["keywords_tr", "keywords_en"] as const).map((field) => (
        <Field
          key={field}
          label={label(field)}
          hint={t("IdeaFlow.definition.keywordsHint")}
          value={values[field]}
          onChangeText={set(field)}
          maxLength={1000}
          autoCapitalize="none"
          editable={!pending}
        />
      ))}
      <Field
        label={label("assumptions", true)}
        hint={t("IdeaFlow.definition.assumptionsHint")}
        value={values.assumptions}
        onChangeText={set("assumptions")}
        maxLength={2000}
        multiline
        editable={!pending}
        style={styles.multiline}
      />

      <View style={styles.actions}>
        <Button
          label={pending ? t("IdeaFlow.definition.pending") : t("IdeaFlow.definition.submit")}
          onPress={confirm}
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
  title: { fontSize: 20, lineHeight: 28 },
  multiline: { minHeight: 88, paddingTop: space.md, textAlignVertical: "top" },
  group: { gap: space.xs },
  label: { fontFamily: fonts.medium, fontSize: 14, color: colors.text },
  hint: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
  actions: { gap: space.sm },
});
