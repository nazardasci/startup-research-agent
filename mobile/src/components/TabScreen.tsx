import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Body, Heading } from "@/components/ui";
import { colors, space } from "@/lib/theme";

// Sekme ekranı: başlık + açıklama + içerik (alt çubuk kendi güvenli alanını yönetir)
export default function TabScreen({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={styles.safe}>
      <View style={styles.header}>
        <Heading>{title}</Heading>
        {description ? <Body muted>{description}</Body> : null}
      </View>
      {children}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.md, gap: space.xs },
});
