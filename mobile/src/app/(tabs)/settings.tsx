import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import TabScreen from "@/components/TabScreen";
import { Body, Button } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { LOCALES } from "@/lib/translate";
import { colors, fonts, radius, space, TOUCH } from "@/lib/theme";

const LANGUAGE_NAMES = { tr: "Türkçe", en: "English" } as const;

// Ayarlar: dil (TR/EN) ve çıkış
export default function Settings() {
  const { t, locale, setLocale } = useI18n();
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
    <TabScreen title={t("Mobile.settings.title")}>
      <View style={styles.content}>
        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            {t("Mobile.settings.language")}
          </Text>
          <View accessibilityRole="radiogroup" accessibilityLabel={t("LocaleSwitcher.label")} style={styles.options}>
            {LOCALES.map((option) => {
              const selected = option === locale;
              return (
                <Pressable
                  key={option}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={LANGUAGE_NAMES[option]}
                  onPress={() => setLocale(option)}
                  style={({ pressed }) => [styles.option, selected && styles.optionSelected, pressed && styles.pressed]}
                >
                  <Text style={styles.code}>{t(`LocaleSwitcher.${option}`)}</Text>
                  <Text style={styles.optionText}>{LANGUAGE_NAMES[option]}</Text>
                  {selected && <Ionicons name="checkmark" size={20} color={colors.brand} accessible={false} />}
                </Pressable>
              );
            })}
          </View>
          <Body muted style={styles.hint}>
            {t("Mobile.settings.languageHint")}
          </Body>
        </View>

        <View style={styles.section}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            {t("Mobile.settings.account")}
          </Text>
          {session?.user.email && <Body muted>{t("Mobile.settings.signedInAs", { email: session.user.email })}</Body>}
          <Button variant="secondary" icon="log-out-outline" label={t("Auth.signOut")} onPress={signOut} loading={signingOut} />
        </View>
      </View>
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.lg, gap: space.xxl },
  section: { gap: space.md },
  sectionTitle: { fontFamily: fonts.heading, fontSize: 16, color: colors.text },
  options: { borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, overflow: "hidden" },
  option: {
    minHeight: TOUCH + 8,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
    backgroundColor: colors.surface,
  },
  optionSelected: { backgroundColor: colors.surface2 },
  pressed: { opacity: 0.8 },
  code: { fontFamily: fonts.semibold, fontSize: 14, color: colors.muted, width: 28 },
  optionText: { flex: 1, fontFamily: fonts.body, fontSize: 16, color: colors.text },
  hint: { fontSize: 14 },
});
