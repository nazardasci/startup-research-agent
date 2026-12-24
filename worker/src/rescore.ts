import { codeScore, marketHasStrongSource, type CodeCriterion } from "@sra/agents";
import type { AgentName, AgentOutput, CriterionScore } from "@sra/shared";

// Puanlama sürüm 2 karşılaştırması (docs/scoring.md): kayıtlı ajan çıktılarından
// kod hesaplı kriterleri yeni kurallarla hesaplar. Saf fonksiyon (test edilir);
// model çağırmaz, veritabanına yazmaz. CLI: rescore-compare.ts.

export type RescoreRow = {
  criterion: "competition" | "patent_risk" | "funding" | "market";
  /** Kayıtlı puan: önce ön rapordaki, yoksa ajanın */
  old: number | null;
  /** Yeni kuralla puan (hesaplanamazsa null) */
  new: number | null;
  note: string;
};

const AGENT_FOR: Record<CodeCriterion, AgentName> = { competition: "competitors", patent_risk: "patents", funding: "grants" };

export function rescoreJob(outputs: readonly AgentOutput[], reportScores: readonly CriterionScore[] | null): RescoreRow[] {
  const oldOf = (criterion: string, agent: AgentName) =>
    reportScores?.find((s) => s.criterion === criterion)?.value ?? outputs.find((o) => o.agent === agent)?.score.value ?? null;
  const rows: RescoreRow[] = (Object.keys(AGENT_FOR) as CodeCriterion[]).map((criterion) => {
    const output = outputs.find((o) => o.agent === AGENT_FOR[criterion]);
    const old = oldOf(criterion, AGENT_FOR[criterion]);
    if (!output) return { criterion, old, new: null, note: "ajan sonucu yok" };
    const computed = codeScore(criterion, output, "tr");
    const detail = Object.entries(computed.detail)
      .map(([k, v]) => `${k}=${v}`)
      .join(" ");
    return { criterion, old, new: computed.value, note: computed.labeled ? detail : `etiket yok (${detail})` };
  });
  // Pazar: model puanı, yeni kural sadece üst sınır (A/B kaynak yoksa en fazla 3)
  const market = outputs.find((o) => o.agent === "market");
  const oldMarket = oldOf("market", "market");
  if (!market || oldMarket === null) rows.push({ criterion: "market", old: oldMarket, new: null, note: "ajan sonucu yok" });
  else {
    const strong = marketHasStrongSource(market);
    rows.push({
      criterion: "market",
      old: oldMarket,
      new: strong ? oldMarket : Math.min(oldMarket, 3),
      note: strong ? "A/B kaynak var" : "A/B kaynak yok: üst sınır 3",
    });
  }
  return rows;
}
