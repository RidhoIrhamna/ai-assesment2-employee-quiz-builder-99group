import type { TargetRegion } from "@/lib/domain";
import type { GroundedSource } from "@/schemas/quiz";

export interface ParsedRssItem {
  title: string;
  url: string;
  domain: string;
  publishedAt: string;
}

export interface LiveWebSearchResult {
  provider: "tavily" | "google_news_rss" | "none";
  sources: GroundedSource[];
  contextText: string;
}

const STOP_WORDS = new Set([
  "of",
  "the",
  "in",
  "on",
  "for",
  "and",
  "or",
  "to",
  "a",
  "an",
  "with",
  "by",
  "dan",
  "di",
  "yang",
  "untuk",
]);

function decodeXmlEntities(raw: string): string {
  const withoutCdata = raw
    .replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i, "$1")
    .trim();

  return withoutCdata
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/<[^>]+>/g, "")
    .trim();
}

function isValidHttpUrl(candidate: string): URL | null {
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed;
    }
  } catch {
    // Ignore malformed URLs
  }
  return null;
}

const PROPERTY_DOMAIN_KEYWORDS = [
  "property",
  "properti",
  "real estate",
  "realestate",
  "proptech",
  "rumah",
  "rumah123",
  "99.co",
  "srx",
  "kpr",
  "mortgage",
  "refinancing",
  "takeover",
  "hdb",
  "ura",
  "cea",
  "absd",
  "bsd",
  "tdsr",
  "msr",
  "sora",
  "ltv",
  "ftv",
  "ojk",
  "ppn dtp",
  "bphtb",
  "developer",
  "housing",
  "perumahan",
  "apartemen",
  "apartment",
  "condo",
  "broker",
  "agent",
  "agen",
  "realtor",
  "land",
  "tanah",
  "shm",
  "shgb",
  "bi rate",
  "bank indonesia",
  "jabodetabek",
  "jakarta",
  "singapore",
  "bto",
  "resale",
  "valuation",
  "rent",
  "sewa",
  "lease",
];

/**
 * Filters out clearly off-topic RSS hits (e.g. generic sermons, celebrity gossip)
 * before assigning [S1..Sn] citations.
 */
export function isRelevantPropertyArticle(
  title: string,
  queryContext: string
): boolean {
  const lowerTitle = title.toLowerCase();
  if (PROPERTY_DOMAIN_KEYWORDS.some((kw) => lowerTitle.includes(kw))) {
    return true;
  }

  const queryTokens = simplifySearchQuery(queryContext, 8)
    .toLowerCase()
    .split(" ")
    .filter((tok) => tok.length >= 4);

  let overlap = 0;
  for (const token of queryTokens) {
    if (lowerTitle.includes(token)) {
      overlap += 1;
      if (overlap >= 2) return true;
    }
  }
  return false;
}

/**
 * Cleans LLM-generated queries (quotes, parentheticals, multiple years) so
 * strict-AND search engines like Google News RSS return rich matches.
 */
export function simplifySearchQuery(query: string, maxWords = 5): string {
  const cleaned = query
    .replace(/["'()[\]]/g, " ")
    .replace(/\b(AND|OR|NOT)\b/g, " ")
    .replace(/\b20\d{2}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const words = cleaned
    .split(" ")
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w.toLowerCase()));

  return words.slice(0, maxWords).join(" ");
}

export function parseGoogleNewsRss(
  xml: string,
  maxItems = 6
): ParsedRssItem[] {
  const items: ParsedRssItem[] = [];
  const itemMatches = xml.matchAll(/<item>([\s\S]*?)<\/item>/gi);

  for (const match of itemMatches) {
    const block = match[1] ?? "";
    const titleRaw = block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "";
    const linkRaw = block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] ?? "";
    const pubDateRaw = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] ?? "";
    const sourceUrlRaw =
      block.match(/<source[^>]*url=["']([^"']+)["'][^>]*>/i)?.[1] ?? "";

    const title = decodeXmlEntities(titleRaw);
    const link = decodeXmlEntities(linkRaw);
    const publishedAt = decodeXmlEntities(pubDateRaw);

    const parsedLink = isValidHttpUrl(link);
    if (!title || !parsedLink) continue;

    const parsedSourceUrl = isValidHttpUrl(decodeXmlEntities(sourceUrlRaw));
    const domain = (parsedSourceUrl ?? parsedLink).hostname.replace(
      /^www\./,
      ""
    );

    items.push({
      title,
      url: parsedLink.toString(),
      domain,
      publishedAt,
    });

    if (items.length >= maxItems) break;
  }

  return items;
}

async function searchWithTavily(
  queries: string[],
  apiKey: string
): Promise<LiveWebSearchResult | null> {
  const primaryQuery = queries.slice(0, 2).join(" | ").trim();
  if (!primaryQuery) return null;

  try {
    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify({
        api_key: apiKey,
        query: primaryQuery,
        search_depth: "basic",
        max_results: 5,
        include_answer: false,
      }),
    });

    if (!res.ok) return null;
    const data = (await res.json()) as {
      results?: Array<{
        title?: string;
        url?: string;
        content?: string;
      }>;
    };

    const seen = new Set<string>();
    const sources: GroundedSource[] = [];
    const snippetLines: string[] = [];

    for (const item of data.results ?? []) {
      const parsedUrl = isValidHttpUrl(item.url?.trim() || "");
      if (!parsedUrl) continue;
      const canonical = parsedUrl.toString();
      if (seen.has(canonical)) continue;
      seen.add(canonical);

      const id = `S${sources.length + 1}`;
      const domain = parsedUrl.hostname.replace(/^www\./, "");
      const title = item.title?.trim() || domain;
      sources.push({ id, title, url: canonical, domain });

      const excerpt = (item.content ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 260);
      snippetLines.push(
        `[${id}] ${title} (${domain}) -> ${excerpt || "Retrieved web source."}`
      );

      if (sources.length >= 6) break;
    }

    if (sources.length === 0) return null;

    return {
      provider: "tavily",
      sources,
      contextText: snippetLines.join("\n"),
    };
  } catch {
    return null;
  }
}

interface RssLocale {
  hl: string;
  gl: string;
  ceid: string;
}

function getLocaleParamsForRegion(region: TargetRegion): RssLocale[] {
  if (region === "SG") {
    return [{ hl: "en-SG", gl: "SG", ceid: "SG:en" }];
  }
  if (region === "ID_SG") {
    return [
      { hl: "id", gl: "ID", ceid: "ID:id" },
      { hl: "en-SG", gl: "SG", ceid: "SG:en" },
    ];
  }
  return [{ hl: "id", gl: "ID", ceid: "ID:id" }];
}

async function fetchRssItemsBatch(
  jobs: Array<{ query: string; locale: RssLocale }>
): Promise<ParsedRssItem[]> {
  const responses = await Promise.allSettled(
    jobs.map(async ({ query, locale }) => {
      const url = `https://news.google.com/rss/search?q=${encodeURIComponent(
        query
      )}&hl=${locale.hl}&gl=${locale.gl}&ceid=${encodeURIComponent(locale.ceid)}`;
      const res = await fetch(url, {
        signal: AbortSignal.timeout(6000),
        headers: {
          "User-Agent": "99Group-Quiz-Studio/1.0",
        },
      });
      if (!res.ok) return [];
      const xml = await res.text();
      return parseGoogleNewsRss(xml, 5);
    })
  );

  const items: ParsedRssItem[] = [];
  for (const settled of responses) {
    if (settled.status === "fulfilled") {
      items.push(...settled.value);
    }
  }
  return items;
}

async function searchWithGoogleNewsRss(
  queries: string[],
  region: TargetRegion,
  fallbackTopic?: string
): Promise<LiveWebSearchResult> {
  const cleanQueries = queries
    .map((q) => q.replace(/["']/g, "").trim())
    .filter(Boolean)
    .slice(0, 2);

  if (cleanQueries.length === 0 && fallbackTopic) {
    cleanQueries.push(simplifySearchQuery(fallbackTopic, 5));
  }

  if (cleanQueries.length === 0) {
    return { provider: "none", sources: [], contextText: "" };
  }

  const locales = getLocaleParamsForRegion(region);
  const pass1Jobs: Array<{ query: string; locale: RssLocale }> = [];

  if (locales.length === 2) {
    pass1Jobs.push({ query: cleanQueries[0], locale: locales[0] });
    pass1Jobs.push({
      query: cleanQueries[1] ?? cleanQueries[0],
      locale: locales[1],
    });
  } else {
    for (const q of cleanQueries) {
      pass1Jobs.push({ query: q, locale: locales[0] });
    }
  }

  const collectedItems = await fetchRssItemsBatch(pass1Jobs);

  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();
  const sources: GroundedSource[] = [];
  const contextLines: string[] = [];

  const relevanceSeed = [cleanQueries.join(" "), fallbackTopic ?? ""].join(" ");

  const appendItems = (items: ParsedRssItem[]) => {
    for (const item of items) {
      if (!isRelevantPropertyArticle(item.title, relevanceSeed)) continue;
      const titleKey = item.title.toLowerCase();
      if (seenUrls.has(item.url) || seenTitles.has(titleKey)) continue;
      seenUrls.add(item.url);
      seenTitles.add(titleKey);

      const id = `S${sources.length + 1}`;
      sources.push({
        id,
        title: item.title,
        url: item.url,
        domain: item.domain,
      });
      contextLines.push(
        `[${id}] ${item.title} (${item.domain}${item.publishedAt ? `, ${item.publishedAt}` : ""})`
      );

      if (sources.length >= 6) break;
    }
  };

  appendItems(collectedItems);

  // Pass 2: Automatic Broadening if strict queries returned < 3 sources
  if (sources.length < 3) {
    const broadSeeds = [
      simplifySearchQuery(cleanQueries[0] ?? "", 4),
      fallbackTopic ? simplifySearchQuery(fallbackTopic, 4) : "",
    ].filter(Boolean);

    const uniqueBroadSeeds = [...new Set(broadSeeds)];
    const pass2Jobs: Array<{ query: string; locale: RssLocale }> = [];

    for (const seed of uniqueBroadSeeds.slice(0, 2)) {
      pass2Jobs.push({ query: seed, locale: locales[0] });
      if (locales[1]) {
        pass2Jobs.push({ query: seed, locale: locales[1] });
      } else if (region === "ID") {
        // Also check global/SG English news if user entered an English topic under ID region
        pass2Jobs.push({
          query: seed,
          locale: { hl: "en-US", gl: "US", ceid: "US:en" },
        });
      }
    }

    if (pass2Jobs.length > 0) {
      const broadItems = await fetchRssItemsBatch(pass2Jobs);
      appendItems(broadItems);
    }
  }

  if (sources.length === 0) {
    return { provider: "none", sources: [], contextText: "" };
  }

  return {
    provider: "google_news_rss",
    sources,
    contextText: contextLines.join("\n"),
  };
}

export async function fetchLiveWebSources(
  queries: string[],
  region: TargetRegion,
  fallbackTopic?: string
): Promise<LiveWebSearchResult> {
  const tavilyKey = process.env.TAVILY_API_KEY?.trim();
  if (tavilyKey) {
    const tavilyRes = await searchWithTavily(queries, tavilyKey);
    if (tavilyRes && tavilyRes.sources.length > 0) {
      return tavilyRes;
    }
  }

  return searchWithGoogleNewsRss(queries, region, fallbackTopic);
}
