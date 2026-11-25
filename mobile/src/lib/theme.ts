import type { ScoreBand } from "@sra/agents/score";

// Web ile aynı koyu tema (web/src/app/globals.css)
export const colors = {
  bg: "#0B1220",
  surface: "#121A2B",
  surface2: "#182238",
  line: "#22304A",
  input: "#56698F",
  text: "#E6EAF2",
  muted: "#8A96AD",
  brand: "#22D3EE",
  onBrand: "#0B1220",
  danger: "#FCA5A5",
  good: "#34D399",
  medium: "#FBBF24",
  weak: "#F87171",
} as const;

export const bandColors: Record<ScoreBand, string> = {
  good: colors.good,
  medium: colors.medium,
  weak: colors.weak,
};

// Başlık Sora, metin Figtree (@expo-google-fonts; _layout.tsx'te yüklenir)
export const fonts = {
  heading: "Sora_600SemiBold",
  headingBold: "Sora_700Bold",
  body: "Figtree_400Regular",
  medium: "Figtree_500Medium",
  semibold: "Figtree_600SemiBold",
} as const;

/** En küçük dokunma hedefi (px) */
export const TOUCH = 44;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 16 } as const;
