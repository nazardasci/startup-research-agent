// Ideon uygulama ikonlarını üretir: koyu #16181F zemin üstünde turkuaz #2EC4B6 "i"
// (nokta = fikir kıvılcımı, arkasında hafif ışıma). Geometri uygulamadaki
// IdeonMark bileşeniyle aynıdır (100x100 kutu: nokta 50,27 r=11; gövde x 41-59, y 44-80).
// Çalıştırma (kök dizinden):  node mobile/scripts/generate-icons.mjs
// sharp, kökteki node_modules'tan gelir (web'in next bağımlılığı).
import sharp from "sharp";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "assets");

// mobile/src/lib/theme.ts ile aynı renkler
const BG = "#16181F";
const ACCENT = "#2EC4B6";

/**
 * scale: işaretin 1024'lük tuvaldeki boyu (1 = 100 birimlik kutu tuvali doldurur).
 * background: false ise saydam. mono: Android tematik ikon için tek renk (beyaz).
 */
function markSvg({ scale, background = true, glow = true, mono = false }) {
  const size = 100 / scale; // görünüm kutusu: işaret ortada, etrafı boş
  const o = 50 - size / 2;
  const fill = mono ? "#ffffff" : ACCENT;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${o} ${o} ${size} ${size}" width="1024" height="1024">
  <defs>
    <radialGradient id="glow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${ACCENT}" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="${ACCENT}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  ${background ? `<rect x="${o}" y="${o}" width="${size}" height="${size}" fill="${BG}"/>` : ""}
  ${glow && !mono ? `<circle cx="50" cy="27" r="26" fill="url(#glow)"/>` : ""}
  <circle cx="50" cy="27" r="11" fill="${fill}"/>
  <rect x="41" y="44" width="18" height="36" rx="9" fill="${fill}"/>
</svg>`;
}

function backgroundSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" fill="${BG}"/></svg>`;
}

const outputs = [
  // Tam ikon (iOS ve eski Android): kenardan kenara koyu, saydam piksel yok
  ["icon.png", markSvg({ scale: 0.62 })],
  // Adaptive icon ön plan: saydam; işaret maskenin güvenli alanında (merkez %66 daire) kalır
  ["android-icon-foreground.png", markSvg({ scale: 0.42, background: false })],
  ["android-icon-background.png", backgroundSvg()],
  ["android-icon-monochrome.png", markSvg({ scale: 0.42, background: false, mono: true })],
  // Splash: saydam; arka plan rengi app.json'daki expo-splash-screen ayarından gelir
  ["splash-icon.png", markSvg({ scale: 0.7, background: false })],
];

for (const [name, svg] of outputs) {
  await sharp(Buffer.from(svg)).png().toFile(path.join(ASSETS, name));
  console.log("yazıldı:", name);
}
await sharp(Buffer.from(markSvg({ scale: 0.8, glow: false }))).resize(48, 48).png().toFile(path.join(ASSETS, "favicon.png"));
console.log("yazıldı: favicon.png");
