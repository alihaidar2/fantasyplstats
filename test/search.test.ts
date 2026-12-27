import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { buildNav, FOOTER_LINKS, TOP_LINKS } from "../src/lib/nav";
import {
  addRecent,
  decodeRecent,
  detailFor,
  encodeRecent,
  indexEntries,
  matchScore,
  MAX_RECENT,
  mostOwned,
  packSearchIndex,
  pageEntries,
  search,
  searchForm,
  suggestedPages,
  typosToStart,
  type IndexPlayer,
} from "../src/lib/search";
import { buildSearchIndex } from "../src/lib/search-index";
import { creatorPath, managerPath, PATHS, playerPath, teamPath } from "../src/lib/site";
import { buildClubs } from "../src/lib/stats/teams";
import { buildFixtureSnapshot } from "./fixture-client";

/** Real names, made-up figures: [name, full name, club, position, owned]. */
const PLAYERS: [string, string, string, number, number][] = [
  ["Haaland", "Erling Haaland", "MCI", 4, 70],
  ["B.Fernandes", "Bruno Borges Fernandes", "MUN", 3, 40],
  ["Saka", "Bukayo Saka", "ARS", 3, 35],
  ["Gabriel", "Gabriel dos Santos Magalhães", "ARS", 2, 30],
  ["Groß", "Pascal Groß", "BHA", 3, 25],
  ["Ødegaard", "Martin Ødegaard", "ARS", 3, 20],
  ["M.Salah", "Mohamed Salah", "LIV", 3, 18],
  ["Virgil", "Virgil van Dijk", "LIV", 2, 17],
  ["Bruno G.", "Bruno Guimarães Rodriguez Moura", "NEW", 3, 15],
  ["Saliba", "William Saliba", "ARS", 2, 14],
  ["Martinelli", "Gabriel Martinelli Silva", "ARS", 3, 5],
  ["J.Timber", "Jurriën Timber", "ARS", 2, 4],
  ["Aït-Nouri", "Rayan Aït-Nouri", "MCI", 2, 3],
  ["O'Reilly", "Nico O'Reilly", "MCI", 2, 2],
  ["Alexander-Arnold", "Trent Alexander-Arnold", "LIV", 2, 1],
];

const index = packSearchIndex({
  season: "2026-27",
  clubs: [
    ["ARS", "Arsenal", "arsenal"],
    ["BHA", "Brighton", "brighton-and-hove-albion"],
    ["LIV", "Liverpool", "liverpool"],
    ["MCI", "Man City", "manchester-city"],
    ["MUN", "Man Utd", "manchester-united"],
    ["NEW", "Newcastle", "newcastle-united"],
    ["NFO", "Nott'm Forest", "nottingham-forest"],
    ["TOT", "Spurs", "tottenham-hotspur"],
  ],
  // Not in order of ownership, which packing sorts by.
  players: PLAYERS.map(([name, fullName, club, pos, owned], i): IndexPlayer => ({ name, fullName, club, pos, owned, price: 50 + i, code: 1000 + i })).reverse(),
  managers: [["ben-crellin", "Ben Crellin"], ["fpl-harry", "FPL Harry"]],
  creators: [["fpl-harry", "FPL Harry"]],
});
const nav = buildNav({ season: "2026-27", latest: 16, teamOfTheWeek: 15, recaps: true, creators: true, teams: true, opinions: true, topManagers: true });
const entries = [...pageEntries(nav, [...TOP_LINKS, ...FOOTER_LINKS]), ...indexEntries(index)];

const found = (query: string) => search(entries, query).groups.flatMap((g) => g.entries.map((e) => e.label));
const best = (query: string) => found(query)[0];
const players = (query: string) => search(entries, query).groups.find((g) => g.group === "players")?.entries.map((e) => e.label) ?? [];

describe("what is typed", () => {
  it("is compared without case, accents or punctuation", () => {
    expect(searchForm("  Nott'm FOREST ")).toBe("nottm forest");
    expect(searchForm("B.Fernandes")).toBe("b fernandes");
    expect(searchForm("Aït-Nouri")).toBe("ait nouri");
    expect(searchForm("GW16")).toBe("gameweek 16");
    expect(searchForm("?!")).toBe("");
  });

  it.each([
    ["odegaard", "Ødegaard"],
    ["ODEGAARD", "Ødegaard"],
    ["gross", "Groß"],
    ["groß", "Groß"],
    ["ait nouri", "Aït-Nouri"],
    ["oreilly", "O'Reilly"],
    ["o'reilly", "O'Reilly"],
    ["salah", "M.Salah"],
    ["mo salah", "M.Salah"],
    ["m.salah", "M.Salah"],
    ["bruno fernandes", "B.Fernandes"],
    ["fernandes bruno", "B.Fernandes"],
    ["trent", "Alexander-Arnold"],
    ["alexander arnold", "Alexander-Arnold"],
    ["taa", "Alexander-Arnold"],
    ["vvd", "Virgil"],
    ["erl", "Haaland"],
    ["magalhaes", "Gabriel"],
  ])("%s finds %s first", (query, label) => expect(best(query)).toBe(label));

  it.each([
    ["spurs", "Spurs"],
    ["tottenham", "Spurs"],
    ["tot", "Spurs"],
    ["gunners", "Arsenal"],
    ["man united", "Man Utd"],
    ["manchester city", "Man City"],
    ["mci", "Man City"],
    ["brighton & hove", "Brighton"],
    ["forest", "Nott'm Forest"],
    ["nottingham", "Nott'm Forest"],
  ])("%s finds the club %s first", (query, label) => {
    expect(search(entries, query).groups[0].group).toBe("clubs");
    expect(best(query)).toBe(label);
  });

  it.each([
    ["rotation planner", "/fixtures/rotation/"],
    ["planner", PATHS.planner],
    ["wildcard", PATHS.planner],
    ["injured", PATHS.availability],
    ["penalties", PATHS.setPieces],
    ["fdr", PATHS.fixtures],
    ["dgw", PATHS.schedule],
    ["price changes", PATHS.prices],
    ["mini league", PATHS.rivals],
    ["rival", PATHS.rivals],
    ["my team", PATHS.planner],
    ["team id", PATHS.planner],
    ["xgi", PATHS.points],
    ["help", PATHS.points],
    ["defcon", PATHS.points],
    ["how points work", PATHS.points],
    ["gw16", "/gameweeks/2026-27/16/"],
    ["totw", "/gameweeks/2026-27/15/#team-of-the-week"],
    ["home", PATHS.home],
    ["privacy", PATHS.privacy],
    ["cookies", PATHS.privacy],
    ["ben crellin", managerPath("ben-crellin")],
    ["crellin", managerPath("ben-crellin")],
  ])("%s finds %s first", (query, path) => expect(search(entries, query).groups[0].entries[0].path).toBe(path));

  it("finds both pages of a manager who is a creator too", () => {
    expect(search(entries, "harry").groups[0].entries.map((e) => e.path)).toEqual([managerPath("fpl-harry"), creatorPath("fpl-harry")]);
  });
});

describe("the Experts pages", () => {
  const PODCAST = "Podcast calls";
  const ELITE = "Elite managers' teams";
  const TOP = "What the top 1,000 own";

  it.each([
    ["creators", PODCAST],
    ["creator calls", PODCAST],
    ["elite teams", ELITE],
    ["top managers", TOP],
  ])("are still found by the old name %s", (query, label) => expect(best(query)).toBe(label));

  it("are all listed by the group's name, old and new, and sit under it", () => {
    for (const query of ["experts", "creators"]) expect(found(query)).toEqual(expect.arrayContaining([PODCAST, ELITE, TOP]));
    expect(entries.filter((e) => [PODCAST, ELITE, TOP].includes(e.label)).map((e) => e.detail)).toEqual(["Experts", "Experts", "Experts"]);
  });

  it.each([
    [{ creators: true, teams: false }, [PODCAST]],
    [{ creators: false, teams: true }, [ELITE]],
    [{ creators: false, teams: false }, []],
    [{ creators: false, teams: true, topManagers: true }, [ELITE, TOP]],
  ])("are only those the build has: %o", (has, labels) => {
    const built = buildNav({ season: "2026-27", latest: 16, teamOfTheWeek: 15, recaps: true, ...has });
    const group = built.find((s) => s.label === "Experts");
    expect(group?.links.map((l) => l.label) ?? []).toEqual(labels);
    expect(group?.href).toBe(group?.links[0].href);
  });
});

describe("the order", () => {
  it("puts an exact name first, then whole words, then beginnings", () => {
    // Martinelli is a Gabriel as well.
    expect(players("gabriel")).toEqual(["Gabriel", "Martinelli"]);
    // Ødegaard is a Martin; Martinelli only starts like one.
    expect(players("martin")).toEqual(["Ødegaard", "Martinelli"]);
  });

  it("puts the more owned player first among equals", () => {
    expect(players("sal")).toEqual(["M.Salah", "Saliba"]);
    expect(players("bruno")).toEqual(["B.Fernandes", "Bruno G."]);
    expect(players("sa").slice(0, 2)).toEqual(["Saka", "M.Salah"]);
  });

  it("lists a club's players after the club, and narrows by name or position", () => {
    expect(best("arsenal")).toBe("Arsenal");
    expect(players("arsenal")).toEqual(["Saka", "Gabriel", "Ødegaard", "Saliba", "Martinelli", "J.Timber"]);
    expect(players("arsenal defender")).toEqual(["Gabriel", "Saliba", "J.Timber"]);
    expect(players("ars mid")).toEqual(["Saka", "Ødegaard", "Martinelli"]);
    expect(players("gabriel ars")).toEqual(["Gabriel", "Martinelli"]);
    expect(players("gabriel liverpool")).toEqual([]);
  });

  it("leaves out club mates when someone has the name", () => {
    expect(players("new")).toEqual(["Bruno G."]);
    expect(matchScore(entries.find((e) => e.label === "Haaland")!, "man")).toBe(20);
    // Nor someone with it in the middle of a name (Guimarães), unless that is all there is.
    expect(players("mar")).toEqual(["Martinelli", "Ødegaard"]);
    expect(players("marae")).toEqual(["Bruno G."]);
  });

  it("doesn't take the start of a club's initials for a name", () => {
    expect(best("safc")).toBeUndefined();
    expect(best("nffc")).toBe("Nott'm Forest");
    expect(players("nf")).toEqual([]);
    expect(found("mufc")).toEqual(["Man Utd"]);
    expect(found("muf")).toEqual([]);
  });

  it("says who a player is when the label doesn't show what was typed", () => {
    const by = (label: string) => entries.find((e) => e.label === label)!;
    expect(detailFor(by("Ødegaard"), "martin")).toBe("Martin Ødegaard, Arsenal, £5.5m");
    expect(detailFor(by("Ødegaard"), "ode")).toBe("Arsenal, £5.5m");
    expect(detailFor(by("Ødegaard"), "ars ode")).toBe("Arsenal, £5.5m");
    expect(detailFor(by("Ødegaard"), "")).toBe("Arsenal, £5.5m");
  });

  it("says how many matched when it can't show them all", () => {
    const many = indexEntries(
      packSearchIndex({
        season: "2026-27",
        clubs: [["ARS", "Arsenal", "arsenal"]],
        players: Array.from({ length: 30 }, (_, i) => ({ name: `Smith${i}`, fullName: `Smith${i}`, club: "ARS", pos: 1, price: 40, code: i + 1, owned: i })),
        managers: [],
        creators: [],
      }),
    );
    const [group] = search(many, "smith").groups;
    expect(group.total).toBe(30);
    expect(group.entries.map((e) => e.label).slice(0, 2)).toEqual(["Smith29", "Smith28"]);
    expect(group.entries).toHaveLength(8);
  });
});

describe("spelling mistakes", () => {
  it.each([
    ["haland", "Haaland"],
    ["halaand", "Haaland"],
    ["oedegaard", "Ødegaard"],
    ["martineli", "Martinelli"],
    ["liverpol", "Liverpool"],
  ])("%s is close to %s, and says so", (query, label) => {
    expect(best(query)).toBe(label);
    expect(search(entries, query).close).toBe(true);
  });

  it("never stand in for a real match, and don't stretch to nonsense", () => {
    expect(search(entries, "saka").close).toBe(false);
    expect(search(entries, "zzzz")).toEqual({ groups: [], close: false });
    expect(found("xq")).toEqual([]);
    expect(found("   ")).toEqual([]);
  });

  it("are counted against the start of a word", () => {
    expect(typosToStart("haal", "haaland", 2)).toBe(0);
    expect(typosToStart("hala", "haaland", 2)).toBe(1);
    expect(typosToStart("skaa", "saka", 2)).toBe(1);
    expect(typosToStart("qqqq", "saka", 1)).toBe(2);
  });
});

describe("the index file", () => {
  it("comes back whole, most owned first, and leads to the pages", () => {
    const listed = indexEntries(index);
    expect(listed.filter((e) => e.group === "players").map((e) => e.label)).toEqual(PLAYERS.map(([name]) => name));
    const gabriel = listed.find((e) => e.label === "Gabriel")!;
    expect(gabriel).toMatchObject({ key: "p:1003", path: playerPath({ code: 1003 }), club: "ARS", pos: 2, detail: "Arsenal, £5.3m" });
    expect(gabriel.words).toEqual(["gabriel", "dos", "santos", "magalhaes"]);
    expect(listed.find((e) => e.label === "Man City")!.path).toBe(teamPath("manchester-city"));
    expect(new Set(entries.map((e) => e.key)).size).toBe(entries.length);
  });

  it("holds every player and club of the season in under 15 KB gzipped", async () => {
    const { snapshot } = await buildFixtureSnapshot(new Date("2026-11-21T12:00:00Z"));
    const built = buildSearchIndex(snapshot, null, []);
    expect(built.players.code).toHaveLength(snapshot.bootstrap.elements.length);
    expect(built.clubs).toHaveLength(20);
    expect(built.managers).toEqual([]);
    expect(gzipSync(JSON.stringify(built)).length).toBeLessThan(15 * 1024);
    const paths = new Set(indexEntries(built).map((e) => e.path));
    for (const club of buildClubs(snapshot.bootstrap.teams)) expect(paths).toContain(club.path);
  });

  it("leaves out a player with no code: he has no page", () => {
    const one = packSearchIndex({ season: "2026-27", clubs: [["ARS", "Arsenal", "arsenal"]], players: [{ name: "New", fullName: "New", club: "ARS", pos: 1, price: 40, code: 0, owned: 0 }], managers: [], creators: [] });
    expect(one.players.code).toEqual([]);
  });
});

describe("before typing", () => {
  it("offers the most owned players and pages the menu has", () => {
    expect(mostOwned(entries).map((e) => e.label)).toEqual(["Haaland", "B.Fernandes", "Saka", "Gabriel"]);
    expect(suggestedPages(entries)).toHaveLength(5);
    expect(suggestedPages([])).toEqual([]);
  });

  it("keeps the last picks, newest first, and only for their season", () => {
    let keys: string[] = [];
    for (const key of ["p:1", "p:2", "p:1", "c:arsenal", "p:3", "p:4", "p:5"]) keys = addRecent(keys, key);
    expect(keys).toEqual(["p:5", "p:4", "p:3", "c:arsenal", "p:1"]);
    expect(keys).toHaveLength(MAX_RECENT);
    const saved = encodeRecent(keys, "2026-27");
    expect(decodeRecent(saved, "2026-27")).toEqual(keys);
    expect(decodeRecent(saved, "2027-28")).toEqual([]);
    for (const bad of [null, "", "{", "null", "[]", '{"season":"2026-27","keys":[1,{}]}']) expect(decodeRecent(bad, "2026-27")).toEqual([]);
  });
});

describe("the shell", () => {
  const read = (file: string) => readFileSync(join(__dirname, "..", "src", "components", "layout", file), "utf8");

  it("fetches the search only when it is wanted", () => {
    // A plain import of either would put the box, or the matching, on every page.
    const button = read("search-button.tsx");
    expect(button).toMatch(/import\("\.\/search-dialog"\)/);
    const imports = [...button.matchAll(/^import (type )?.* from "([^"]+)"/gm)].map(([, type, from]) => (type ? "" : from)).filter(Boolean);
    expect(imports).toEqual(["react", "@/lib/site"]);
    expect(read("site-nav.tsx")).not.toMatch(/search-dialog|lib\/search/);
  });

  it("links to the players table until script takes over", () => {
    expect(read("search-button.tsx")).toMatch(/href=\{PATHS\.players\}/);
  });
});
