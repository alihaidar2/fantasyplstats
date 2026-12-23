import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadCreatorCalls } from "../src/lib/creator-calls";
import { buildFeed, escapeXml, feedItems } from "../src/lib/feed";
import { fixturesMetadata, rootMetadata } from "../src/lib/metadata";
import { loadRecaps } from "../src/lib/recaps";

const calls = loadCreatorCalls(path.join(__dirname, "fixtures", "creator-calls"));
const recaps = loadRecaps(path.join(__dirname, "fixtures", "recaps"));
const BUILT = "2026-09-20T12:00:00Z";

const recap = (gameweek: number, generatedAt: string, headline = `Headline ${gameweek}`) => ({
  headline,
  summary: `Summary ${gameweek}`,
  path: `/recap/2026-27/gw${gameweek}/`,
  generatedAt,
});
const all = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, "g"))].map((m) => m[1]);

describe("escapeXml", () => {
  it("escapes the five special characters and keeps accents and emoji", () => {
    expect(escapeXml(`O'Reilly & "João" <b> 🔥`)).toBe("O&apos;Reilly &amp; &quot;João&quot; &lt;b&gt; 🔥");
  });
  it("drops characters XML can't hold at all", () => {
    expect(escapeXml("a\u0000b\u000bc\ufffed\ud800e\tf\ng")).toBe("abcde\tf\ng");
  });
});

describe("the RSS feed", () => {
  it("lists recaps and creator calls together, newest first", () => {
    const items = feedItems([recap(3, "2026-09-08T10:00:00Z"), recap(2, "2026-09-02T10:00:00Z")], calls);
    expect(items.map((i) => i.title)).toEqual([
      "Creator calls: Gameweek 4", // 11 Sep
      "Headline 3", // 8 Sep
      "Creator calls: Gameweek 3", // 4 Sep
      "Headline 2", // 2 Sep
      "Creator calls: Gameweek 2", // 28 Aug
    ]);
  });

  it("describes a recap by its headline, summary, page and time", () => {
    const [item] = feedItems(recaps, []);
    expect(item).toMatchObject({
      title: recaps[0].headline,
      description: recaps[0].summary,
      link: "https://fantasyplstats.com/recap/2026-27/gw4/",
      guid: "https://fantasyplstats.com/recap/2026-27/gw4/",
      date: recaps[0].generatedAt,
    });
  });

  it("sums up the calls without their transcript quotes", () => {
    const xml = buildFeed([], calls, BUILT);
    expect(feedItems([], calls)[0].description).toMatch(/^4 FPL creators' plans for Gameweek 4: 3 final, 1 early\. Top captain: .+ \(\d of \d\)\./);
    expect(xml).not.toContain("never shown on the site");
  });

  it("uses absolute links throughout", () => {
    const xml = buildFeed(recaps, calls, BUILT);
    const links = all(xml, "link");
    expect(links).toHaveLength(1 + recaps.length + calls.length);
    for (const link of links) expect(link).toMatch(/^https:\/\/fantasyplstats\.com\//);
    expect(xml).toContain('<atom:link href="https://fantasyplstats.com/feed.xml" rel="self" type="application/rss+xml"/>');
  });

  it("escapes names in titles and summaries", () => {
    const xml = buildFeed([{ ...recap(3, BUILT, "O'Shea & Co <3"), summary: 'A "B" & C' }], [], BUILT);
    expect(xml).toContain("<title>O&apos;Shea &amp; Co &lt;3</title>");
    expect(xml).toContain("<description>A &quot;B&quot; &amp; C</description>");
  });

  it("keeps each guid when the text and date change, and never repeats one", () => {
    const guids = feedItems(recaps, calls).map((i) => i.guid);
    const edited = feedItems(
      recaps.map((r) => ({ ...r, headline: "New", summary: "New", generatedAt: "2026-12-01T00:00:00Z" })),
      calls.map((f) => ({ ...f, updatedAt: "2026-08-01T00:00:00Z", calls: f.calls.slice(0, 1) })),
    ).map((i) => i.guid);
    expect([...edited].sort()).toEqual([...guids].sort());
    expect(new Set(guids).size).toBe(guids.length);
    expect(guids).toContain("tag:fantasyplstats.com,2026:creator-calls/2026-27/gw4");
  });

  it("dates calls no later than their deadline, so re-reading old ones doesn't bump them", () => {
    const [gw4, gw3] = calls;
    const items = feedItems([], [gw4, { ...gw3, updatedAt: "2026-12-01T00:00:00Z" }]);
    expect(items.map((i) => i.title)).toEqual(["Creator calls: Gameweek 4", "Creator calls: Gameweek 3"]);
    expect(items[1].date).toBe(gw3.deadline);
  });

  it("changes only when its content does", () => {
    expect(buildFeed(recaps, calls, BUILT)).toBe(buildFeed(recaps, calls, "2027-01-01T00:00:00Z"));
    expect(all(buildFeed([recap(3, "2026-09-08T10:00:00Z")], [], BUILT), "lastBuildDate")).toEqual(["Tue, 08 Sep 2026 10:00:00 GMT"]);
  });

  it("is a complete channel with nothing published", () => {
    const xml = buildFeed([], [{ ...calls[0], calls: [] }], BUILT);
    expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<rss version="2.0"/);
    for (const tag of ["title", "link", "description", "language", "lastBuildDate"]) expect(all(xml, tag), tag).toHaveLength(1);
    expect(all(xml, "lastBuildDate")).toEqual(["Sun, 20 Sep 2026 12:00:00 GMT"]);
    expect(xml).not.toContain("<item>");
    expect(xml.trimEnd().endsWith("</channel>\n</rss>")).toBe(true);
  });

  it("is announced in every page's head", () => {
    for (const metadata of [rootMetadata, fixturesMetadata]) {
      expect(metadata.alternates?.types).toEqual({
        "application/rss+xml": [{ url: "https://fantasyplstats.com/feed.xml", title: "FPL Stats: recaps and creator calls" }],
      });
    }
  });
});
