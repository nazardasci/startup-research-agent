import { agentModelId, agentModelsFromEnv, getAgentModel, type AgentModelMap } from "@sra/agents";
import type { Logger } from "./log.ts";
import { scanConcurrencyFromEnv, type ScanJobDeps } from "./scan-job.ts";

// Ajan başına Groq modeli (SRA_AGENT_MODELS, bkz. packages/agents/src/agentModels.ts).
// Değişken yoksa ya da geçersizse: makeModel = getModel("fast"), modelKey yok,
// eşzamanlılık varsayılanı 2 (eski davranış). Geri dönüş: değişkeni silmek.

export type AgentModelDeps = Pick<ScanJobDeps, "makeModel" | "modelKey" | "scanConcurrency"> & {
  agentModels: AgentModelMap | null;
};

export function agentModelDeps(env: NodeJS.ProcessEnv, log: Logger): AgentModelDeps {
  const { map, warning } = agentModelsFromEnv(env);
  if (warning) log.warn("SRA_AGENT_MODELS kullanılmıyor", { reason: warning });
  return {
    agentModels: map,
    scanConcurrency: scanConcurrencyFromEnv(env, Boolean(map)),
    makeModel: (onUsage, onFallback, agent) => getAgentModel(agent, map, env, { onUsage, onFallback }),
    ...(map ? { modelKey: (agent) => agentModelId(agent, map, env) } : {}),
  };
}
