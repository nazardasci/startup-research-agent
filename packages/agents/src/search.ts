import { tavily, type TavilySearchOptions, type TavilySearchResponse } from "@tavily/core";
import { SourceSchema, type Source } from "@sra/shared";

// Web araması: Tavily'yi çağırır, sonuçları bizim Source şemamıza çevirir.
// CLAUDE.md kural 1 ve 5: her bulgu bir kaynağa bağlanır; şemaya uymayan
// (ör. http(s) olmayan, kullanıcı adı/parola içeren ya da hostname'i boş
// adresli; bkz. isSafeSourceUrl) sonuçlar uydurularak düzeltilmez, atlanır.
// Alan adı kısıtı (includeDomains) ayrıca tarama ajanında kodla kontrol edilir.

export type SearchWebOptions = {
  /** Sadece bu alan adlarında ara (ör. ["tuik.gov.tr"]). */
  includeDomains?: string[];
  /** Kaç sonuç dönsün (Tavily sınırı: 1-20). */
  maxResults: number;
  /** Kaynak id'lerinin öneki ve ilk numarası: "s1", "s2"... (varsayılan "s", 1). */
  idPrefix?: string;
  startIndex?: number;
};

/** Testte gerçek istemci yerine sahte istemci ve sabit zaman verilebilir. */
export type SearchWebDeps = {
  search?: (query: string, options: TavilySearchOptions) => Promise<TavilySearchResponse>;
  now?: () => Date;
  env?: Record<string, string | undefined>;
};

export const MAX_RESULTS_LIMIT = 20;

function defaultSearch(env: Record<string, string | undefined>) {
  const apiKey = env.TAVILY_API_KEY?.trim();
  // Anahtar yoksa Tavily sessizce anahtarsız (paylaşımlı, sınırlı) moda geçer;
  // bunu istemiyoruz, açıkça hata veriyoruz.
  if (!apiKey) throw new Error("TAVILY_API_KEY tanımlı değil");
  const client = tavily({ apiKey });
  return (query: string, options: TavilySearchOptions) => client.search(query, options);
}

export async function searchWeb(
  query: string,
  options: SearchWebOptions,
  deps: SearchWebDeps = {},
): Promise<Source[]> {
  const { includeDomains, maxResults, idPrefix = "s", startIndex = 1 } = options;
  if (!query.trim()) throw new Error("Arama sorgusu boş olamaz");
  if (!Number.isInteger(maxResults) || maxResults < 1 || maxResults > MAX_RESULTS_LIMIT) {
    throw new Error(`maxResults 1 ile ${MAX_RESULTS_LIMIT} arasında bir tam sayı olmalı`);
  }

  const search = deps.search ?? defaultSearch(deps.env ?? process.env);
  const response = await search(query, {
    maxResults,
    ...(includeDomains?.length ? { includeDomains } : {}),
  });

  const accessedAt = (deps.now?.() ?? new Date()).toISOString();
  const sources: Source[] = [];
  const seenUrls = new Set<string>();

  for (const result of response.results) {
    if (seenUrls.has(result.url)) continue;
    const parsed = SourceSchema.safeParse({
      id: `${idPrefix}${startIndex + sources.length}`,
      url: result.url,
      // Başlık boşsa adresi başlık olarak kullan (şema boş başlığa izin vermiyor)
      title: result.title?.trim() || result.url,
      accessed_at: accessedAt,
      snippet: result.content ?? "",
    });
    if (!parsed.success) continue;
    seenUrls.add(result.url);
    sources.push(parsed.data);
  }

  return sources;
}
