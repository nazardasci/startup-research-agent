import { CoinsIcon, ShieldCheckIcon, SwordsIcon, TrendingUpIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

// Karşılama sayfasının hero görseli: kodla çizilmiş "fikir beyni".
// Üstten görünen beyin: ortadaki yarıkla ayrılmış iki yarımküre ve ince
// eğri kıvrımlar; üstünde sinir ağı gibi bağlı düğümler. Çevresinde 4
// araştırma ajanını temsil eden ikonlar. Dış dosya ya da stok görsel yok.
// Tek animasyon: .brain-pulse düğümleri sırayla parlayıp söner (globals.css;
// prefers-reduced-motion açıksa kapalı).

const VIEW_W = 480;

// Sol yarımküre (sağ yarımküre bunun x = 240 eksenine göre aynası).
// Dış kenar dalgalı, iç kenar düz: iki yarım arasında ince bir yarık kalır.
const LEFT_HEMISPHERE =
  "M235,84 C216,72 190,74 174,92 C152,94 136,114 140,138 C121,152 120,182 135,197 " +
  "C124,220 134,246 158,252 C164,274 190,286 212,278 C222,292 235,290 235,278 Z";

// Sol yarımküredeki kıvrımlar (ince eğri çizgiler)
const LEFT_GYRI = [
  "M226,100 C208,96 192,106 196,122",
  "M162,118 C178,124 182,142 170,154",
  "M224,138 C204,132 190,146 200,162 C208,174 198,188 184,190",
  "M146,170 C160,168 166,180 160,192",
  "M152,214 C170,210 182,222 178,238",
  "M226,206 C210,204 200,218 208,232 C214,244 206,256 194,258",
  "M228,168 C218,176 220,190 230,196",
];

// Düğümler [x, y]: 0-6 sol, 7-13 sağ yarımküre
const NODES: [number, number][] = [
  [200, 110], [165, 150], [212, 160], [150, 200], [195, 205], [225, 240], [180, 250],
  [280, 110], [318, 142], [268, 170], [330, 196], [285, 214], [258, 246], [305, 256],
];

// Bağlantılar: her yarımkürenin kendi ağı + iki yarımküre arasındaki köprüler
const HALF_EDGES: [number, number][] = [
  [0, 1], [0, 2], [1, 2], [1, 3], [2, 4], [3, 4], [3, 6], [4, 5], [4, 6], [5, 6],
];
const EDGES: [number, number][] = [
  ...HALF_EDGES,
  ...HALF_EDGES.map(([a, b]): [number, number] => [a + 7, b + 7]),
  [0, 7], [2, 9], [4, 11], [5, 12],
];

// Camgöbeği düğümler (geri kalanı beyaz, düşük opaklık)
const ACCENT = new Set([2, 6, 7, 10, 12]);
// Sırayla parlayan düğümler ve gecikmeleri (saniye, 3.6 sn döngü)
const PULSE: Record<number, number> = { 0: 0, 9: 0.9, 6: 1.8, 10: 2.7 };

// 4 ajan: ikon, konum ve beyne bağlandığı düğüm
const AGENTS = [
  { key: "market", Icon: TrendingUpIcon, x: 60, y: 70, node: 1 },
  { key: "competitors", Icon: SwordsIcon, x: 420, y: 70, node: 8 },
  { key: "patents", Icon: ShieldCheckIcon, x: 60, y: 318, node: 6 },
  { key: "grants", Icon: CoinsIcon, x: 420, y: 318, node: 13 },
] as const;

const ICON_R = 24;
const ICON_SIZE = 22;

/** Bir yarımküre: dalgalı dış hat + kıvrımlar. mirror: sağ yarımküre. */
function Hemisphere({ mirror = false }: { mirror?: boolean }) {
  return (
    <g transform={mirror ? `translate(${VIEW_W} 0) scale(-1 1)` : undefined}>
      <path
        d={LEFT_HEMISPHERE}
        fill="#67e8f9"
        fillOpacity="0.04"
        stroke="#67e8f9"
        strokeOpacity="0.6"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <g fill="none" stroke="#e6eaf2" strokeOpacity="0.3" strokeWidth="1.2" strokeLinecap="round">
        {LEFT_GYRI.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
    </g>
  );
}

export default function IdeaBrain({ className }: { className?: string }) {
  const t = useTranslations("HomePage.visual");

  return (
    <svg
      role="img"
      aria-label={t("aria")}
      viewBox={`0 0 ${VIEW_W} 400`}
      className={cn("h-auto w-full", className)}
    >
      <defs>
        <radialGradient id="idea-brain-glow" cx="50%" cy="46%" r="50%">
          <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.15" />
          <stop offset="100%" stopColor="#22d3ee" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Arkadaki hafif parlama */}
      <circle cx="240" cy="182" r="180" fill="url(#idea-brain-glow)" />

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

      {/* İki yarımküre ve kıvrımlar */}
      <Hemisphere />
      <Hemisphere mirror />

      {/* Sinir ağı (beynin üstünde) */}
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
