// The site-wide search (src/components/layout/search-dialog.tsx): the file it
// reads, and how what is typed finds a player, a club, a page or a manager.
// Both ends of the file are here, so the build and the browser can't disagree
// about it. It runs in the browser: no zod, no React, and only light imports.
// Relative imports, not `@/`, so the Vitest tests can import it.

import { foldForSearch } from "./fpl/transforms";
import type { NavSection } from "./nav";
import { creatorPath, managerPath, PATHS, playerPath, teamPath } from "./site";

/** Where the build writes the index (src/app/search.json). */
export const SEARCH_INDEX_PATH = "/search.json";

/**
 * Everyone and every club the search can find. The players are columns, most
 * owned first (so the order is the ranking and no figure is needed for it):
 * columns compress to about 11 KB for 700 players, and the whole file must
 * stay under 15 KB gzipped (test/search.test.ts).
 */
export interface SearchIndex {
  v: 1;
  /** "2026-27": what a visitor picked is forgotten when it changes. */
  season: string;
  /** [short name, name, slug], in FPL's order. */
  clubs: [string, string, string][];
  players: {
    name: string[];
    /** The full name, with "~" where the short name stands in it; "" when it is the same. */
    full: string[];
    /** Index into `clubs`. */
    club: number[];
    /** 1 goalkeeper, 2 defender, 3 midfielder, 4 forward. */
    pos: number[];
    /** In tenths of a million. */
    price: number[];
    /** FPL's `code`, which is his page's address. */
    code: number[];
  };
  /** [id, name] of everyone with a page under Elite teams. */
  managers: [string, string][];
  /** [id, name] of everyone with a page under Creator calls. */
  creators: [string, string][];
}

export interface IndexPlayer {
  name: string;
  fullName: string;
  /** The club's short name. */
  club: string;
  pos: number;
  price: number;
  code: number;
  owned: number;
}

export function packSearchIndex(data: {
  season: string;
  clubs: SearchIndex["clubs"];
  players: readonly IndexPlayer[];
  managers: SearchIndex["managers"];
  creators: SearchIndex["creators"];
}): SearchIndex {
  const clubAt = new Map(data.clubs.map(([short], i) => [short, i]));
  // A player with no code has no page, so there is nowhere to send anyone.
  const players = data.players.filter((p) => p.code > 0 && clubAt.has(p.club)).sort((a, b) => b.owned - a.owned || a.code - b.code);
  return {
    v: 1,
    season: data.season,
    clubs: data.clubs,
    players: {
      name: players.map((p) => p.name),
      full: players.map((p) => (p.fullName === p.name ? "" : p.fullName.replace(p.name, "~"))),
      club: players.map((p) => clubAt.get(p.club)!),
      pos: players.map((p) => p.pos),
      price: players.map((p) => p.price),
      code: players.map((p) => p.code),
    },
    managers: data.managers,
    creators: data.creators,
  };
}

// ─── Entries ────────────────────────────────────────────────────────────────

export type SearchGroup = "clubs" | "players" | "pages" | "people";

/** The groups' headings, in the order that settles a tie. */
export const GROUP_LABELS: Readonly<Record<SearchGroup, string>> = {
  clubs: "Clubs",
  players: "Players",
  pages: "Pages and tools",
  people: "Managers and creators",
};

export interface SearchEntry {
  /** What the browser remembers a pick by: "p:223094" (FPL's code), "c:arsenal", "m:az", "r:fpl-harry" or a page's address. */
  key: string;
  group: SearchGroup;
  label: string;
  /** The line under the label. */
  detail: string;
  path: string;
  /** Players and clubs: the club's short name, for its shirt. */
  club?: string;
  /** Players: 1 to 4. */
  pos?: number;
  /** Players: the full name, when it says more than the label. */
  full?: string;
  /** Forms that count as the whole name ("odegaard", "salah" for "M.Salah", "spurs"). The label's own come first. */
  forms: string[];
  /** How many of `forms` are the label's. */
  own: number;
  /** Every word of its names. */
  words: string[];
  /** What it belongs to: a player's club and position, a page's section. */
  about: string[];
  /** "taa", for a name of three words or more. */
  initials: string;
}

/**
 * What supporters call the clubs, beyond the name, the short name and the slug.
 * The ones that are initials ("safc") must be typed whole: half the clubs start
 * with an "a", an "s" or a "c" that way. By FPL short name; a club that isn't here still has those. */
const CLUB_NICKNAMES: Readonly<Record<string, string>> = {
  ARS: "gunners afc",
  AVL: "avfc villans",
  BHA: "seagulls bhafc",
  BOU: "cherries afcb",
  BRE: "bees",
  BUR: "clarets",
  CHE: "blues cfc",
  COV: "ccfc",
  CRY: "eagles cpfc",
  EVE: "toffees efc",
  FUL: "cottagers ffc",
  HUL: "tigers hcafc",
  IPS: "itfc",
  LEE: "lufc",
  LEI: "foxes lcfc",
  LIV: "reds lfc",
  MCI: "mcfc citizens cityzens",
  MUN: "mufc manu",
  NEW: "magpies toon nufc",
  NFO: "nffc nottm",
  SOU: "saints",
  SUN: "mackems safc",
  TOT: "spurs thfc",
  WHU: "hammers whufc",
  WOL: "wolves wwfc",
};

const POSITION_WORDS = ["", "goalkeepers gkp keepers", "defenders", "midfielders", "forwards fwd strikers attackers"];

/** Other words people use for a page. One that isn't here is found by its menu label. */
const PAGE_WORDS: Readonly<Record<string, string>> = {
  [PATHS.home]: "home",
  [PATHS.briefing]: "news preview",
  [PATHS.fixtures]: "fdr ticker schedule",
  [PATHS.schedule]: "dgw bgw double blank postponed",
  [PATHS.swings]: "runs easier harder",
  [PATHS.rotation]: "rotate planners goalkeepers keepers defenders bench cheap clean sheets",
  [PATHS.players]: "table stats search",
  [PATHS.leaders]: "top scorers most goals assists golden boot xg clean sheets bonus saves per 90",
  [PATHS.availability]: "injured doubtful doubts availability fitness news flags",
  [PATHS.suspensions]: "suspended yellow red cards bans banned bookings",
  [PATHS.prices]: "risers fallers rises falls",
  [PATHS.value]: "cheap budget enablers ppm",
  [PATHS.setPieces]: "penalties pens corners free kicks takers",
  [PATHS.template]: "ownership most owned popular",
  [PATHS.projections]: "xp projections model start chance minutes",
  [PATHS.opinions]: "sources compare",
  [PATHS.differentials]: "low owned ownership rare",
  [PATHS.watchlist]: "starred favourites saved my players",
  [PATHS.teams]: "teams league standings",
  [PATHS.live]: "scores bonus bps today",
  [PATHS.gameweeks]: "results matches scores",
  [PATHS.points]: "how points work scoring rules bonus bps help glossary words meaning explained xg xa xgi defcon defensive contribution ict form expected points differential template hit gameweek",
  [PATHS.planner]: "my team builder draft wildcard transfers best plan import team id",
  [PATHS.compare]: "comparison versus head",
  [PATHS.season]: "season review your season where points were won and lost captaincy captains transfers bench points hits chips rank team id",
  [PATHS.rivals]: "rival analysis rivals mini leagues ownership differentials head to head title race chips weekly league recap group chat",
  [PATHS.captain]: "captaincy captains armband who to captain picker vice",
  [PATHS.chips]: "chips wildcard free hit bench boost triple captain",
  [PATHS.recaps]: "review summary",
  // The Experts pages keep the names the menu used to give them (and the group's, "creators").
  [PATHS.creators]: "creator calls creators podcasts experts youtubers",
  [PATHS.creatorTeams]: "elite teams creators managers experts squads",
  [PATHS.topManagers]: "top managers creators experts 1000 10k ownership",
  [PATHS.privacy]: "cookies tracking analytics saved data clear delete",
};

/** Lower case, no accents, and only letters, figures and single spaces: "Nott'm Forest" is "nottm forest", "GW16" is "gameweek 16". */
export function searchForm(text: string): string {
  return foldForSearch(text)
    .replace(/['’`´]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\bgw ?(?=\d)/g, "gameweek ")
    .trim();
}

/** A club's nicknames that may be typed in part: "gunn", but not "saf". */
const spoken = (nicknames: string) => nicknames.replace(/\b\w{0,3}fc[ab]?\b/g, "");

const wordsOf = (...texts: string[]) => [...new Set(texts.flatMap((t) => searchForm(t).split(" ")).filter(Boolean))];

/** "£10.4m" */
export const priceLabel = (tenths: number) => `£${(tenths / 10).toFixed(1)}m`;

const initialsOf = (name: string) => {
  const words = searchForm(name).split(" ");
  return words.length > 2 ? words.map((w) => w[0]).join("") : "";
};

/** The menu's pages as entries, the pages above its sections first. */
export function pageEntries(sections: readonly NavSection[], top: readonly { label: string; href: string }[] = []): SearchEntry[] {
  const links = [...top.map((l) => ({ ...l, section: "" })), ...sections.flatMap((s) => s.links.map((l) => ({ ...l, section: s.label })))];
  return links.map(({ label, href, section }) => ({
    key: href,
    group: "pages",
    label,
    detail: section && section !== label ? section : "Page",
    path: href,
    forms: [searchForm(label)],
    own: 1,
    words: wordsOf(label, PAGE_WORDS[href] ?? "", href.includes("#team-of-the-week") ? "totw" : ""),
    about: wordsOf(section),
    initials: "",
  }));
}

/** Everything in the index file as entries, players in its order (most owned first). */
export function indexEntries({ clubs, players, managers, creators }: SearchIndex): SearchEntry[] {
  const clubWords = clubs.map(([short, name, slug]) => wordsOf(short, name, slug, spoken(CLUB_NICKNAMES[short] ?? "")));
  return [
    ...clubs.map(([short, name, slug], i): SearchEntry => ({
      key: `c:${slug}`,
      group: "clubs",
      label: name,
      detail: "Club",
      path: teamPath(slug),
      club: short,
      forms: [searchForm(name), searchForm(slug), ...wordsOf(short, CLUB_NICKNAMES[short] ?? "")],
      own: 2,
      words: clubWords[i],
      about: [],
      initials: "",
    })),
    ...players.name.map((name, i): SearchEntry => {
      const full = players.full[i].replace("~", name) || name;
      const [club, clubName] = clubs[players.club[i]];
      const form = searchForm(name);
      return {
        key: `p:${players.code[i]}`,
        group: "players",
        label: name,
        detail: `${clubName}, ${priceLabel(players.price[i])}`,
        path: playerPath({ code: players.code[i] }),
        club,
        pos: players.pos[i],
        ...(full !== name && { full }),
        // "M.Salah" is also "Salah".
        forms: [form, form.replace(/^(?:\p{L} )+/u, ""), searchForm(full)],
        own: 2,
        words: wordsOf(name, full),
        about: [...clubWords[players.club[i]], ...wordsOf(POSITION_WORDS[players.pos[i]] ?? "")],
        initials: initialsOf(full),
      };
    }),
    ...[
      { people: managers, prefix: "m", detail: "Their real team", path: managerPath },
      { people: creators, prefix: "r", detail: "Their podcast calls", path: creatorPath },
    ].flatMap(({ people, prefix, detail, path }) =>
      people.map(([id, name]): SearchEntry => ({
        key: `${prefix}:${id}`,
        group: "people",
        label: name,
        detail,
        path: path(id),
        forms: [searchForm(name), searchForm(name).replace(/^fpl /, "")],
        own: 2,
        words: wordsOf(name),
        about: [],
        initials: "",
      })),
    ),
  ];
}

// ─── Matching ───────────────────────────────────────────────────────────────

/** How well an entry answers the query; 0 is not at all. The bands are what matters, not the figures. */
export function matchScore(entry: SearchEntry, query: string): number {
  const q = searchForm(query);
  if (!q) return 0;
  if (entry.forms.includes(q)) return 100;
  if (q.length >= 3 && entry.initials === q) return 90;
  let own = 0;
  let score = 80;
  for (const token of q.split(" ")) {
    if (entry.words.includes(token)) own++;
    else if (entry.words.some((w) => w.startsWith(token))) {
      own++;
      score = Math.min(score, 60);
    } else if (entry.about.some((w) => w === token || (token.length >= 3 && w.startsWith(token)))) score = Math.min(score, 50);
    else if (token.length >= 3 && entry.words.some((w) => w.includes(token))) {
      own++;
      score = Math.min(score, 40);
    } else return 0;
  }
  // Only what it belongs to ("arsenal", "def"): a list to browse, below anything with that name.
  if (own === 0) return 20;
  const start = entry.forms.findIndex((f) => f.startsWith(q));
  if (score === 80 || start < 0) return score;
  // What is on the row before a first name that isn't: "sa" is Saka, then Sandro Tonali.
  return start < entry.own ? 75 : 70;
}

/** The line under a result: with the full name when what was typed isn't in the label ("sandro" finds Tonali). */
export function detailFor(entry: SearchEntry, query: string): string {
  if (!entry.full) return entry.detail;
  const label = entry.forms[0];
  const seen = searchForm(query).split(" ").every((token) => label.includes(token) || !entry.words.some((w) => w.includes(token)));
  return seen ? entry.detail : `${entry.full}, ${entry.detail}`;
}

/** Letters to add, drop, change or swap to make `query` the start of `word`; more than `max` is only "too many". */
export function typosToStart(query: string, word: string, max: number): number {
  let previous: number[] = [];
  let row = Array.from({ length: word.length + 1 }, (_, i) => i);
  for (let i = 1; i <= query.length; i++) {
    const next = [i];
    for (let j = 1; j <= word.length; j++) {
      const same = query[i - 1] === word[j - 1];
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && query[i - 1] === word[j - 2] && query[i - 2] === word[j - 1]) next[j] = Math.min(next[j], previous[j - 2] + 1);
    }
    if (Math.min(...next) > max) return max + 1;
    previous = row;
    row = next;
  }
  return Math.min(...row);
}

const typosAllowed = (word: string) => (word.length < 4 ? 0 : word.length < 8 ? 1 : 2);

/** The most typing mistakes in any one word, or null when one word is too far from all of the entry's. */
function typos(entry: SearchEntry, q: string): number | null {
  let worst = 0;
  for (const token of q.split(" ")) {
    const max = typosAllowed(token);
    // The first letter is nearly always right, and keeping it stops "haland" finding half the list.
    const best = Math.min(...entry.words.filter((w) => w[0] === token[0]).map((w) => typosToStart(token, w, max)), max + 1);
    if (best > max) return null;
    worst = Math.max(worst, best);
  }
  return worst;
}

export interface SearchHits {
  groups: { group: SearchGroup; entries: SearchEntry[]; /** How many matched, before the cut. */ total: number }[];
  /** Nothing matched as typed, so these are the nearest spellings. */
  close: boolean;
}

const LIMITS: Readonly<Record<SearchGroup, number>> = { clubs: 4, players: 8, pages: 5, people: 5 };

/**
 * What to show for a query, in groups, the group with the best match first
 * (a tie goes to clubs, then players, pages and people). In a group the best match
 * comes first and equals keep the list's order: for players, the most owned.
 */
export function search(entries: readonly SearchEntry[], query: string): SearchHits {
  const q = searchForm(query);
  if (!q) return { groups: [], close: false };
  const scored = entries.map((entry) => ({ entry, score: matchScore(entry, query) })).filter((s) => s.score > 0);
  const close = scored.length === 0;
  if (close) {
    for (const entry of entries) {
      const n = typos(entry, q);
      if (n !== null) scored.push({ entry, score: 10 - n });
    }
  }
  const groups = (Object.keys(GROUP_LABELS) as SearchGroup[])
    .map((group) => {
      const all = scored.filter((s) => s.entry.group === group).sort((a, b) => b.score - a.score);
      const best = all[0]?.score ?? 0;
      // When a name starts like the query, leave out names with it in the middle; when
      // any name has it, leave out players whose club does.
      const floor = best >= 50 ? 50 : best > 20 ? 40 : 0;
      const kept = all.filter((s) => s.score >= floor);
      return { group, best, entries: kept.slice(0, LIMITS[group]).map((s) => s.entry), total: kept.length };
    })
    .filter((g) => g.total > 0)
    .sort((a, b) => b.best - a.best)
    .map(({ group, entries, total }) => ({ group, entries, total }));
  return { groups, close: close && groups.length > 0 };
}

// ─── Before typing ──────────────────────────────────────────────────────────

/** Pages offered before anything is typed, for those the menu has. */
const SUGGESTED_PAGES: readonly string[] = [PATHS.planner, PATHS.fixtures, PATHS.availability, PATHS.live, PATHS.projections];
const SUGGESTED_PLAYERS = 4;

export const suggestedPages = (entries: readonly SearchEntry[]) =>
  SUGGESTED_PAGES.flatMap((path) => entries.find((e) => e.key === path) ?? []);

export const mostOwned = (entries: readonly SearchEntry[]) => entries.filter((e) => e.group === "players").slice(0, SUGGESTED_PLAYERS);

export const MAX_RECENT = 5;

/** The keys saved in the browser, newest first; none from another season, or from anything unreadable. */
export function decodeRecent(text: string | null, season: string): string[] {
  try {
    const saved = JSON.parse(text ?? "null") as { season?: unknown; keys?: unknown } | null;
    if (saved?.season !== season || !Array.isArray(saved.keys)) return [];
    return saved.keys.filter((k): k is string => typeof k === "string").slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

export const encodeRecent = (keys: readonly string[], season: string) => JSON.stringify({ season, keys: keys.slice(0, MAX_RECENT) });

export const addRecent = (keys: readonly string[], key: string) => [key, ...keys.filter((k) => k !== key)].slice(0, MAX_RECENT);
