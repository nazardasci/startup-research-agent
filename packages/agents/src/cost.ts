import type { UsageRecord } from "./models.ts";

// Tahmini maliyet (CLAUDE.md kural 4: her işin bütçe sınırı var).
// Ücretsiz katmanda gerçek ödeme yok; bütçe kontrolü yine de liste
// fiyatlarıyla tahmin edilen tutar üzerinden yapılır.
// Fiyatlar 2026-11-15'te fiyat derleyen sitelerden alındı (resmî sayfalar
// doğrudan açılamadı); değişirse burayı güncelleyin.
//   Tavily: temel arama 1 kredi, kullandıkça öde 0.008 USD/kredi
//   Groq openai/gpt-oss-120b: 0.15 / 0.60 USD (1M girdi / çıktı token)
//   Gemini 3.5 Flash: 1.50 / 9.00 USD (1M girdi / çıktı token)
export const PRICES = {
  asOf: "2026-11-15",
  tavilyCreditUsd: 0.008,
  perMillionTokens: {
    groq: { input: 0.15, output: 0.6 },
    google: { input: 1.5, output: 9.0 },
  },
} as const;

function rates(provider: string) {
  if (provider.startsWith("groq")) return PRICES.perMillionTokens.groq;
  // Bilinmeyen sağlayıcı: pahalı olanla hesapla (bütçeyi küçük göstermesin)
  return PRICES.perMillionTokens.google;
}

/** Tavily kredisi ve token kullanımından tahmini USD maliyeti. */
export function estimateCostUsd(searchCredits: number, usage: UsageRecord[]): number {
  let usd = searchCredits * PRICES.tavilyCreditUsd;
  for (const u of usage) {
    const r = rates(u.provider);
    usd += (u.inputTokens * r.input + u.outputTokens * r.output) / 1_000_000;
  }
  return usd;
}
