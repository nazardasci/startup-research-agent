import type { UsageRecord } from "./models.ts";

// Tahmini maliyet (CLAUDE.md kural 4: her işin bütçe sınırı var). Tüm fiyatlar
// burada; jobs.spent_usd ve bütçe kontrolü (tarama 0.25 $, detaylı rapor 1 $)
// bu hesaptan gelir.
//
// Legacy (2026-11-15, fiyat derleyen sitelerden; resmî sayfalar açılamadı):
//   Tavily: temel arama 1 kredi, kullandıkça öde 0.008 USD/kredi
//   Groq openai/gpt-oss-120b: 0.15 / 0.60 USD (1M girdi / çıktı token)
//   Gemini 3.5 Flash: 1.50 / 9.00 USD (1M girdi / çıktı token)
// Claude (2026-12-16, resmî fiyat sayfası:
// https://platform.claude.com/docs/en/about-claude/pricing):
//   claude-haiku-5-5: 0.10 / 0.50 USD; prompt 100.000 token'ı aşarsa o istek 0.50 / 2.50 USD
//   claude-sonnet-5-5: 2 / 10 USD
//   claude-opus-5-5: 4 / 20 USD
// Claude'da düşünme (thinking) token'ları çıktı token'ı olarak ücretlendirilir ve
// kullanım bilgisinde çıktıya dahildir. Önbellek (prompt caching) kullanılmıyor;
// girdi token'larının tamamı taban fiyattan hesaplanır.
// Tabloda olmayan Claude modeli (SRA_CLAUDE_MODEL_* ile seçilmiş): en pahalı
// Claude fiyatıyla hesaplanır (bütçeyi küçük göstermesin). Değişirse güncelleyin.

type Rate = { input: number; output: number };
type ClaudeRate = Rate & { longPrompt?: { overInputTokens: number } & Rate };

export const PRICES = {
  asOf: "2026-12-16",
  tavilyCreditUsd: 0.008,
  perMillionTokens: {
    groq: { input: 0.15, output: 0.6 },
    google: { input: 1.5, output: 9.0 },
  },
  claude: {
    "claude-haiku-5-5": { input: 0.1, output: 0.5, longPrompt: { overInputTokens: 100_000, input: 0.5, output: 2.5 } },
    "claude-sonnet-5-5": { input: 2, output: 10 },
    "claude-opus-5-5": { input: 4, output: 20 },
  } satisfies Record<string, ClaudeRate>,
  /** Tabloda olmayan Claude modeli (Claude Fable 5.1 liste fiyatı: en pahalı genel model) */
  claudeUnknown: { input: 10, output: 50 },
} as const;

/** Bir çağrının fiyatı (1M token başına): sağlayıcı, model ve (Haiku 5.5) prompt uzunluğu */
export function ratesFor(usage: Pick<UsageRecord, "provider" | "modelId" | "inputTokens">): Rate {
  if (usage.provider.startsWith("anthropic")) {
    const known = (PRICES.claude as Record<string, ClaudeRate>)[usage.modelId];
    if (!known) return PRICES.claudeUnknown;
    if (known.longPrompt && usage.inputTokens > known.longPrompt.overInputTokens) return known.longPrompt;
    return known;
  }
  if (usage.provider.startsWith("groq")) return PRICES.perMillionTokens.groq;
  // Bilinmeyen sağlayıcı: Gemini fiyatıyla hesapla (bütçeyi küçük göstermesin)
  return PRICES.perMillionTokens.google;
}

/** Tavily kredisi ve token kullanımından tahmini USD maliyeti. */
export function estimateCostUsd(searchCredits: number, usage: UsageRecord[]): number {
  let usd = searchCredits * PRICES.tavilyCreditUsd;
  for (const u of usage) {
    const r = ratesFor(u);
    usd += (u.inputTokens * r.input + u.outputTokens * r.output) / 1_000_000;
  }
  return usd;
}
