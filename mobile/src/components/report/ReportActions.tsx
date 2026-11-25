import { useState } from "react";
import { Modal, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import Chips from "@/components/Chips";
import { Body, Button, Heading, Notice } from "@/components/ui";
import { createShareLink, reportPdfUrl, SHARE_DAYS, type ApiFailure, type ReportError, type ShareDays } from "@/lib/api";
import { env } from "@/lib/env";
import { pdfFileName } from "@/lib/full-report";
import { isLocalNetworkUrl } from "@/lib/http";
import { useI18n } from "@/lib/i18n";
import { colors, fonts, space, TOUCH } from "@/lib/theme";

// Rapor işlemleri:
//   PDF indir: web'in PDF route'u imzalı URL verir (60 sn) -> dosya telefonun
//     önbelleğine indirilir (expo-file-system File API) -> paylaşım menüsü
//     açılır (expo-sharing): Dosyalar'a kaydet, WhatsApp, e-posta...
//   Paylaşım linki: süre seçilir (1 / 7 / 30 gün), link oluşturulur ve
//     telefonun paylaşım menüsü açılır.

export default function ReportActions({ reportId, title }: { reportId: string; title: string }) {
  const { t, locale } = useI18n();
  const [pdfState, setPdfState] = useState<"idle" | "preparing" | "failed">("idle");
  const [shareOpen, setShareOpen] = useState(false);

  async function downloadPdf() {
    if (pdfState === "preparing") return;
    setPdfState("preparing");
    try {
      const result = await reportPdfUrl(reportId, locale);
      if (!result.ok) throw new Error(result.code);
      // Aynı rapor tekrar indirilirse üzerine yazılır
      const file = new File(Paths.cache, pdfFileName(title, reportId, locale));
      const downloaded = await File.downloadFileAsync(result.data.url, file, { idempotent: true });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(downloaded.uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: t("ReportPage.pdf.download") });
      }
      setPdfState("idle");
    } catch {
      setPdfState("failed");
    }
  }

  return (
    <View style={styles.actions}>
      <View style={styles.row}>
        <Button
          style={styles.flex}
          icon="download-outline"
          label={pdfState === "preparing" ? t("ReportPage.pdf.preparing") : t("ReportPage.pdf.download")}
          loading={pdfState === "preparing"}
          onPress={() => void downloadPdf()}
        />
        <Button style={styles.flex} variant="secondary" icon="link-outline" label={t("ReportPage.share.button")} onPress={() => setShareOpen(true)} />
      </View>
      {pdfState === "failed" && <Notice tone="error">{t("ReportPage.pdf.error")}</Notice>}
      <ShareSheet visible={shareOpen} reportId={reportId} onClose={() => setShareOpen(false)} />
    </View>
  );
}

function ShareSheet({ visible, reportId, onClose }: { visible: boolean; reportId: string; onClose: () => void }) {
  const { t, locale } = useI18n();
  const s = (key: string, params?: Record<string, string | number>) => t(`ReportPage.share.${key}`, params);
  const [days, setDays] = useState<ShareDays>(7);
  const [pending, setPending] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<ApiFailure<ReportError> | null>(null);
  const [copied, setCopied] = useState(false);

  const openShare = (link: string) => Share.share({ message: link, url: link }).catch(() => {});

  async function create() {
    if (pending) return;
    setPending(true);
    setError(null);
    setCopied(false);
    const result = await createShareLink(reportId, days, locale);
    setPending(false);
    if (!result.ok) return setError(result);
    setUrl(result.data.url);
    void openShare(result.data.url);
  }

  const close = () => {
    if (pending) return;
    setUrl(null);
    setError(null);
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <View style={styles.sheet}>
        <View style={styles.sheetHead}>
          <Heading style={styles.title}>{s("title")}</Heading>
          <Pressable accessibilityRole="button" accessibilityLabel={s("close")} onPress={close} style={styles.close}>
            <Ionicons name="close" size={24} color={colors.text} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.sheetBody}>
          <Body muted>{s("description")}</Body>
          {isLocalNetworkUrl(env.apiUrl) && <Notice>{t("Mobile.report.lanShareNote", { url: env.apiUrl })}</Notice>}
          <Text style={styles.label}>{s("duration")}</Text>
          <Chips
            label={s("duration")}
            options={SHARE_DAYS.map((d) => ({ value: String(d), label: s("days", { count: d }) }))}
            value={String(days)}
            onChange={(value) => setDays(Number(value) as ShareDays)}
            disabled={pending}
          />
          {error && (
            <Notice tone="error">{error.code === "unreachable" ? t("Mobile.flow.unreachable", { url: env.apiUrl }) : s("error")}</Notice>
          )}
          <Button icon="link-outline" label={pending ? s("creating") : s("create")} onPress={() => void create()} loading={pending} />
          {url && (
            <View style={styles.result}>
              <Text style={styles.label}>{s("created")}</Text>
              <Text style={styles.url} selectable accessibilityLabel={s("linkLabel")}>
                {url}
              </Text>
              <View style={styles.row}>
                <Button style={styles.flex} icon="share-outline" label={t("Mobile.report.shareAgain")} onPress={() => void openShare(url)} />
                <Button
                  style={styles.flex}
                  variant="secondary"
                  icon={copied ? "checkmark" : "copy-outline"}
                  label={copied ? s("copied") : s("copy")}
                  onPress={() =>
                    Clipboard.setStringAsync(url).then(
                      (ok) => setCopied(ok),
                      () => setCopied(false),
                    )
                  }
                />
              </View>
            </View>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  actions: { gap: space.sm },
  row: { flexDirection: "row", gap: space.sm },
  flex: { flex: 1 },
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
  title: { fontSize: 20, lineHeight: 28 },
  close: { width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center" },
  sheetBody: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  label: { fontFamily: fonts.medium, fontSize: 14, color: colors.text },
  result: { gap: space.sm, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.line },
  url: { fontFamily: fonts.body, fontSize: 14, color: colors.brand },
});
