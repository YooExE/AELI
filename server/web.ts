/**
 * Keyless web lookup: DuckDuckGo HTML results, with Wikipedia as a fallback.
 * No account, no API key. If a search engine blocks the request, say so.
 */

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
}

export interface SearchOutcome {
  ok: boolean;
  summary: string;
  data?: { results: SearchHit[]; engine: string };
}

function textOf(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function decodeEntities(value: string): string {
  return textOf(value);
}

function unwrapDuckLink(href: string): string {
  try {
    const url = new URL(href, "https://duckduckgo.com");
    const target = url.searchParams.get("uddg");
    return target ? decodeURIComponent(target) : url.toString();
  } catch {
    return href;
  }
}

async function duckSearch(query: string): Promise<SearchHit[]> {
  const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
    headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Search returned ${res.status}.`);
  const html = await res.text();
  if (/anomaly|captcha/i.test(html) && !/result__a/.test(html)) throw new Error("Search engine asked for a check.");

  const hits: SearchHit[] = [];
  const blockRe = /<a[^>]+class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)(?=<a[^>]+class="[^"]*result__a|<\/div>\s*<\/div>\s*<\/div>|$)/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(html)) && hits.length < 8) {
    const url = unwrapDuckLink(m[1]);
    if (!/^https?:/i.test(url)) continue;
    const snippetMatch = /class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/i.exec(m[3]);
    hits.push({
      title: decodeEntities(m[2]).slice(0, 160),
      url,
      snippet: snippetMatch ? decodeEntities(snippetMatch[1]).slice(0, 320) : "",
    });
  }
  return hits;
}

async function wikiSearch(query: string): Promise<SearchHit[]> {
  const res = await fetch(
    `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=5`,
    { headers: { "User-Agent": "AELI/1.0" }, signal: AbortSignal.timeout(8000) },
  );
  if (!res.ok) return [];
  const data = (await res.json()) as any;
  const rows = data?.query?.search ?? [];
  return rows.map((row: any) => ({
    title: String(row.title),
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(row.title).replace(/\s+/g, "_"))}`,
    snippet: textOf(String(row.snippet ?? "")).slice(0, 320),
  }));
}

export async function webSearch(query: unknown, limit: unknown): Promise<SearchOutcome> {
  const q = String(query ?? "").trim();
  const max = Math.max(1, Math.min(8, Number(limit) || 5));
  if (q.length < 2) return { ok: false, summary: "The search text is too short." };

  let engine = "DuckDuckGo";
  let hits: SearchHit[] = [];
  try {
    hits = await duckSearch(q);
  } catch {
    hits = [];
  }
  if (hits.length === 0) {
    engine = "Wikipedia";
    try {
      hits = await wikiSearch(q);
    } catch {
      hits = [];
    }
  }
  hits = hits.slice(0, max);
  if (hits.length === 0) {
    return { ok: false, summary: `The web search for "${q}" returned nothing. The search engines may be blocking requests right now.` };
  }
  return {
    ok: true,
    summary: `Found ${hits.length} web results for "${q}".`,
    data: { results: hits, engine },
  };
}

function blockedHost(host: string): boolean {
  return (
    host === "localhost" ||
    host.endsWith(".local") ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^169\.254\./.test(host) ||
    host === "0.0.0.0" ||
    host === "[::1]"
  );
}

/** Fetch one page and return its readable text. */
export async function readPage(url: unknown): Promise<{ ok: boolean; summary: string; data?: unknown }> {
  const raw = String(url ?? "").trim();
  if (!/^https?:\/\//i.test(raw)) return { ok: false, summary: "Only complete http or https links can be read." };
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, summary: "That link is not valid." };
  }
  if (blockedHost(parsed.hostname)) return { ok: false, summary: "I cannot read local or private network addresses." };

  try {
    const res = await fetch(parsed.toString(), {
      headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
      signal: AbortSignal.timeout(12_000),
      redirect: "follow",
    });
    if (!res.ok) return { ok: false, summary: `The page returned ${res.status}.` };
    const type = res.headers.get("content-type") ?? "";
    if (!/text\/html|text\/plain|application\/json/i.test(type)) {
      return { ok: false, summary: `That link is ${type || "an unknown file"}, not a readable page.` };
    }
    const html = await res.text();
    const text = textOf(html).slice(0, 6000);
    const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim() ?? "";
    if (!text) return { ok: false, summary: "The page had no readable text." };
    return {
      ok: true,
      summary: text.slice(0, 500),
      data: { url: parsed.toString(), title: textOf(title), text },
    };
  } catch (err) {
    return { ok: false, summary: `I could not read that page. ${(err as Error).message}` };
  }
}
