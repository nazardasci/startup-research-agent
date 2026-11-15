import { test } from "node:test";
import assert from "node:assert/strict";
import { APICallError } from "ai";
import { describeError, redactSecrets } from "./errors.ts";

// Sahte anahtarlar (ÖRNEK DEĞER, gerçek değil)
const env = { GROQ_API_KEY: "gsk_ornekAnahtar1234567890", GOOGLE_GENERATIVE_AI_API_KEY: "ornek-google-anahtari-123" };

test("anahtar değerleri ve anahtar biçimleri maskelenir", () => {
  const text = `key=${env.GROQ_API_KEY} other=${env.GOOGLE_GENERATIVE_AI_API_KEY} raw=AIzaSyOrnek1234567890 org=org_01ornekhesap1234`;
  const out = redactSecrets(text, env);
  assert.ok(!out.includes("org_01ornekhesap1234"));
  assert.ok(!out.includes(env.GROQ_API_KEY));
  assert.ok(!out.includes(env.GOOGLE_GENERATIVE_AI_API_KEY));
  assert.ok(!out.includes("AIzaSyOrnek1234567890"));
});

test("API hatasından kod, model ve gövde alınır; istek gövdesi ve anahtar yazılmaz", () => {
  const error = new APICallError({
    message: "Generated JSON does not match the expected schema",
    url: `https://api.groq.com/openai/v1/chat/completions?key=${env.GROQ_API_KEY}`,
    requestBodyValues: { model: "openai/gpt-oss-120b", messages: [{ role: "user", content: "gizli kullanıcı metni" }] },
    statusCode: 400,
    responseBody: `{"error":{"code":"json_validate_failed","echo":"${env.GROQ_API_KEY}"}}`,
  });

  const details = describeError(error, env);
  const serialized = JSON.stringify(details);

  assert.equal(details.statusCode, 400);
  assert.equal(details.model, "openai/gpt-oss-120b");
  assert.equal(details.url, "https://api.groq.com/openai/v1/chat/completions");
  assert.match(details.responseBody ?? "", /json_validate_failed/);
  assert.ok(!serialized.includes(env.GROQ_API_KEY), "anahtar yazılmamalı");
  assert.ok(!serialized.includes("gizli kullanıcı metni"), "istek gövdesi yazılmamalı");
});

test("sarmalanmış hata (cause) içindeki API hatası bulunur", () => {
  const api = new APICallError({ message: "x", url: "https://example.test/v1", requestBodyValues: {}, statusCode: 503 });
  const wrapped = new Error("dış hata", { cause: api });
  assert.equal(describeError(wrapped, env).statusCode, 503);
});
