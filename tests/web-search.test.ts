import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchLiveWebSources,
  parseGoogleNewsRss,
  simplifySearchQuery,
} from "@/lib/web-search";

const ORIGINAL_FETCH = globalThis.fetch;
const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH;
  process.env = { ...ORIGINAL_ENV };
  vi.restoreAllMocks();
});

const SAMPLE_RSS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <item>
      <title><![CDATA[7 Bank yang Menyediakan Produk KPR Refinancing &amp; Takeover - 99.co]]></title>
      <link>https://news.google.com/rss/articles/abc123</link>
      <pubDate>Sat, 03 May 2025 07:00:00 GMT</pubDate>
      <source url="https://www.99.co">99.co</source>
    </item>
    <item>
      <title>Aturan LTV &amp; KPR Bank Indonesia Terbaru - Rumah123</title>
      <link>https://news.google.com/rss/articles/def456</link>
      <pubDate>Wed, 27 Aug 2025 07:00:00 GMT</pubDate>
      <source url="https://www.rumah123.com">Rumah123</source>
    </item>
  </channel>
</rss>`;

describe("Live Web Search (Tavily + Zero-Key Google News RSS)", () => {
  it("parses Google News RSS XML entities and extracts real publisher domains", () => {
    const items = parseGoogleNewsRss(SAMPLE_RSS_XML, 5);
    expect(items).toHaveLength(2);
    expect(items[0].title).toBe(
      "7 Bank yang Menyediakan Produk KPR Refinancing & Takeover - 99.co"
    );
    expect(items[0].domain).toBe("99.co");
    expect(items[0].url).toBe("https://news.google.com/rss/articles/abc123");
    expect(items[1].domain).toBe("rumah123.com");
  });

  it("uses zero-key Google News RSS automatically when TAVILY_API_KEY is unset", async () => {
    delete process.env.TAVILY_API_KEY;
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(SAMPLE_RSS_XML, { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await fetchLiveWebSources(["KPR takeover Indonesia"], "ID");
    expect(res.provider).toBe("google_news_rss");
    expect(res.sources).toHaveLength(2);
    expect(res.sources[0].id).toBe("S1");
    expect(res.sources[0].domain).toBe("99.co");
    expect(res.contextText).toContain("[S1]");
  });

  it("prefers Tavily when TAVILY_API_KEY is configured and formats snippets", async () => {
    process.env.TAVILY_API_KEY = "tvly-test-key";
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          results: [
            {
              title: "Panduan KPR Takeover Indonesia",
              url: "https://www.rumah123.com/panduan-properti/kpr/",
              content: "Takeover KPR membutuhkan biaya penalti dan notaris.",
            },
          ],
        }),
        { status: 200 }
      )
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await fetchLiveWebSources(["KPR takeover Indonesia"], "ID");
    expect(res.provider).toBe("tavily");
    expect(res.sources).toHaveLength(1);
    expect(res.sources[0].domain).toBe("rumah123.com");
    expect(res.contextText).toContain("biaya penalti");
  });

  it("simplifies quoted/verbose queries and broadens automatically when Pass 1 returns 0 items", async () => {
    expect(
      simplifySearchQuery('"top skills" property agent 2025 2026 Rumah123 CEA', 4)
    ).toBe("top skills property agent");

    delete process.env.TAVILY_API_KEY;
    const EMPTY_RSS = `<rss version="2.0"><channel></channel></rss>`;
    const fetchMock = vi
      .fn()
      // Pass 1 strict queries return empty
      .mockResolvedValueOnce(new Response(EMPTY_RSS, { status: 200 }))
      .mockResolvedValueOnce(new Response(EMPTY_RSS, { status: 200 }))
      // Pass 2 broadened query returns 2 real articles
      .mockResolvedValue(new Response(SAMPLE_RSS_XML, { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await fetchLiveWebSources(
      ['"top skills" property agent 2025 2026 Rumah123 CEA'],
      "ID_SG",
      "Top skills of a property agent in 2025"
    );

    expect(res.provider).toBe("google_news_rss");
    expect(res.sources.length).toBeGreaterThanOrEqual(2);
    expect(fetchMock.mock.calls.length).toBeGreaterThan(2);
  });

  it("drops clearly off-topic RSS headlines before assigning [S1..Sn] citations", async () => {
    delete process.env.TAVILY_API_KEY;
    const MIXED_RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <item>
    <title>Gaining success while losing God's delight - Sermon Weekly</title>
    <link>https://news.google.com/rss/articles/irrelevant1</link>
    <source url="https://example.org">example.org</source>
  </item>
  <item>
    <title>Top property agent skills in Singapore &amp; Rumah123 digital leads</title>
    <link>https://news.google.com/rss/articles/relevant1</link>
    <source url="https://www.edgeprop.sg">edgeprop.sg</source>
  </item>
</channel></rss>`;

    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(MIXED_RSS, { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await fetchLiveWebSources(
      ["top skills property agent 2025"],
      "ID_SG",
      "Top skills of a property agent in 2025"
    );

    expect(res.sources).toHaveLength(1);
    expect(res.sources[0].domain).toBe("edgeprop.sg");
    expect(res.contextText).not.toContain("Sermon Weekly");
  });
});
