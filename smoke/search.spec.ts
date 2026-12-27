import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { creatorPath, gameweekPath, managerPath, matchPath, PATHS, playerPath, recapPath, SITE_OTHER_NAME, SITE_URL } from "../src/lib/site";
import { club, creatorId, gameweek, managerId, matchId, OUT, player, recap, season } from "./site";
import { expect, test } from "./test";

// What a search engine and a chat's link preview read: the built HTML as it
// is, with no JavaScript run. No browser is opened.

const FIXED = Object.values(PATHS);
const REPEATED = [
  playerPath(player),
  matchPath(season, matchId),
  gameweekPath(season, gameweek),
  club.path,
  recapPath(recap.season, recap.gameweek),
  managerPath(managerId),
  creatorPath(creatorId),
];

const read = (path: string) => readFileSync(join(OUT, path, "index.html"), "utf8");
const unescape = (text: string) => text.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const meta = (html: string, name: string) => {
  const found = new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`).exec(html);
  return found && unescape(found[1]);
};
const mainText = (html: string) =>
  html
    .slice(html.indexOf("<main"), html.indexOf("</main>"))
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

test("every page says what it is in its head", () => {
  const titles = new Map<string, string>();
  for (const path of [...FIXED, ...REPEATED]) {
    const html = read(path);
    const title = unescape(/<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "");
    const description = meta(html, "description") ?? "";
    expect.soft(titles.get(title), `${path}: "${title}" is another page's title too`).toBeUndefined();
    titles.set(title, path);
    expect.soft(html, `${path}: canonical`).toContain(`<link rel="canonical" href="${SITE_URL}${path}"/>`);
    expect.soft(description.length, `${path}: description`).toBeGreaterThan(70);

    // A search result shows about this much. Names and headlines can be longer; the fixed pages are ours to word.
    if (FIXED.includes(path as (typeof FIXED)[number])) {
      expect.soft(title.length, `${path}: "${title}"`).toBeLessThanOrEqual(70);
      expect.soft(description.length, `${path}: "${description}"`).toBeLessThanOrEqual(160);
    }

    const image = meta(html, "og:image") ?? "";
    expect.soft(image, `${path}: share picture`).toMatch(/^https:\/\/.+\.png$/);
    expect.soft(meta(html, "twitter:image"), `${path}: Twitter's picture`).toBe(image);
    const file = join(OUT, new URL(image).pathname);
    expect.soft(existsSync(file), `${path}: ${image} was built`).toBe(true);
    // A PNG's width and height are at bytes 16 and 20.
    const png = readFileSync(file);
    expect.soft([png.readUInt32BE(16), png.readUInt32BE(20)], `${path}: ${image}`).toEqual([1200, 630]);
    expect.soft(png.length, `${path}: ${image} is light enough for a chat`).toBeLessThan(300_000);
  }
});

test("each tool explains itself without JavaScript and leads on to another", () => {
  for (const path of [PATHS.planner, PATHS.compare, PATHS.captain, PATHS.chips, PATHS.rivals, PATHS.season]) {
    const html = read(path);
    const text = mainText(html);
    expect.soft(text.split(" ").length, `${path}: words`).toBeGreaterThan(150);
    expect.soft(text, path).toContain("Where next");
    expect.soft(html, `${path}: breadcrumb`).toContain('"@type":"BreadcrumbList"');
  }
});

test("every player's page can be reached by links from the club pages", () => {
  const sitemap = readFileSync(join(OUT, "sitemap.xml"), "utf8");
  const paths = (pattern: RegExp) => [...sitemap.matchAll(pattern)].map((m) => m[1]);
  const linked = new Set(paths(/<loc>https:\/\/[^/]+(\/teams\/[^/<]+\/)<\/loc>/g).flatMap((c) => [...read(c).matchAll(/href="(\/players\/\d+\/)"/g)].map((m) => m[1])));
  const players = paths(/<loc>https:\/\/[^/]+(\/players\/\d+\/)<\/loc>/g);
  expect(players.length).toBeGreaterThan(20);
  expect(players.filter((p) => !linked.has(p))).toEqual([]);
});

test("the home page says the site's name and address in words", () => {
  const html = read(PATHS.home);
  const host = new URL(SITE_URL).host;
  expect(mainText(html)).toContain(`${SITE_OTHER_NAME}, at ${host},`);
  expect(/<title>([^<]*)/.exec(html)?.[1]).toContain(host);
});

test("the pages people look up before a deadline answer in a sentence near the top", () => {
  for (const [path, answer] of [
    [PATHS.fixtures, /have the easiest fixtures on average, and .+ the hardest\./],
    [PATHS.schedule, /(The next double gameweek is Gameweek \d+|FPL has no double or blank gameweek|There is no double gameweek)/],
    [PATHS.suspensions, /(Suspended now: \S|FPL lists nobody as suspended)/],
    [PATHS.availability, /The (most-owned|only) (injured|doubt|suspended)/],
  ] as const) {
    expect.soft(unescape(mainText(read(path))).slice(0, 900), path).toMatch(answer);
  }
});

test("every page the sitemap lists asks to be found, and the player pages it leaves out don't", () => {
  const sitemap = readFileSync(join(OUT, "sitemap.xml"), "utf8");
  const listed = new Set([...sitemap.matchAll(/<loc>https:\/\/[^/]+(\/[^<]*)<\/loc>/g)].map((m) => m[1]));
  const hidden = (html: string) => /<meta name="robots" content="[^"]*noindex/.test(html);
  expect([...listed].filter((path) => hidden(read(path)))).toEqual([]);
  const players = readdirSync(join(OUT, "players")).filter((d) => /^\d+$/.test(d)).map((d) => `/players/${d}/`);
  const own = players.filter((path) => !read(path).includes("data-old-address"));
  expect(own.filter((path) => listed.has(path) === hidden(read(path)))).toEqual([]);
});
