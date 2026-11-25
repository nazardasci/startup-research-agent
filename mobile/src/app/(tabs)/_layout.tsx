import { Ionicons } from "@expo/vector-icons";
import type { ColorValue } from "react-native";
import { Tabs } from "expo-router/js-tabs";
import { useI18n } from "@/lib/i18n";
import { colors, fonts } from "@/lib/theme";

type IconName = keyof typeof Ionicons.glyphMap;

function icon(name: IconName) {
  return function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <Ionicons name={name} size={size} color={typeof color === "string" ? color : undefined} />;
  };
}

// Alt sekme çubuğu: Fikirler, Raporlar, Ayarlar
export default function TabsLayout() {
  const { t } = useI18n();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.bg },
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.line, minHeight: 56 },
        tabBarLabelStyle: { fontFamily: fonts.medium, fontSize: 12 },
        tabBarItemStyle: { minHeight: 44 },
      }}
    >
      <Tabs.Screen name="ideas" options={{ title: t("Mobile.tabs.ideas"), tabBarIcon: icon("bulb-outline") }} />
      <Tabs.Screen name="reports" options={{ title: t("Mobile.tabs.reports"), tabBarIcon: icon("document-text-outline") }} />
      <Tabs.Screen name="settings" options={{ title: t("Mobile.tabs.settings"), tabBarIcon: icon("settings-outline") }} />
    </Tabs>
  );
}
