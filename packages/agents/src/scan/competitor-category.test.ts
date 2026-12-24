import { test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import type { IdeaDefinition, Source } from "@sra/shared";
import { runScanAgent, type ScanModelOutput } from "./run.ts";
import {
  agentQueries,
  COMPETITOR_CATEGORY_EXTRA_SEARCHES,
  competitorCategoryQuery,
  DEEP_SEARCHES_PER_AGENT,
  SCAN_SEARCHES_PER_AGENT,
} from "./specs.ts";

// Rakip ajanının genel kategori sorgusu. Sahte arama + sahte model, ağ yok. Fikirler ÖRNEKTİR.

const base: IdeaDefinition = {
  title: "Örnek Mobil Şarj",
  problem: "Örnek problem",
  target_customer: "EV owners",
  solution: "Technicians drive to the car and charge it on site",
  value_proposition: "Örnek değer",
  sector: "Electric vehicles",
  geography: "Texas, United States",
  revenue_model: "Per charge fee",
  stage: "idea",
  keywords_tr: ["mobil elektrikli araç şarj hizmeti", "yerinde şarj"],
  keywords_en: ["mobile EV charging service", "on-site charging"],
};

const dental: IdeaDefinition = {
  ...base,
  title: "Örnek Diş Hatırlatıcı",
  solution: "A SaaS app that sends appointment reminders by SMS",
  geography: "United States",
  keywords_en: ["dental appointment reminder", "patient SMS reminders"],
  keywords_tr: ["diş randevu hatırlatma", "hasta SMS"],
};

test("kategori sorgusu: US eyalet / ülke, yazılım / şirket; TR 'firmaları Türkiye'", () => {
  assert.equal(competitorCategoryQuery(base, "US"), "mobile EV charging service companies in Texas");
  assert.equal(competitorCategoryQuery(dental, "US"), "dental appointment reminder software in the US");
  assert.equal(competitorCategoryQuery(base, "TR"), "mobil elektrikli araç şarj hizmeti firmaları Türkiye");
  // Anahtar kelime yoksa sektör; tür sözcüğü tekrar edilmez
  assert.equal(competitorCategoryQuery({ ...base, keywords_en: [], geography: "USA" }, "US"), "Electric vehicles companies in the US");
  assert.equal(competitorCategoryQuery({ ...base, keywords_en: ["fleet charging companies"] }, "US"), "fleet charging companies in Texas");
  assert.equal(competitorCategoryQuery({ ...base, keywords_tr: [], sector: "Belirtilmedi" }, "TR"), "");
});

test("arama sayısı: rakip ajanı en fazla +1 (taramada 3, derinde 5); diğer ajanlar aynı", () => {
  assert.equal(COMPETITOR_CATEGORY_EXTRA_SEARCHES, 1);
  for (const region of ["US", "TR"] as const) {
    const scan = agentQueries("competitors", base, "scan", region);
    const deep = agentQueries("competitors", base, "deep", region);
    assert.equal(scan.length, SCAN_SEARCHES_PER_AGENT + 1, region);
    assert.ok(deep.length <= DEEP_SEARCHES_PER_AGENT + 1, region);
    assert.equal(scan.at(-1), competitorCategoryQuery(base, region));
    assert.equal(deep.at(-1), competitorCategoryQuery(base, region));
    for (const agent of ["market", "patents", "grants"] as const) {
      assert.ok(agentQueries(agent, base, "scan", region).length <= SCAN_SEARCHES_PER_AGENT, `${region} ${agent}`);
      assert.ok(agentQueries(agent, base, "deep", region).every((q) => q !== competitorCategoryQuery(base, region)));
    }
  }
});

test("tarama: kategori sorgusu aranır; toplam arama 3; direct etiketi ve kaynak kuralları aynı", async () => {
  const calls: string[] = [];
  const results: Source[][] = [
    [],
    [],
    [{ id: "x", url: "https://www.example-charge.com/", title: "Örnek Charge Co", snippet: "Örnek Charge Co offers mobile EV charging in Texas.", accessed_at: "2026-12-24T10:00:00Z" }],
  ];
  const search = async (q: string) => (calls.push(q), results[calls.length - 1] ?? []);
  const model = new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [
        {
          type: "text",
          text: JSON.stringify({
            findings: [{ claim: "Örnek Charge Co offers mobile EV charging in Texas", value: null, unit: null, source_ids: ["c1"] }],
            rows: [{ name: "Örnek Charge Co", url: null, product: "mobile EV charging", price: null, pricing_model: null, difference: "örnek", direct: "true", source_id: "c1" }],
            confidence: "medium",
          } satisfies ScanModelOutput),
        },
      ],
      finishReason: { unified: "stop", raw: undefined },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 1, text: 1, reasoning: undefined },
      },
      warnings: [],
    }),
  });
  const { output } = await runScanAgent({ agent: "competitors", definition: base, locale: "en", region: "US" }, { model, search });
  assert.equal(calls.length, SCAN_SEARCHES_PER_AGENT + COMPETITOR_CATEGORY_EXTRA_SEARCHES);
  assert.equal(calls[2], "mobile EV charging service companies in Texas");
  assert.equal(output?.table?.[0].direct, true);
  assert.equal(output?.sources[0].id, "c1");
});
