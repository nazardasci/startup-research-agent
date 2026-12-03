import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors, fonts, radius, space, TOUCH } from "@/lib/theme";

// Seçenek düğmeleri (tek seçim). Seçili olan hem renkle hem kalın kenarla
// gösterilir; ekran okuyucuya "seçili" durumu bildirilir.
export default function Chips({
  label,
  options,
  value,
  onChange,
  disabled,
  toggle = false,
}: {
  label: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  /** true: seçili olana tekrar dokununca seçim kalkar */
  toggle?: boolean;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.row}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected, disabled: !!disabled }}
            disabled={disabled}
            onPress={() => onChange(selected && toggle ? "" : option.value)}
            style={({ pressed }) => [styles.chip, selected && styles.selected, pressed && styles.pressed, disabled && styles.disabled]}
          >
            <Text style={[styles.text, selected && styles.selectedText]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chip: {
    minHeight: TOUCH,
    justifyContent: "center",
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  selected: { borderColor: colors.brand, borderWidth: 2, backgroundColor: colors.brandSoft },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.5 },
  text: { fontFamily: fonts.body, fontSize: 15, color: colors.muted },
  selectedText: { color: colors.text, fontFamily: fonts.medium },
});
