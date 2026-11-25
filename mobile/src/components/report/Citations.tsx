import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import type { ReportSentence, Source } from "@sra/shared";
import { openUrl } from "@/components/SourceLinks";
import { Body, Button, Heading } from "@/components/ui";
import { hostOf } from "@/lib/full-report";
import { useI18n } from "@/lib/i18n";
import { colors, fonts, radius, space } from "@/lib/theme";

// Rapor cümleleri ve [sN] kaynak etiketleri. Etikete dokununca kaynağın
// başlığı, alan adı ve linki açılır pencerede gösterilir (web'deki
// ReportInteractions'ın karşılığı). Kaynak kontrolünün işaretlediği cümleler
// gri ve uyarı simgesiyle gösterilir.

const CitationContext = createContext<(id: string) => void>(() => {});

export function CitationProvider({ sources, children }: { sources: Source[]; children: ReactNode }) {
  const { t, formatDate } = useI18n();
  const [openId, setOpenId] = useState<string | null>(null);
  const byId = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);
  const source = openId ? byId.get(openId) : undefined;
  const close = () => setOpenId(null);

  return (
    <CitationContext.Provider value={setOpenId}>
      {children}
      <Modal visible={openId !== null} transparent animationType="fade" onRequestClose={close}>
        <Pressable style={styles.backdrop} onPress={close} accessibilityRole="button" accessibilityLabel={t("Mobile.flow.close")}>
          {/* İçerideki dokunuşlar pencereyi kapatmasın */}
          <Pressable style={styles.dialog} onPress={() => {}} accessibilityViewIsModal>
            <Text style={styles.kicker}>{t("ReportPage.sourceRef", { id: openId ?? "" })}</Text>
            {source ? (
              <>
                <Heading style={styles.title}>{source.title}</Heading>
                <Text style={styles.host}>{hostOf(source.url)}</Text>
                <Text style={styles.url} numberOfLines={3} selectable>
                  {source.url}
                </Text>
                <Text style={styles.host}>{t("ReportPage.accessed", { date: formatDate(source.accessed_at) })}</Text>
                <Button icon="open-outline" label={t("Mobile.report.openSource")} onPress={() => openUrl(source.url)} />
              </>
            ) : (
              <Body muted>{t("Mobile.report.sourceMissing")}</Body>
            )}
            <Button variant="ghost" label={t("Mobile.flow.close")} onPress={close} />
          </Pressable>
        </Pressable>
      </Modal>
    </CitationContext.Provider>
  );
}

/** Bir Text'in içine yerleşir (iç içe Text: satır sarması bozulmaz) */
export function SentenceText({ sentence }: { sentence: ReportSentence }) {
  const { t } = useI18n();
  const open = useContext(CitationContext);
  const note = sentence.flag ? t(`ReportPage.flag.${sentence.flag}`) : null;
  return (
    <>
      <Text style={note ? styles.flagged : undefined} accessibilityLabel={note ? `${note}: ${sentence.text}` : undefined}>
        {note ? "⚠ " : ""}
        {sentence.text}
      </Text>
      {sentence.source_ids.map((id) => (
        <Text
          key={id}
          style={styles.cite}
          onPress={() => open(id)}
          accessibilityRole="link"
          accessibilityLabel={t("ReportPage.sourceRef", { id })}
          suppressHighlighting={false}
        >
          {" "}[{id}]
        </Text>
      ))}
      <Text> </Text>
    </>
  );
}

export function Sentences({ items, style }: { items: ReportSentence[]; style?: object }) {
  return (
    <Text style={[styles.text, style]}>
      {items.map((sentence, i) => (
        <SentenceText key={i} sentence={sentence} />
      ))}
    </Text>
  );
}

/** Tek kaynak etiketi (tablo kartlarında adın yanında) */
export function Cite({ id }: { id: string }) {
  const { t } = useI18n();
  const open = useContext(CitationContext);
  return (
    <Text style={styles.cite} onPress={() => open(id)} accessibilityRole="link" accessibilityLabel={t("ReportPage.sourceRef", { id })}>
      {" "}[{id}]
    </Text>
  );
}

/** Madde listesi: her madde bir cümle */
export function SentenceList({ items, ordered = false }: { items: ReportSentence[]; ordered?: boolean }) {
  return (
    <View style={styles.list}>
      {items.map((item, i) => (
        <View key={i} style={styles.item}>
          <Text style={styles.bullet} accessible={false}>
            {ordered ? `${i + 1}.` : "•"}
          </Text>
          <Sentences items={[item]} style={styles.itemText} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  text: { fontFamily: fonts.body, fontSize: 16, lineHeight: 26, color: colors.text },
  flagged: { color: colors.muted, fontSize: 15 },
  cite: { fontFamily: fonts.semibold, fontSize: 13, color: colors.brand },
  list: { gap: 6 },
  item: { flexDirection: "row", gap: space.sm },
  bullet: { width: 18, fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: colors.muted },
  itemText: { flex: 1, fontSize: 15, lineHeight: 22 },
  backdrop: { flex: 1, justifyContent: "center", padding: space.lg, backgroundColor: "rgba(0,0,0,0.6)" },
  dialog: {
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  kicker: { fontFamily: fonts.medium, fontSize: 12, color: colors.brand, textTransform: "uppercase", letterSpacing: 0.5 },
  title: { fontSize: 18, lineHeight: 26 },
  host: { fontFamily: fonts.medium, fontSize: 14, color: colors.muted },
  url: { fontFamily: fonts.body, fontSize: 13, color: colors.muted },
});
