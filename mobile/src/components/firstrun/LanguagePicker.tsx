import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import IdeonMark from "@/components/IdeonMark";
import { Body, Button, Heading } from "@/components/ui";
import { useFirstRun, useI18n } from "@/lib/i18n";
import { LOCALE_NAMES, LOCALES } from "@/lib/translate";
import { colors, fonts, radius, space, TOUCH } from "@/lib/theme";

// İlk açılış: dil seçimi. Telefonun dili desteklenen dillerden biriyse önceden
// seçili gelir. Seçeneğe dokununca metinler hemen o dile geçer; Devam ile kaydedilir.
// Diller kendi adıyla yazılır (Türkçe, English, Español, Русский).
export default function LanguagePicker() {
  const { t, locale } = useI18n();
  const { previewLocale, chooseLocale } = useFirstRun();

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.head}>
          <IdeonMark size={64} />
          <Heading style={styles.title}>{t("Mobile.language.title")}</Heading>
          <Body muted style={styles.center}>
            {t("Mobile.language.body")}
          </Body>
        </View>
        <View accessibilityRole="radiogroup" style={styles.list}>
          {LOCALES.map((value) => {
            const selected = value === locale;
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                accessibilityLanguage={value}
                onPress={() => previewLocale(value)}
                style={({ pressed }) => [styles.option, selected && styles.selected, pressed && styles.pressed]}
              >
                <Text style={[styles.optionText, selected && styles.selectedText]}>
                  {LOCALE_NAMES[value]}
                </Text>
                <Ionicons
                  name={selected ? "checkmark-circle" : "ellipse-outline"}
                  size={22}
                  color={selected ? colors.brand : colors.muted}
                  accessible={false}
                />
              </Pressable>
            );
          })}
        </View>
        <Button label={t("Mobile.language.continue")} icon="arrow-forward" onPress={() => chooseLocale(locale)} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  content: { flexGrow: 1, justifyContent: "center", padding: space.xl, gap: space.xl },
  head: { alignItems: "center", gap: space.md },
  title: { fontSize: 28, lineHeight: 36, textAlign: "center" },
  center: { textAlign: "center" },
  list: { gap: space.sm },
  option: {
    minHeight: TOUCH + 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.xl,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  selected: { borderColor: colors.brand, borderWidth: 2, backgroundColor: colors.brandSoft },
  pressed: { opacity: 0.8 },
  optionText: { fontFamily: fonts.medium, fontSize: 17, color: colors.text },
  selectedText: { fontFamily: fonts.semibold },
});
