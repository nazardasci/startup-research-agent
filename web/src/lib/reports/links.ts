// Kurum linkleri: ajan bazen kurumun sitesi yerine arama servisinin adresini
// seçebiliyor. Böyle bir link "resmi site" gibi gösterilmez (kök neden:
// docs/notes-for-eda.md).

const SEARCH_HOSTS = ["tavily.com", "serpapi.com", "serper.dev", "exa.ai", "duckduckgo.com", "bing.com", "search.brave.com"];

export function isSearchServiceUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  if (SEARCH_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return true;
  return /^google\.[a-z.]+$/.test(host) && parsed.pathname.startsWith("/search");
}

/** Kurumun gösterilebilir adresi; arama servisi adresiyse null */
export function officialUrl(url: string): string | null {
  return isSearchServiceUrl(url) ? null : url;
}
