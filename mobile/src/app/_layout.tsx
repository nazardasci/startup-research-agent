import { useFonts } from "expo-font";
import { DarkTheme, Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StyleSheet } from "react-native";
import { Figtree_400Regular, Figtree_500Medium, Figtree_600SemiBold } from "@expo-google-fonts/figtree";
import { Sora_600SemiBold, Sora_700Bold } from "@expo-google-fonts/sora";
import LanguagePicker from "@/components/firstrun/LanguagePicker";
import Onboarding from "@/components/firstrun/Onboarding";
import { Body, Heading, Loading } from "@/components/ui";
import { missingEnv } from "@/lib/env";
import { I18nProvider, useFirstRun, useI18n } from "@/lib/i18n";
import { SessionProvider, useSession } from "@/lib/session";
import { colors, fonts, space } from "@/lib/theme";

// Kök düzen: yazı tipleri, dil, oturum. İlk açılışta önce dil seçimi, sonra
// tanıtım (bir kez; Ayarlar'dan tekrar izlenebilir), sonra uygulama.
// Oturum yoksa sadece giriş/kayıt, varsa sekmeler ve rapor detayı açılabilir (Stack.Protected).

const theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: colors.brand,
    background: colors.bg,
    card: colors.surface,
    text: colors.text,
    border: colors.line,
  },
};

function ConfigError() {
  const { t } = useI18n();
  return (
    <SafeAreaView style={styles.config}>
      <Heading>{t("Mobile.config.title")}</Heading>
      <Body muted>{t("Mobile.config.body", { names: missingEnv.join(", ") })}</Body>
    </SafeAreaView>
  );
}

function Root() {
  const { t } = useI18n();
  const { session, loading } = useSession();
  const { stage } = useFirstRun();
  if (missingEnv.length) return <ConfigError />;
  if (loading || stage === null) return <Loading />;
  if (stage === "language") return <LanguagePicker />;
  if (stage === "onboarding") return <Onboarding />;
  const signedIn = session !== null;
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.brand,
        headerTitleStyle: { fontFamily: fonts.heading, color: colors.text },
      }}
    >
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="report/[id]" options={{ headerShown: true, title: t("Mobile.report.title"), headerBackTitle: t("Mobile.report.back") }} />
        <Stack.Screen name="idea/new" options={{ headerShown: true, title: t("Mobile.flow.title"), headerBackTitle: t("Mobile.report.back") }} />
        <Stack.Screen name="idea/[id]" options={{ headerShown: true, title: t("Mobile.idea.title"), headerBackTitle: t("Mobile.report.back") }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      <Stack.Screen name="index" />
    </Stack>
  );
}

export default function RootLayout() {
  const [loaded, error] = useFonts({ Sora_600SemiBold, Sora_700Bold, Figtree_400Regular, Figtree_500Medium, Figtree_600SemiBold });
  return (
    <SafeAreaProvider style={styles.root}>
      <ThemeProvider value={theme}>
        <I18nProvider>
          <SessionProvider>
            <StatusBar style="light" />
            {/* Yazı tipi yüklenemezse sistem yazı tipiyle devam edilir */}
            {loaded || error ? <Root /> : <Loading />}
          </SessionProvider>
        </I18nProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  config: { flex: 1, backgroundColor: colors.bg, padding: space.xl, gap: space.md, justifyContent: "center" },
});
