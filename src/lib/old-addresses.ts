// The site's old addresses, and what each shows now.
//
// Until December 2026 pages were named by FPL's ids: /players/430/,
// /matches/123/, /gameweeks/5/. FPL gives those numbers to other players,
// matches and gameweeks every August, so pages are now named by things that
// last: a player's `code`, and the season before a match or gameweek
// (src/lib/site.ts). The old addresses are in search results and shared
// links, so each stays as a small page that sends the visitor on.
//
// The same goes for pages the site no longer builds: a match or gameweek of an
// earlier season, and a player who has left the game. Their addresses say
// what they were, with links on, instead of a 404 (and never another match).
//
// Why files and not redirect rules: Azure Static Web Apps allows 20 KB of
// staticwebapp.config.json, room for about 250 rules against 1,100 addresses,
// and a wildcard rule can't carry the number over to the new address.
//
// Pure; relative imports, not `@/`. scripts/old-addresses.ts writes the files
// after `next build`.

import type { Snapshot } from "./fpl";
import { seasonOf } from "./recap/context";
import { MANAGERS } from "./creators/managers";
import { formatSeason } from "./recaps";
import type { SeasonArchive } from "./seasons";
import { absoluteUrl, gameweekPath, managerPath, matchPath, PATHS, playerPath, recapPath, SITE_NAME } from "./site";
import { builtMatchIds } from "./stats/matches/match";
import { startedGameweeks } from "./stats/matches/shared";
import { buildClubs } from "./stats/teams";
import { THEME_SCRIPT } from "./theme";

/** The one season whose pages were named by bare ids. A number at such an address always means this season's. */
export const BARE_ID_SEASON = "2026-27";

/** How many gameweeks a season has. */
const GAMEWEEKS = 38;

/** An address that has moved. */
export interface MovedAddress {
  path: string;
  to: string;
  /** What is there: "Bukayo Saka". */
  name: string;
}

/** An address whose page is no longer kept. */
export interface GoneAddress {
  path: string;
  /** The line over the title. */
  crumb: string;
  title: string;
  text: string;
  links: { label: string; href: string }[];
}

export type OldAddress = MovedAddress | GoneAddress;

export const isMoved = (a: OldAddress): a is MovedAddress => "to" in a;

const oldPlayerPath = (id: number) => `${PATHS.players}${id}/`;
const oldMatchPath = (id: number) => `/matches/${id}/`;
const oldGameweekPath = (gw: number) => `${PATHS.gameweeks}${gw}/`;

type Inputs = {
  snapshot: Pick<Snapshot, "generatedAt" | "bootstrap" | "fixtures">;
  archives: readonly SeasonArchive[];
  recaps?: readonly { season: string; gameweek: number }[];
};

/** Every old address, each once. None is an address the build has a page for, unless a new page has taken an old one's number (the writer skips it). */
export function oldAddresses({ snapshot, archives, recaps = [] }: Inputs): OldAddress[] {
  const season = seasonOf(snapshot);
  const { elements, teams, events } = snapshot.bootstrap;
  const current = new Set(elements.map((e) => e.code).filter((code) => code > 0));
  const clubPages = new Map(buildClubs(teams).map((c) => [c.code, c]));
  const out = new Map<string, OldAddress>();
  const add = (address: OldAddress) => {
    if (!out.has(address.path)) out.set(address.path, address);
  };

  // Players who have left the game, from every season on file (the newest file's spelling of the name wins).
  const label = formatSeason(season);
  for (const archive of archives) {
    for (const [, code, name] of archive.players) {
      if (current.has(code)) continue;
      add({
        path: playerPath({ code }),
        crumb: `Not in the ${label} game`,
        title: name,
        text:
          archive.season === season
            ? `${name} is no longer in Fantasy Premier League's list of players.`
            : `${name} was in Fantasy Premier League in ${formatSeason(archive.season)} but isn't in the ${label} game, so the page is no longer kept. If ${name} is added to the game again, it will be back at this address.`,
        links: [
          { label: `All players in ${label}`, href: PATHS.players },
          { label: "Clubs", href: PATHS.teams },
        ],
      });
    }
  }

  for (const archive of archives) {
    if (archive.season === season) continue;
    const was = formatSeason(archive.season);
    const clubs = new Map(archive.clubs.map(([clubId, code, name]) => [clubId, { code, name }]));
    for (const club of buildClubs(archive.clubs.map(([id, code, name, short_name]) => ({ id, code, name, short_name })))) {
      if (clubPages.has(club.code)) continue;
      add({
        path: club.path,
        crumb: `Not in the Premier League in ${label}`,
        title: club.fullName,
        text: `${club.fullName} played in the Premier League in ${was} but aren't in the ${label} season, so there is no page for them in Fantasy Premier League's data. If they come back up, it will be at this address again.`,
        links: [{ label: `Clubs in ${label}`, href: PATHS.teams }],
      });
    }
    const recapOf = (gw: number | null) =>
      gw !== null && recaps.some((r) => r.season === archive.season && r.gameweek === gw)
        ? [{ label: `Gameweek ${gw} recap, ${was}`, href: recapPath(archive.season, gw) }]
        : [];
    for (const [id, gameweek, h, a, homeScore, awayScore] of archive.matches) {
      const home = clubs.get(h);
      const away = clubs.get(a);
      if (!home || !away) continue;
      const played = homeScore !== null && awayScore !== null;
      // Without a result on file the match may have moved since, so its gameweek isn't claimed.
      const when = played && gameweek !== null ? `Gameweek ${gameweek} of ${was}` : was;
      add({
        path: matchPath(archive.season, id),
        crumb: "No longer kept",
        title: played ? `${home.name} ${homeScore}–${awayScore} ${away.name}` : `${home.name} v ${away.name}`,
        text: `This match was in ${when}. The site keeps match stats for the current season only, so its page is no longer kept.`,
        links: [
          ...recapOf(played ? gameweek : null),
          ...[home, away].flatMap(({ code }) => {
            const club = clubPages.get(code);
            return club ? [{ label: `${club.name} in ${label}`, href: club.path }] : [];
          }),
          { label: `Gameweeks in ${label}`, href: PATHS.gameweeks },
        ],
      });
    }
    for (let gw = 1; gw <= GAMEWEEKS; gw++) {
      add({
        path: gameweekPath(archive.season, gw),
        crumb: "No longer kept",
        title: `Gameweek ${gw}, ${was}`,
        text: `This was Gameweek ${gw} of the ${was} season. The site keeps gameweek pages for the current season only, so this one is no longer kept.`,
        links: [...recapOf(gw), { label: `Gameweeks in ${label}`, href: PATHS.gameweeks }],
      });
    }
  }

  // A tracked manager's page waits for this season's entry ids (docs/new-season.md) and the first deadline.
  if (archives.some((a) => a.season < season)) {
    for (const { id, name } of MANAGERS) {
      add({
        path: managerPath(id),
        crumb: "Elite teams",
        title: name,
        text: `${name}'s team isn't here yet this season. It is added once the ${label} game is under way.`,
        links: [
          { label: "Elite teams", href: PATHS.creatorTeams },
          { label: "Gameweek recaps", href: PATHS.recaps },
        ],
      });
    }
  }

  // The addresses made of bare ids. They only ever meant BARE_ID_SEASON.
  const bare = archives.find((a) => a.season === BARE_ID_SEASON);
  const names = new Map((bare?.players ?? []).map(([id, code, name]) => [id, { code, name }]));
  // While that season is on, the snapshot also knows players signed since the file was written.
  if (season === BARE_ID_SEASON) for (const e of elements) if (e.code > 0) names.set(e.id, { code: e.code, name: e.web_name });
  for (const [id, { code, name }] of names) add({ path: oldPlayerPath(id), to: playerPath({ code }), name });
  // A match or gameweek of the season being played has a page once it has started, a match up to 36 hours before (builtMatchIds); until then it has no address, old or new.
  const matches =
    season === BARE_ID_SEASON ? builtMatchIds(snapshot) : (bare?.matches ?? []).map((m) => m[0]);
  for (const id of matches) add({ path: oldMatchPath(id), to: matchPath(BARE_ID_SEASON, id), name: "The match" });
  const gameweeks =
    season === BARE_ID_SEASON
      ? startedGameweeks(events, snapshot.fixtures)
      : bare
        ? Array.from({ length: GAMEWEEKS }, (_, i) => i + 1)
        : [];
  for (const gw of gameweeks) add({ path: oldGameweekPath(gw), to: gameweekPath(BARE_ID_SEASON, gw), name: `Gameweek ${gw}` });

  return [...out.values()];
}

/** On <html>, so scripts/size-report.ts can tell these small pages from the site's own. */
export const OLD_ADDRESS_MARK = "data-old-address";

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const html = (text: string) => text.replace(/[&<>"]/g, (c) => ENTITIES[c]);

/**
 * A moved address: the canonical link and an immediate meta refresh, which
 * search engines treat as a permanent redirect. The script goes first where
 * it runs, because it keeps a #section and a query.
 */
export function movedHtml({ to, name }: MovedAddress): string {
  return (
    `<!DOCTYPE html><html lang="en" ${OLD_ADDRESS_MARK}><head><meta charset="utf-8"><title>${html(name)} has moved | ${SITE_NAME}</title>` +
    `<link rel="canonical" href="${absoluteUrl(to)}">` +
    `<script>location.replace(${JSON.stringify(to)}+location.search+location.hash)</script>` +
    `<meta http-equiv="refresh" content="0; url=${to}"><meta name="viewport" content="width=device-width"></head>` +
    `<body><p>${html(name)} is now at <a href="${to}">${absoluteUrl(to)}</a>.</p></body></html>\n`
  );
}

/** The site-wide stylesheets and the <html> class (the fonts), read from an exported page, so a small page looks like the site. */
export function siteStyles(exportedPage: string): { className: string; stylesheets: string[] } {
  return {
    className: /<html[^>]*\bclass="([^"]*)"/.exec(exportedPage)?.[1] ?? "",
    stylesheets: [...exportedPage.matchAll(/<link rel="stylesheet" href="(\/[^"]+)"/g)].map((m) => m[1]),
  };
}

/** A page that is no longer kept: what it was, and where to go. Not for search engines. */
export function goneHtml({ crumb, title, text, links }: GoneAddress, { className, stylesheets }: ReturnType<typeof siteStyles>): string {
  return (
    `<!DOCTYPE html><html lang="en" ${OLD_ADDRESS_MARK} class="${html(className)}"><head><meta charset="utf-8">` +
    `<title>${html(title)} | ${SITE_NAME}</title><meta name="robots" content="noindex">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1"><script>${THEME_SCRIPT}</script>` +
    stylesheets.map((href) => `<link rel="stylesheet" href="${html(href)}">`).join("") +
    `</head><body class="antialiased"><div class="flex min-h-dvh flex-col overflow-x-clip">` +
    `<header class="topbar"><div><a class="logo" href="${PATHS.home}">${SITE_NAME}</a></div></header>` +
    `<main class="page"><div class="band"><div><div class="crumb">${html(crumb)}</div><h1${title.length > 30 ? ' class="long"' : ""}>${html(title)}</h1>` +
    `<p class="lead">${html(text)}</p></div></div>` +
    `<nav aria-label="Where to go next" class="panel p-[18px] md:p-6"><h2 class="kicker">Where to go next</h2><ul class="mt-3.5 flex flex-wrap gap-2.5">` +
    links.map((l) => `<li><a class="btn" href="${l.href}">${html(l.label)}</a></li>`).join("") +
    `</ul></nav></main></div></body></html>\n`
  );
}
