import { useCallback, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router, useFocusEffect } from "expo-router";
import QuotaLine from "@/components/QuotaLine";
import TabScreen from "@/components/TabScreen";
import { Button, EmptyState, Field, Loading, Notice } from "@/components/ui";
import { fetchQuota, type QuotaView } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import type { IdeaListItem, IdeaListStatus } from "@/lib/idea-status";
import { fetchIdeas } from "@/lib/ideas";
import { colors, fonts, radius, space } from "@/lib/theme";
import { useLoader } from "@/lib/use-loader";

// Fikirler: üstte fikir yazma alanı ve "Araştır"; altında fikirlerim listesi
// (ad, tarih, durum). Akışın kendisi /idea/new ekranında.

const STATUS_COLOR: Record<IdeaListStatus, string> = {
  queued: colors.muted,
  scanning: colors.brand,
  reportReady: colors.good,
  noReport: colors.medium,
  failed: colors.weak,
  accepted: colors.good,
  rejected: colors.muted,
};

export default function Ideas() {
  const { t, formatDate } = useI18n();
  const [text, setText] = useState("");
  const [inputError, setInputError] = useState<string | undefined>();
  const load = useCallback(() => fetchIdeas(), []);
  const { data: ideas, error, refreshing, refresh } = useLoader(load);
  // Bugün kalan hak (sunucudan); okunamazsa satır gizlenir
  const [quota, setQuota] = useState<QuotaView | null>(null);

  // Akıştan ya da ilerleme ekranından dönünce liste ve kalan hak güncellensin
  useFocusEffect(
    useCallback(() => {
      void refresh();
      let active = true;
      void fetchQuota().then((value) => {
        if (active) setQuota(value);
      });
      return () => {
        active = false;
      };
    }, [refresh]),
  );

  function research() {
    if (text.trim().length < 3) {
      setInputError(t("IdeaFlow.errors.invalidInput"));
      return;
    }
    setInputError(undefined);
    router.push({ pathname: "/idea/new", params: { text: text.trim() } });
    setText("");
  }

  const composer = (
    <View style={styles.composer}>
      <Field
        label={t("IdeaFlow.composer.label")}
        placeholder={t("IdeaFlow.composer.placeholder")}
        hint={t("IdeaFlow.composer.hint")}
        error={inputError}
        value={text}
        onChangeText={(value) => {
          setText(value);
          if (inputError) setInputError(undefined);
        }}
        multiline
        maxLength={4000}
        style={styles.textarea}
      />
      <Button label={t("IdeaFlow.composer.submit")} icon="search-outline" onPress={research} />
      <QuotaLine quota={quota} />
      <Text accessibilityRole="header" style={styles.listTitle}>
        {t("Mobile.ideas.listTitle")}
      </Text>
      {error && ideas !== undefined && <Notice tone="error">{t("Mobile.loadError")}</Notice>}
    </View>
  );

  const renderItem = ({ item }: { item: IdeaListItem }) => {
    const date = formatDate(item.createdAt);
    const status = t(`Mobile.ideas.status.${item.status}`);
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("Mobile.ideas.row", { title: item.title, date, status })}
        accessibilityHint={t("Mobile.ideas.open", { title: item.title })}
        onPress={() => router.push({ pathname: "/idea/[id]", params: { id: item.id } })}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <View style={styles.rowMain}>
          <Text style={styles.title} numberOfLines={2}>
            {item.title}
          </Text>
          <Text style={styles.date}>{date}</Text>
        </View>
        <View style={styles.badge}>
          <View style={[styles.dot, { backgroundColor: STATUS_COLOR[item.status] }]} />
          <Text style={[styles.badgeText, { color: STATUS_COLOR[item.status] }]}>{status}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} accessible={false} />
      </Pressable>
    );
  };

  return (
    <TabScreen title={t("Mobile.ideas.title")}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <FlatList
          data={ideas ?? []}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          ListHeaderComponent={composer}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={styles.gap} />}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.brand} colors={[colors.brand]} />}
          ListEmptyComponent={
            ideas === undefined && !error ? (
              <Loading />
            ) : error ? (
              <EmptyState
                icon="cloud-offline-outline"
                title={t("AppStatus.error.title")}
                body={t("Mobile.loadError")}
                action={<Button variant="secondary" label={t("Mobile.retry")} onPress={refresh} loading={refreshing} />}
              />
            ) : (
              <EmptyState icon="bulb-outline" title={t("Mobile.ideas.emptyTitle")} body={t("Mobile.ideas.emptyBody")} />
            )
          }
        />
      </KeyboardAvoidingView>
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { paddingHorizontal: space.lg, paddingBottom: space.xl },
  composer: { gap: space.md, paddingBottom: space.md },
  textarea: { minHeight: 112, paddingTop: space.md, textAlignVertical: "top" },
  listTitle: { fontFamily: fonts.heading, fontSize: 16, color: colors.text, marginTop: space.md },
  gap: { height: space.sm },
  row: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  pressed: { backgroundColor: colors.surface2 },
  rowMain: { flex: 1, gap: 2 },
  title: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22, color: colors.text },
  date: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
  badge: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "40%" },
  dot: { width: 8, height: 8, borderRadius: 4 },
  badgeText: { fontFamily: fonts.medium, fontSize: 13, flexShrink: 1 },
});
