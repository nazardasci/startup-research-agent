// Web API'sine JSON isteği (saf; fetch dışarıdan verilir, test edilir).
// Hata kodları web ile aynı: IdeaFlow.errors.*; sunucuya hiç ulaşılamazsa "unreachable".

export type FlowError = "unauthorized" | "invalidInput" | "defineFailed" | "invalidDefinition" | "dailyLimit" | "createFailed";

/** Sunucuya hiç ulaşılamadı (yanlış IP, web kapalı, farklı ağ) */
export type ApiFailure = { code: FlowError | "unreachable"; limit?: number };

export type ApiResult<T> = { ok: true; data: T } | ({ ok: false } & ApiFailure);

const FLOW_ERRORS: readonly string[] = ["unauthorized", "invalidInput", "defineFailed", "invalidDefinition", "dailyLimit", "createFailed"];

export type Fetch = typeof fetch;

/** Saf kısım (test edilir): isteği gönderir, yanıtı ApiResult'a çevirir. */
export async function postJson<T>(
  fetcher: Fetch,
  url: string,
  token: string | null,
  body: unknown,
  fallback: FlowError,
): Promise<ApiResult<T>> {
  if (!token) return { ok: false, code: "unauthorized" };
  let response: Response;
  try {
    response = await fetcher(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  } catch {
    return { ok: false, code: "unreachable" };
  }
  const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (response.ok && json) return { ok: true, data: json as T };
  const code = typeof json?.error === "string" && FLOW_ERRORS.includes(json.error) ? (json.error as FlowError) : fallback;
  return { ok: false, code, ...(typeof json?.limit === "number" ? { limit: json.limit } : {}) };
}

