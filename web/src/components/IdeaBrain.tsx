import { CoinsIcon, RocketIcon, ShieldCheckIcon, TrendingUpIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

// Karşılama sayfasının hero görseli: kodla çizilmiş "fikir beyni".
// Yan profilden beyin silüeti + sinir ağı gibi bağlı düğümler; çevresinde
// 4 araştırma ajanını temsil eden ikonlar. Dış dosya ya da stok görsel yok.
// Tek animasyon: .brain-pulse düğümleri sırayla parlayıp söner (globals.css;
// prefers-reduced-motion açıksa kapalı).

// Beyin içindeki düğümler [x, y]
const NODES: [number, number][] = [
  [190, 140], // 0
  [235, 110], // 1
  [285, 104], // 2
  [335, 125], // 3
  [365, 172], // 4
  [178, 200], // 5
  [222, 165], // 6
  [272, 150], // 7
  [320, 172], // 8
  [350, 215], // 9
  [208, 234], // 10
  [252, 205], // 11
  [300, 214], // 12
  [296, 248], // 13
];

// Düğümler arası bağlantılar (indeks çiftleri)
const EDGES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 6], [1, 6], [1, 7], [2, 7], [3, 8],
  [4, 8], [4, 9], [5, 6], [6, 7], [7, 8], [8, 9], [5, 10], [6, 11], [7, 11],
  [8, 12], [9, 12], [10, 11], [11, 12], [12, 13], [10, 13], [0, 5],
];

// Camgöbeği düğümler (geri kalanı beyaz, düşük opaklık)
const ACCENT = new Set([1, 7, 9, 10, 12]);
// Sırayla parlayan düğümler ve gecikmeleri (saniye, 3.6 sn döngü)
const PULSE: Record<number, number> = { 2: 0, 6: 0.9, 9: 1.8, 10: 2.7 };

// 4 ajan: ikon, konum ve beyne bağlandığı düğüm
const AGENTS = [
  { key: "market", Icon: TrendingUpIcon, x: 60, y: 70, node: 0 },
  { key: "competitors", Icon: RocketIcon, x: 420, y: 70, node: 3 },
  { key: "patents", Icon: ShieldCheckIcon, x: 60, y: 318, node: 10 },
  { key: "grants", Icon: CoinsIcon, x: 420, y: 318, node: 9 },
] as const;

const ICON_R = 24;
const ICON_SIZE = 22;

const BRAIN_PATH =
  "M150,210 C130,160 150,105 205,90 C235,70 285,72 315,92 C360,100 392,140 385,185 " +
  "C395,215 375,245 345,252 C335,272 305,280 285,270 L281,296 C280,306 268,308 266,298 " +
  "L262,266 C235,268 205,262 190,250 C165,248 148,232 150,210 Z";

export default function IdeaBrain({ className }: { className?: string }) {
  const t = useTranslations("HomePage.visual");

  return (
    <svg
      role="img"
      aria-label={t("aria")}
      viewBox="0 0 480 400"
      className={cn("h-auto w-full", className)}
    >
      <defs>
        <radialGradient id="idea-brain-glow" cx="50%" cy="46%" r="50%">
          <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.15" />
          <stop offset="100%" stopColor="#22d3ee" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Arkadaki hafif parlama */}
      <circle cx="268" cy="185" r="185" fill="url(#idea-brain-glow)" />

      {/* Ajan ikonlarını beyne bağlayan çizgiler */}
      {AGENTS.map(({ key, x, y, node }) => {
        const [nx, ny] = NODES[node];
        return (
          <line
            key={key}
            x1={x}
            y1={y}
            x2={nx}
            y2={ny}
            stroke="#67e8f9"
            strokeOpacity="0.3"
            strokeWidth="1"
            strokeDasharray="3 4"
          />
        );
      })}

      {/* Beyin silüeti ve kıvrımlar */}
      <path d={BRAIN_PATH} fill="none" stroke="#67e8f9" strokeOpacity="0.55" strokeWidth="1.5" />
      <g fill="none" stroke="#e6eaf2" strokeOpacity="0.18" strokeWidth="1.2" strokeLinecap="round">
        <path d="M262,90 C252,130 272,160 258,200" />
        <path d="M190,214 C230,198 282,206 332,194" />
        <path d="M300,256 C320,244 345,242 360,250" />
      </g>

      {/* Sinir ağı */}
      <g stroke="#e6eaf2" strokeOpacity="0.22" strokeWidth="1">
        {EDGES.map(([a, b]) => (
          <line key={`${a}-${b}`} x1={NODES[a][0]} y1={NODES[a][1]} x2={NODES[b][0]} y2={NODES[b][1]} />
        ))}
      </g>
      {NODES.map(([x, y], i) => {
        const accent = ACCENT.has(i);
        const delay = PULSE[i];
        return (
          <circle
            key={i}
            cx={x}
            cy={y}
            r={accent ? 4 : 3}
            fill={accent ? "#22d3ee" : "#e6eaf2"}
            fillOpacity={accent ? 0.9 : 0.5}
            className={delay !== undefined ? "brain-pulse" : undefined}
            style={delay !== undefined ? { animationDelay: `${delay}s` } : undefined}
          />
        );
      })}

      {/* 4 araştırma ajanı */}
      {AGENTS.map(({ key, Icon, x, y }) => (
        <g key={key}>
          <circle cx={x} cy={y} r={ICON_R} fill="#121a2b" stroke="#22304a" strokeWidth="1" />
          <Icon
            x={x - ICON_SIZE / 2}
            y={y - ICON_SIZE / 2}
            width={ICON_SIZE}
            height={ICON_SIZE}
            strokeWidth={1.5}
            color="#67e8f9"
          />
          <text
            x={x}
            y={y + ICON_R + 20}
            textAnchor="middle"
            fill="#8a96ad"
            fontSize="15"
            className="font-sans"
          >
            {t(`agents.${key}`)}
          </text>
        </g>
      ))}
    </svg>
  );
}
