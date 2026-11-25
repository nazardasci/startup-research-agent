import type { IdeaDefinition } from "@sra/shared";
import type { DefineAnswer, DefineResult } from "@sra/agents";
import { env } from "./env";
import { postJson, type ApiResult, type FlowError } from "./http";
import { supabase } from "./supabase";
import type { Locale } from "./translate";

// Web API'si (EXPO_PUBLIC_API_URL). Ağır işler (model çağrısı, iş kuyruğu)
// sunucuda kalır; mobil sadece kullanıcının Supabase oturum token'ını gönderir
// (Authorization: Bearer). Hata kodları web ile aynı: IdeaFlow.errors.*
// (@sra/agents'tan sadece tip alınır; model kodu uygulamaya girmez.)

export type { ApiFailure, ApiResult, FlowError } from "./http";

async function accessToken(): Promise<string | null> {
  // getSession süresi dolmak üzere olan token'ı yeniler
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

/** Tanım adımı: metin + cevaplar -> sorular | tanım | ret gerekçesi */
export async function defineIdea(input: { locale: Locale; text: string; round: number; answers: DefineAnswer[] }) {
  const result = await postJson<DefineResult | { status: "error"; error: FlowError }>(
    fetch,
    `${env.apiUrl}/api/ideas/define`,
    await accessToken(),
    input,
    "defineFailed",
  );
  if (result.ok && result.data.status === "error") return { ok: false as const, code: result.data.error };
  return result as ApiResult<DefineResult>;
}

/** Onaylanan tanımı kaydeder, taramayı kuyruğa alır -> fikir id'si */
export async function createIdea(definition: IdeaDefinition, locale: Locale) {
  const result = await postJson<{ id?: string }>(fetch, `${env.apiUrl}/api/ideas`, await accessToken(), { definition, locale }, "createFailed");
  if (result.ok && !result.data.id) return { ok: false as const, code: "createFailed" as const };
  return result as ApiResult<{ id: string }>;
}
