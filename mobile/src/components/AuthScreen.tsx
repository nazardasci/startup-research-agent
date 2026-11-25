import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Body, Heading } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { colors, fonts, space } from "@/lib/theme";

// Giriş ve kayıt ekranlarının ortak çerçevesi: marka, başlık, açıklama, form.
export default function AuthScreen({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.brand}>
            <View style={styles.mark} />
            <Text style={styles.brandText}>{t("Brand.name")}</Text>
          </View>
          <View style={styles.intro}>
            <Heading style={styles.title}>{title}</Heading>
            <Body muted>{description}</Body>
          </View>
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** Form alanlarından ilk hata (shared zod şemasının "Auth.errors" anahtarı) */
export function firstErrors(issues: readonly { path: PropertyKey[]; message: string }[]) {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const field = String(issue.path[0] ?? "");
    if (field && !errors[field]) errors[field] = issue.message;
  }
  return errors;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { flexGrow: 1, justifyContent: "center", padding: space.xl, gap: space.xl },
  brand: { flexDirection: "row", alignItems: "center", gap: space.sm },
  mark: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.brand },
  brandText: { fontFamily: fonts.heading, fontSize: 16, color: colors.text },
  intro: { gap: space.sm },
  title: { fontSize: 28, lineHeight: 36 },
});
