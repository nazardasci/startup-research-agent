// Web API'sine JSON isteği (saf; fetch dışarıdan verilir, test edilir).
// Hata kodları web ile aynı (IdeaFlow.errors.*, IdeaDetailPage.decision.errors.*);
// sunucuya hiç ulaşılamazsa "unreachable".

export type FlowError = "unauthorized" | "invalidInput" | "defineFailed" | "invalidDefinition" | "dailyLimit" | "createFailed";

/** unreachable: sunucuya hiç ulaşılamadı (yanlış IP, web kapalı, farklı ağ) */
export type ApiFailure<E extends string = FlowError> = { code: E | "unauthorized" | "unreachable"; limit?: number };

export type ApiResult<T, E extends string = FlowError> = { ok: true; data: T } | ({ ok: false } & ApiFailure<E>);

export const FLOW_ERRORS = ["unauthorized", "invalidInput", "defineFailed", "invalidDefinition", "dailyLimit", "createFailed"] as const;

export type Fetch = typeof fetch;

/** Saf kısım (test edilir): isteği gönderir, yanıtı ApiResult'a çevirir. */
export async function postJson<T, E extends string = FlowError>(
  fetcher: Fetch,
  url: string,
  token: string | null,
  body: unknown,
  fallback: E,
  /** Sunucudan aynen alınan hata kodları; diğerleri fallback olur */
  codes: readonly string[] = FLOW_ERRORS,
): Promise<ApiResult<T, E>> {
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
  const code = typeof json?.error === "string" && codes.includes(json.error) ? (json.error as E) : fallback;
  return { ok: false, code, ...(typeof json?.limit === "number" ? { limit: json.limit } : {}) };
}


/** Web'deki paylaşım sayfasının adresi (ShareButton ile aynı biçim) */
export function shareUrl(apiUrl: string, locale: string, token: string): string {
  return `${apiUrl.replace(/\/+$/, "")}/${locale}/share/${token}`;
}

/** Adres yerel ağda mı (192.168.x, 10.x, 172.16-31.x, localhost): paylaşım linki sadece o ağda açılır */
export function isLocalNetworkUrl(url: string): boolean {
  const host = /^https?:\/\/([^/:]+)/i.exec(url)?.[1]?.toLowerCase() ?? "";
  return (
    host === "localhost" ||
    host.endsWith(".local") ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  );
}
