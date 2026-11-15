import { describeError } from "@sra/agents";

// Tek satırlık loglar: zaman, mesaj, alanlar. Hatalar describeError ile
// özetlenir: HTTP kodu, model, kısaltılmış yanıt; anahtar ve istek gövdesi yok.
// Kullanıcının fikir metni loglanmaz, sadece iş id'si.

type Fields = Record<string, unknown>;

function write(level: "log" | "warn" | "error", message: string, fields?: Fields) {
  const parts = Object.entries(fields ?? {})
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`);
  console[level](`${new Date().toISOString()} ${message}${parts.length ? ` ${parts.join(" ")}` : ""}`);
}

export const log = {
  info: (message: string, fields?: Fields) => write("log", message, fields),
  warn: (message: string, fields?: Fields) => write("warn", message, fields),
  error: (message: string, error: unknown, fields?: Fields) =>
    write("error", message, { ...fields, error: describeError(error) }),
};

export type Logger = typeof log;
