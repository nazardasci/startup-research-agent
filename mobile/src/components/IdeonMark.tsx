import Svg, { Circle, Rect } from "react-native-svg";
import { colors } from "@/lib/theme";

// Ideon işareti: koyu zemin üstünde turkuaz "i" (nokta = fikir kıvılcımı).
// Uygulama ikonu da aynı ölçülerle üretilir (mobile/scripts/generate-icons.mjs).
// Geometri 100x100 kutuda: nokta (50, 27) r=11, gövde x 41-59, y 44-80.
export const MARK = { dot: { cx: 50, cy: 27, r: 11 }, stem: { x: 41, y: 44, width: 18, height: 36, rx: 9 } } as const;

export default function IdeonMark({ size = 40, tile = true }: { size?: number; tile?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessible={false}>
      {tile && <Rect x={0} y={0} width={100} height={100} rx={26} fill={colors.surface} />}
      <Circle {...MARK.dot} fill={colors.brand} />
      <Rect {...MARK.stem} fill={colors.brand} />
    </Svg>
  );
}
