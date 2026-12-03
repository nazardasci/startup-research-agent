import type { ScoreBand } from "@sra/agents/score";

// Ideon mobil teması (web'den bağımsız; web/src/app/globals.css'e dokunulmaz).
// Uygulamadaki bütün renkler buradan gelir; bileşenlerde sabit renk yazılmaz.
// Kontrast (WCAG): text/bg 14.6:1, muted/surface 5.6:1, onBrand/brand 7.2:1.
export const colors = {
  /** Ekran arka planı */
  bg: "#16181F",
  /** Kartlar */
  surface: "#222530",
  /** Kart içindeki ikinci katman (ikon kutusu, istatistik, sekme) */
  surface2: "#2B2F3B",
  line: "#333744",
  /** Giriş alanı çerçevesi */
  input: "#535868",
  /** Birincil metin */
  text: "#ECEAE4",
  /** İkincil metin */
  muted: "#9A9890",
  /** Vurgu: turkuaz */
  brand: "#2EC4B6",
  /** Vurgu üstündeki metin */
  onBrand: "#0B2B28",
  /** Vurgunun soluk zemini (seçili satır, rozet) */
  brandSoft: "#1D3A3B",
  danger: "#F2A39B",
  good: "#6BD49A",
  medium: "#EBC060",
  weak: "#F08A80",
  /** Modal arkası */
  backdrop: "rgba(0,0,0,0.6)",
  /** LinkedIn rozeti (marka rengi) */
  linkedin: "#0A66C2",
  onLinkedin: "#FFFFFF",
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
/** Kartlar 22, iç kutular 16, küçük öğeler 12; butonlar hap (pill) */
export const radius = { sm: 12, md: 16, lg: 22, pill: 999 } as const;
