import { XMLParser } from "fast-xml-parser";

export interface NewsItem {
  title: string;
  url: string;
  source: string | null;
  snippet: string | null;
  publishedAt: string | null;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
});

function stripHtml(s: string): string {
  return s
    .replace(/<[^>]*>/g, " ")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Fetch recent news for a national team from Google News RSS.
 * No API key required.
 */
export async function fetchTeamNews(teamName: string): Promise<NewsItem[]> {
  const q = encodeURIComponent(`${teamName} national football team World Cup`);
  const url = `https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`;
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (prometheus-worldcup)" },
    cache: "no-store",
  });
  if (!res.ok) return [];
  const xml = await res.text();
  const doc = parser.parse(xml);
  const items = doc?.rss?.channel?.item;
  if (!items) return [];
  const arr = Array.isArray(items) ? items : [items];
  return arr.slice(0, 12).map((it: Record<string, unknown>): NewsItem => {
    const source = it.source as { "#text"?: string } | undefined;
    return {
      title: stripHtml(String(it.title ?? "")),
      url: String(it.link ?? ""),
      source: source?.["#text"] ?? null,
      snippet: it.description ? stripHtml(String(it.description)).slice(0, 400) : null,
      publishedAt: it.pubDate ? new Date(String(it.pubDate)).toISOString() : null,
    };
  });
}
