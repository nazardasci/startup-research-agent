// Uygulama ikonlarını web'deki "fikir beyni" çiziminden (web/src/components/IdeaBrain.tsx)
// üretir: koyu tema arka planı, camgöbeği yarımküreler, sinir ağı düğümleri.
// Çalıştırma (kök dizinden):  node mobile/scripts/generate-icons.mjs
// sharp, kökteki node_modules'tan gelir (web'in next bağımlılığı).
import sharp from "sharp";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "assets");

const BG = "#0B1220";
const CYAN = "#22d3ee";
const CYAN_LIGHT = "#67e8f9";
const TEXT = "#e6eaf2";

// IdeaBrain.tsx ile aynı geometri (480 x 400 görünüm, beyin merkezi ~ 240,182)
const LEFT_HEMISPHERE =
  "M235,84 C216,72 190,74 174,92 C152,94 136,114 140,138 C121,152 120,182 135,197 " +
  "C124,220 134,246 158,252 C164,274 190,286 212,278 C222,292 235,290 235,278 Z";
const LEFT_GYRI = [
  "M226,100 C208,96 192,106 196,122",
  "M162,118 C178,124 182,142 170,154",
  "M224,138 C204,132 190,146 200,162 C208,174 198,188 184,190",
  "M146,170 C160,168 166,180 160,192",
  "M152,214 C170,210 182,222 178,238",
  "M226,206 C210,204 200,218 208,232 C214,244 206,256 194,258",
  "M228,168 C218,176 220,190 230,196",
];
const NODES = [
  [200, 110], [165, 150], [212, 160], [150, 200], [195, 205], [225, 240], [180, 250],
  [280, 110], [318, 142], [268, 170], [330, 196], [285, 214], [258, 246], [305, 256],
];
const HALF_EDGES = [[0, 1], [0, 2], [1, 2], [1, 3], [2, 4], [3, 4], [3, 6], [4, 5], [4, 6], [5, 6]];
const EDGES = [...HALF_EDGES, ...HALF_EDGES.map(([a, b]) => [a + 7, b + 7]), [0, 7], [2, 9], [4, 11], [5, 12]];
const ACCENT = new Set([2, 6, 7, 10, 12]);

const CX = 240;
const CY = 182;

/**
 * size: kare görünümün kenarı (beyin ~240 birim genişlikte; küçük size = büyük beyin).
 * background: false ise saydam. mono: Android tematik ikon için tek renk (beyaz).
 */
function brainSvg({ size, background = true, glow = background, mono = false }) {
  const x0 = CX - size / 2;
  const y0 = CY - size / 2;
  const stroke = mono ? "#ffffff" : CYAN_LIGHT;
  const line = mono ? "#ffffff" : TEXT;
  const hemi = (mirror) => `
    <g transform="${mirror ? `translate(${2 * CX} 0) scale(-1 1)` : ""}">
      <path d="${LEFT_HEMISPHERE}" fill="${stroke}" fill-opacity="${mono ? 0.25 : 0.07}"
        stroke="${stroke}" stroke-opacity="${mono ? 1 : 0.9}" stroke-width="3.2" stroke-linejoin="round"/>
      <g fill="none" stroke="${line}" stroke-opacity="${mono ? 0.8 : 0.45}" stroke-width="2.2" stroke-linecap="round">
        ${LEFT_GYRI.map((d) => `<path d="${d}"/>`).join("")}
      </g>
    </g>`;
  const edges = EDGES.map(
    ([a, b]) => `<line x1="${NODES[a][0]}" y1="${NODES[a][1]}" x2="${NODES[b][0]}" y2="${NODES[b][1]}"/>`,
  ).join("");
  const nodes = NODES.map(([x, y], i) => {
    const accent = ACCENT.has(i);
    const fill = mono ? "#ffffff" : accent ? CYAN : TEXT;
    return `<circle cx="${x}" cy="${y}" r="${accent ? 7 : 5.5}" fill="${fill}" fill-opacity="${accent || mono ? 1 : 0.75}"/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${size} ${size}" width="1024" height="1024">
  <defs>
    <radialGradient id="glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${CYAN}" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="${CYAN}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  ${background ? `<rect x="${x0}" y="${y0}" width="${size}" height="${size}" fill="${BG}"/>` : ""}
  ${glow ? `<circle cx="${CX}" cy="${CY}" r="${size * 0.42}" fill="url(#glow)"/>` : ""}
  ${hemi(false)}${hemi(true)}
  <g stroke="${line}" stroke-opacity="${mono ? 0.7 : 0.4}" stroke-width="1.8">${edges}</g>
  ${nodes}
</svg>`;
}

function backgroundSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <radialGradient id="glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${CYAN}" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="${CYAN}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1024" height="1024" fill="${BG}"/>
  <circle cx="512" cy="512" r="420" fill="url(#glow)"/>
</svg>`;
}

const outputs = [
  // Tam ikon (iOS ve eski Android): kenardan kenara koyu, saydam piksel yok
  ["icon.png", brainSvg({ size: 370 })],
  // Adaptive icon ön plan: saydam; beyin, maskenin güvenli alanında (merkez %66 daire) kalır
  ["android-icon-foreground.png", brainSvg({ size: 570, background: false })],
  ["android-icon-background.png", backgroundSvg()],
  ["android-icon-monochrome.png", brainSvg({ size: 570, background: false, mono: true })],
  // Splash: saydam; arka plan rengi app.json'daki expo-splash-screen ayarından gelir
  ["splash-icon.png", brainSvg({ size: 290, background: false })],
];

for (const [name, svg] of outputs) {
  await sharp(Buffer.from(svg)).png().toFile(path.join(ASSETS, name));
  console.log("yazıldı:", name);
}
await sharp(Buffer.from(brainSvg({ size: 330 }))).resize(48, 48).png().toFile(path.join(ASSETS, "favicon.png"));
console.log("yazıldı: favicon.png");
