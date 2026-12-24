import { test } from "node:test";
import assert from "node:assert/strict";
import type { TavilySearchOptions, TavilySearchResponse } from "@tavily/core";
import { searchWeb } from "./search.ts";

// Sahte Tavily yanıtı (ÖRNEK VERİ, gerçek arama sonucu değildir)
function fakeResponse(results: Partial<TavilySearchResponse["results"][number]>[]): TavilySearchResponse {
  return {
    query: "örnek",
    responseTime: 0.1,
    requestId: "örnek-istek",
    images: [],
    results: results.map((r, i) => ({
      id: String(i),
      title: "Örnek başlık",
      url: `https://example.org/${i}`,
      content: "Örnek özet",
      score: 0.9,
      publishedDate: "",
      ...r,
    })),
  };
}

const now = () => new Date("2026-11-15T10:00:00Z");

test("Tavily sonuçlarını Source şemasına çevirir", async () => {
  const calls: TavilySearchOptions[] = [];
  const sources = await searchWeb(
    "akıllı sulama pazarı",
    { maxResults: 2, includeDomains: ["example.org"] },
    {
      now,
      search: async (_q, options) => {
        calls.push(options);
        return fakeResponse([{}, { title: "İkinci" }]);
      },
    },
  );

  assert.deepEqual(calls[0], { maxResults: 2, includeDomains: ["example.org"] });
  assert.deepEqual(sources, [
    {
      id: "s1",
      url: "https://example.org/0",
      title: "Örnek başlık",
      accessed_at: "2026-11-15T10:00:00.000Z",
      snippet: "Örnek özet",
    },
    {
      id: "s2",
      url: "https://example.org/1",
      title: "İkinci",
      accessed_at: "2026-11-15T10:00:00.000Z",
      snippet: "Örnek özet",
    },
  ]);
});

test("id öneki ve başlangıç numarası verilebilir", async () => {
  const sources = await searchWeb(
    "x",
    { maxResults: 1, idPrefix: "market:s", startIndex: 4 },
    { now, search: async () => fakeResponse([{}]) },
  );
  assert.equal(sources[0].id, "market:s4");
});

test("geçersiz adresler atlanır, tekrar eden adresler tek kaynak olur, boş başlık yerine adres", async () => {
  const sources = await searchWeb(
    "x",
    { maxResults: 5 },
    {
      now,
      search: async () =>
        fakeResponse([
          { url: "ftp://example.org/dosya" },
          { url: "https://example.org/a", title: "" },
          { url: "https://example.org/a" },
        ]),
    },
  );
  assert.equal(sources.length, 1);
  assert.equal(sources[0].id, "s1");
  assert.equal(sources[0].title, "https://example.org/a");
});

test("includeDomains boşsa Tavily'ye gönderilmez", async () => {
  let sent: TavilySearchOptions | undefined;
  await searchWeb("x", { maxResults: 3, includeDomains: [] }, {
    now,
    search: async (_q, options) => {
      sent = options;
      return fakeResponse([]);
    },
  });
  assert.deepEqual(sent, { maxResults: 3 });
});

test("hatalı girdiler reddedilir", async () => {
  const search = async () => fakeResponse([]);
  await assert.rejects(searchWeb(" ", { maxResults: 3 }, { search }));
  await assert.rejects(searchWeb("x", { maxResults: 0 }, { search }));
  await assert.rejects(searchWeb("x", { maxResults: 21 }, { search }));
});

test("TAVILY_API_KEY yoksa anahtarsız moda düşmez, hata verir", async () => {
  await assert.rejects(searchWeb("x", { maxResults: 1 }, { env: {} }), /TAVILY_API_KEY/);
});

test("kullanıcı adı/parola içeren adresler kaynak olmaz (ÖRNEK)", async () => {
  const sources = await searchWeb(
    "hibe",
    { maxResults: 5 },
    {
      now,
      search: async () =>
        fakeResponse([
          { url: "https://ukg@tubitak.gov.tr/destek" },
          { url: "https://kosgeb.gov.tr@evil.com/hibe" },
          { url: "https://www.kosgeb.gov.tr/destek" },
        ]),
    },
  );
  assert.deepEqual(sources.map((s) => [s.id, s.url]), [["s1", "https://www.kosgeb.gov.tr/destek"]]);
});
