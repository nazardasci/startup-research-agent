import { useState, type ReactNode, type Ref } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputInstance,
  type TextInputProps,
  type TextProps,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { ScoreBand } from "@sra/agents/score";
import { useI18n } from "@/lib/i18n";
import { bandColors, colors, fonts, radius, space, TOUCH } from "@/lib/theme";

// Ortak arayüz parçaları. Dokunma hedefleri en az 44px; renk tek başına bilgi
// taşımaz (bant her zaman yazıyla da gösterilir).

type IconName = keyof typeof Ionicons.glyphMap;

export function Heading({ style, ...props }: TextProps) {
  return <Text accessibilityRole="header" {...props} style={[styles.heading, style]} />;
}

export function Body({ muted, style, ...props }: TextProps & { muted?: boolean }) {
  return <Text {...props} style={[styles.body, muted && styles.muted, style]} />;
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  loading?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
};

export function Button({ label, onPress, variant = "primary", loading, disabled, icon, style, ...a11y }: ButtonProps) {
  const inactive = disabled || loading;
  const tint = variant === "primary" ? colors.onBrand : variant === "ghost" ? colors.brand : variant === "danger" ? colors.danger : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      {...a11y}
      onPress={onPress}
      disabled={inactive}
      style={({ pressed }) => [
        styles.button,
        variant === "primary" && styles.buttonPrimary,
        variant === "secondary" && styles.buttonSecondary,
        variant === "danger" && styles.buttonDanger,
        pressed && styles.pressed,
        inactive && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={tint} />
      ) : (
        icon && <Ionicons name={icon} size={18} color={tint} accessible={false} />
      )}
      <Text style={[styles.buttonLabel, { color: tint }]}>{label}</Text>
    </Pressable>
  );
}

type FieldProps = TextInputProps & {
  label: string;
  error?: string;
  hint?: string;
  secure?: boolean;
  ref?: Ref<TextInputInstance>;
};

export function Field({ label, error, hint, secure, style, ref, ...props }: FieldProps) {
  const { t } = useI18n();
  const [hidden, setHidden] = useState(true);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.inputRow, error ? styles.inputError : null]}>
        <TextInput
          ref={ref}
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          placeholderTextColor={colors.muted}
          selectionColor={colors.brand}
          secureTextEntry={secure && hidden}
          {...props}
          style={[styles.input, style]}
        />
        {secure && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t(hidden ? "Mobile.auth.showPassword" : "Mobile.auth.hidePassword")}
            onPress={() => setHidden((h) => !h)}
            style={styles.eye}
          >
            <Ionicons name={hidden ? "eye-outline" : "eye-off-outline"} size={20} color={colors.muted} />
          </Pressable>
        )}
      </View>
      {error ? (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : hint ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
    </View>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "error"; children: ReactNode }) {
  return (
    <View
      accessibilityRole={tone === "error" ? "alert" : undefined}
      accessibilityLiveRegion="polite"
      style={[styles.notice, tone === "error" && styles.noticeError]}
    >
      <Text style={[styles.body, tone === "error" && styles.danger]}>{children}</Text>
    </View>
  );
}

/** Bant: renkli nokta + yazı (Zayıf / Orta / İyi) */
export function BandLabel({ band }: { band: ScoreBand }) {
  const { t } = useI18n();
  return (
    <View style={styles.band}>
      <View style={[styles.dot, { backgroundColor: bandColors[band] }]} />
      <Text style={[styles.bandText, { color: bandColors[band] }]}>{t(`Score.bands.${band}`)}</Text>
    </View>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: IconName; title: string; body: string; action?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Ionicons name={icon} size={28} color={colors.brand} accessible={false} />
      </View>
      <Heading style={styles.emptyTitle}>{title}</Heading>
      <Body muted style={styles.center}>
        {body}
      </Body>
      {action}
    </View>
  );
}

export function Loading() {
  const { t } = useI18n();
  return (
    <View style={styles.empty}>
      <ActivityIndicator color={colors.brand} size="large" accessibilityLabel={t("Common.loading")} />
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { fontFamily: fonts.heading, fontSize: 24, lineHeight: 32, color: colors.text },
  body: { fontFamily: fonts.body, fontSize: 16, lineHeight: 24, color: colors.text },
  muted: { color: colors.muted },
  danger: { color: colors.danger },
  center: { textAlign: "center" },
  button: {
    minHeight: TOUCH,
    borderRadius: radius.sm,
    paddingHorizontal: space.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
  },
  buttonPrimary: { backgroundColor: colors.brand },
  buttonSecondary: { backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.line },
  buttonDanger: { backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.danger },
  buttonLabel: { fontFamily: fonts.semibold, fontSize: 16 },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.5 },
  field: { gap: space.xs },
  label: { fontFamily: fonts.medium, fontSize: 14, color: colors.text },
  inputRow: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.input,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
  },
  inputError: { borderColor: colors.danger },
  input: { flex: 1, minHeight: 48, paddingHorizontal: space.md, fontFamily: fonts.body, fontSize: 16, color: colors.text },
  eye: { width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center" },
  error: { fontFamily: fonts.body, fontSize: 14, color: colors.danger },
  hint: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
  notice: { padding: space.md, borderRadius: radius.sm, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.line },
  noticeError: { borderColor: colors.danger },
  band: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  bandText: { fontFamily: fonts.medium, fontSize: 14 },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.md, padding: space.xl },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.surface2,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { fontSize: 20, lineHeight: 28, textAlign: "center" },
});
