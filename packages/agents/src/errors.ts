import { APICallError } from "ai";

// Model / API hatalarını loglanabilir hale getirir: hata türü, HTTP kodu,
// model adı ve kısaltılmış yanıt gövdesi. Anahtarlar ASLA yazılmaz: bilinen
// anahtar değişkenlerinin değerleri metinden silinir; istek gövdesinin
// tamamı (kullanıcı metni içerir) yazılmaz, sadece model adı alınır.

const SECRET_ENV_NAMES = [
  "TAVILY_API_KEY",
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "GROQ_API_KEY",
  "SUPABASE_SECRET_KEY",
];

// Anahtar biçimleri (env dışından gelse bile maskelensin)
// Groq hata mesajları hesap kimliğini (org_...) de içeriyor; anahtar değil ama
// hesaba ait olduğu için o da maskelenir.
const KEY_PATTERNS = [
  /gsk_[A-Za-z0-9_-]{8,}/g,
  /AIza[A-Za-z0-9_-]{8,}/g,
  /tvly-[A-Za-z0-9_-]{8,}/g,
  /sb_secret_[A-Za-z0-9_-]{8,}/g,
  /org_[A-Za-z0-9]{8,}/g,
];

export function redactSecrets(text: string, env: Record<string, string | undefined> = process.env): string {
  let out = text;
  for (const name of SECRET_ENV_NAMES) {
    const value = env[name]?.trim();
    if (value && value.length >= 8) out = out.split(value).join("***");
  }
  for (const pattern of KEY_PATTERNS) out = out.replace(pattern, "***");
  return out;
}

export type ErrorDetails = {
  name: string;
  message: string;
  statusCode?: number;
  model?: string;
  url?: string;
  responseBody?: string;
};

const MAX_BODY = 600;

function modelFrom(requestBodyValues: unknown): string | undefined {
  if (requestBodyValues && typeof requestBodyValues === "object" && "model" in requestBodyValues) {
    const model = (requestBodyValues as { model?: unknown }).model;
    return typeof model === "string" ? model : undefined;
  }
  return undefined;
}

/** Hatayı (ve sarmalanmışsa içindeki API hatasını) güvenli bir özete çevirir. */
export function describeError(error: unknown, env: Record<string, string | undefined> = process.env): ErrorDetails {
  if (!(error instanceof Error)) return { name: "UnknownError", message: "bilinmeyen hata" };

  // AI SDK bazı hataları sarmalar (ör. RetryError -> lastError, NoObjectGeneratedError -> cause)
  const inner =
    (error as { lastError?: unknown }).lastError ?? (APICallError.isInstance(error) ? error : error.cause);
  const api = APICallError.isInstance(inner) ? inner : APICallError.isInstance(error) ? error : undefined;

  const details: ErrorDetails = {
    name: error.name,
    message: redactSecrets(error.message, env).slice(0, 300),
  };
  if (api) {
    details.statusCode = api.statusCode;
    details.model = modelFrom(api.requestBodyValues);
    // URL'de anahtar olabilir (bazı sağlayıcılar query string'de taşır): sadece yol
    try {
      const url = new URL(api.url);
      details.url = `${url.origin}${url.pathname}`;
    } catch {
      // geçersiz URL: yazma
    }
    if (api.responseBody) details.responseBody = redactSecrets(api.responseBody, env).slice(0, MAX_BODY);
  }
  return details;
}
