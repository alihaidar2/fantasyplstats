// The API for the Mini-league hub, the planner's team import and the season review, without Azure: plain functions from a request's
// parts to an answer, so the tests and scripts/serve-with-api.ts can call
// them. index.ts connects them to Azure Functions.
//
// Statuses: never 404, because staticwebapp.config.json answers any 404 with
// the site's not-found page, which could replace our JSON.

import { FplRequestError, type FplEntryClient, type FplLeagueClient } from "../../src/lib/fpl/client";
import { STANDINGS_PAGE_SIZE, type EntryHistory, type EntryLeague, type EntryPicks, type LeagueStandings } from "../../src/lib/fpl/entry";
import { MAX_TEAMS, parseId, type ApiErrorCode, type EntryAnswer, type RivalsAnswer, type RivalTeam } from "../../src/lib/stats/rivals";
import type { LeagueHistoryAnswer, TeamHistoryFile } from "../../src/lib/stats/league-history";
import type { SeasonAnswer, SeasonTeam, SeasonWeek } from "../../src/lib/stats/season-review";
import { deadlineOrder, isFreeHit, seasonOfJoined, teamAnswer, type TeamAnswer } from "../../src/lib/stats/team-import";
import { createCache, createRateLimiter, type Cache, type RateLimiter } from "./memory";

export interface Answer {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

export type Client = FplLeagueClient & Pick<FplEntryClient, "getEntryPicks" | "getEntryHistory">;

export interface HandlerOptions {
  client: Client;
  cache?: Cache;
  limiter?: RateLimiter;
  /** Finished gameweeks' teams for the season review, which never change again. */
  seasonCache?: Cache;
  /** The season review's own, smaller share: one request of it can ask FPL for a whole season. */
  seasonLimiter?: RateLimiter;
  /** The whole answer's time limit. Azure cuts a request off after 45 seconds. */
  timeoutMs?: number;
  /** Gets error codes, statuses and FPL paths (which hold ids): nothing about the caller. */
  log?: (message: string) => void;
}

/** How long FPL's answers are reused. FPL itself serves teams up to about 10 minutes old. */
export const CACHE_TTL_MS = 10 * 60_000;
/**
 * How long a team's season is reused. It only changes while a gameweek is
 * played and settled, and the key has the gameweek in it, so a new one is
 * always asked for. The league's histories are read again sooner when the
 * table shows the team's total has moved since (getLeagueHistory).
 */
export const HISTORY_TTL_MS = 60 * 60_000;
/**
 * How long a finished gameweek's team is reused by the season review. Once the
 * next deadline has passed, its players, captain and substitutions are final.
 */
export const SEASON_TTL_MS = 7 * 24 * 60 * 60_000;
/** The season review's share of requests a minute: each can cost FPL up to 40 requests, against 1 to 21 for the others. */
export const SEASON_LIMITS = { perCaller: 6, total: 30 };
/** The share of the time limit a league's histories may take: teams not read by then are left out rather than failing the rest. */
const HISTORY_SHARE = 0.8;
/** How long a browser may reuse an answer. */
const MAX_AGE_SECONDS = 300;

const STATUS: Partial<Record<ApiErrorCode, number>> = {
  bad_request: 400,
  rate_limited: 429,
  fpl_refused: 502,
  fpl_unavailable: 502,
  fpl_updating: 503,
};

class ApiError extends Error {
  constructor(readonly code: ApiErrorCode) {
    super(code);
  }
}

/**
 * No picks for a team that has a current gameweek: after a deadline FPL
 * answers 404 until it opens the teams. Only in Gameweek 1 can it mean that
 * the team has never played.
 */
const noPicks = (gameweek: number) => new ApiError(gameweek > 1 ? "fpl_updating" : "no_team_yet");

const isNotFound = (error: unknown) => error instanceof FplRequestError && error.status === 404;

/** What went wrong, as the page explains it. */
export function errorCode(error: unknown): ApiErrorCode {
  if (error instanceof ApiError) return error.code;
  if (error instanceof FplRequestError) {
    if (error.status === 401 || error.status === 403 || error.status === 429) return "fpl_refused";
    // A 200 that isn't JSON is FPL's "game is updating" page.
    if (error.status === 503 || error.status === 200) return "fpl_updating";
  }
  return "fpl_unavailable";
}

// FPL's own leagues hold everyone in a country or the whole game.
const isPrivate = (league: EntryLeague) => league.league_type !== "s";

export const cacheKeys = {
  entry: (entry: number) => `entry:${entry}`,
  standings: (league: number, page: number, gameweek: number) => `league:${league}:page:${page}:gw:${gameweek}`,
  history: (entry: number, gameweek: number) => `history:${entry}:gw:${gameweek}`,
  historyAt: (entry: number, gameweek: number, total: number) => `history:${entry}:gw:${gameweek}:total:${total}`,
  picks: (entry: number, gameweek: number) => `picks:${entry}:gw:${gameweek}`,
  seasonTeam: (entry: number, gameweek: number) => `season:${entry}:gw:${gameweek}`,
};

type StandingsRow = LeagueStandings["standings"]["results"][number];

/**
 * The rivals nearest a team in one page of the table, in table order. The team
 * itself may be missing from the page (its place moved since FPL gave us its
 * rank), so its place comes from that rank.
 */
export function nearestRivals(rows: readonly StandingsRow[], entry: number, rank: number, count = MAX_TEAMS - 1): StandingsRow[] {
  const place = rows.find((r) => r.entry === entry)?.rank_sort ?? rank;
  return rows
    .filter((r) => r.entry !== entry)
    .sort((a, b) => Math.abs(a.rank_sort - place) - Math.abs(b.rank_sort - place) || a.rank_sort - b.rank_sort)
    .slice(0, count)
    .sort((a, b) => a.rank_sort - b.rank_sort);
}

/** The vice-captain, for the armband the page passes on before FPL does (auto-subs.ts). */
const vice = ({ picks }: EntryPicks): { vice?: number } => {
  const found = picks.find((p) => p.is_vice_captain);
  return found ? { vice: found.element } : {};
};

const toTeam = (row: Pick<StandingsRow, "entry" | "entry_name" | "rank" | "total">, picks: EntryPicks): RivalTeam => ({
  entry: row.entry,
  team: row.entry_name,
  rank: row.rank,
  total: row.total,
  chip: picks.active_chip,
  cost: picks.entry_history.event_transfers_cost,
  picks: [...picks.picks].sort((a, b) => a.position - b.position).map((p) => [p.element, p.multiplier]),
  ...vice(picks),
  ...(picks.automatic_subs?.length ? { subs: picks.automatic_subs.map((s): [number, number] => [s.element_in, s.element_out]) } : {}),
  // Only after an automatic substitution or a captain who didn't play: otherwise the picks say it already.
  ...deadlineEleven(picks),
});

/** The eleven and captain named at the deadline, when what counted was different. */
function deadlineEleven(picks: EntryPicks): Pick<RivalTeam, "named"> {
  const xi = deadlineOrder(picks).slice(0, 11).map((p) => p.element);
  const captain = picks.picks.find((p) => p.is_captain)?.element ?? null;
  const counted = picks.picks.find((p) => p.multiplier >= 2)?.element ?? null;
  return (picks.automatic_subs ?? []).length === 0 && captain === counted ? {} : { named: { xi, captain } };
}

/** A season as the page needs it: earlier seasons and the money are dropped before it is kept. */
const toHistory = (entry: number, { current, chips }: EntryHistory): TeamHistoryFile => ({
  entry,
  weeks: current.map((w) => [w.event, w.points, w.event_transfers_cost, w.total_points, w.points_on_bench, w.event_transfers, w.overall_rank]),
  chips: chips.map((c) => [c.name, c.event]),
});

/** What a history comes to in a league that counts from gameweek `from`: the total its table should show. */
function leagueTotal({ weeks }: TeamHistoryFile, from: number): number {
  const TOTAL = 3;
  const before = weeks.filter(([gameweek]) => gameweek < from).at(-1)?.[TOTAL] ?? 0;
  return (weeks.at(-1)?.[TOTAL] ?? 0) - before;
}

/** A gameweek's team for the season review: in the order named at the deadline, with the multipliers that counted. */
const toSeasonTeam = (gameweek: number, picks: EntryPicks): SeasonTeam => [
  gameweek,
  picks.active_chip,
  deadlineOrder(picks).map((p) => [p.element, p.multiplier, p.is_captain ? 1 : p.is_vice_captain ? 2 : 0]),
];

/** The gameweek's record from the team itself, for when FPL's history didn't answer. */
const weekOfPicks = ({ entry_history: h }: EntryPicks): SeasonWeek => [
  h.event,
  h.points,
  h.event_transfers_cost,
  h.total_points,
  h.points_on_bench ?? null,
  h.event_transfers,
  h.overall_rank,
];

export function createHandlers(options: HandlerOptions) {
  const {
    client,
    cache = createCache(),
    limiter = createRateLimiter(),
    seasonCache = createCache({ maxEntries: 20_000 }),
    seasonLimiter = createRateLimiter(SEASON_LIMITS),
    timeoutMs = 25_000,
    log = () => {},
  } = options;

  const getEntry = async (id: number) => {
    try {
      return await cache.get(cacheKeys.entry(id), CACHE_TTL_MS, () => client.getEntry(id));
    } catch (error) {
      throw isNotFound(error) ? new ApiError("not_found") : error;
    }
  };

  /** A team's season, and the total its league's table showed when it was read (null when nobody asked about a table). */
  const getHistory = (id: number, gameweek: number, key = cacheKeys.history(id, gameweek), tableTotal: number | null = null) =>
    cache.get(key, HISTORY_TTL_MS, async () => ({ file: toHistory(id, await client.getEntryHistory(id)), tableTotal }));

  /**
   * A team's season for its league. One read before FPL settled the gameweek
   * can have points that are no longer right, and the page may already call
   * the gameweek final. The table, read every 10 minutes anyway, tells: a
   * season kept from before the team's total moved, and that doesn't come to
   * the new one, is read again. While the table stands still nothing more is
   * asked of FPL.
   */
  async function getLeagueHistory(id: number, gameweek: number, from: number, total: number | undefined): Promise<TeamHistoryFile> {
    const kept = await getHistory(id, gameweek, undefined, total);
    if (total === undefined || kept.tableTotal === total || leagueTotal(kept.file, from) === total) return kept.file;
    return (await getHistory(id, gameweek, cacheKeys.historyAt(id, gameweek, total), total)).file;
  }

  async function entry(idText: string | null | undefined): Promise<EntryAnswer> {
    const id = parseId(idText);
    if (id === null) throw new ApiError("bad_request");
    const found = await getEntry(id);
    const leagues = found.leagues.classic.filter(isPrivate);
    return {
      id: found.id,
      team: found.name,
      manager: `${found.player_first_name} ${found.player_last_name}`.trim(),
      leagues: leagues
        .map((l) => ({ id: l.id, name: l.name, size: l.rank_count ?? null, rank: l.entry_rank || null }))
        .sort((a, b) => (a.size ?? Infinity) - (b.size ?? Infinity) || a.name.localeCompare(b.name)),
      publicLeagues: found.leagues.classic.length - leagues.length,
    };
  }

  /** The visitor's league and the rivals nearest them in its table: two FPL requests (three near the end of a page of it), or none when they are cached. */
  async function findRivals(entryText: string | null | undefined, leagueText: string | null | undefined) {
    const entryId = parseId(entryText);
    const leagueId = parseId(leagueText);
    if (entryId === null || leagueId === null) throw new ApiError("bad_request");

    const me = await getEntry(entryId);
    const league = me.leagues.classic.find((l) => l.id === leagueId);
    if (!league) throw new ApiError("not_in_league");
    if (!isPrivate(league)) throw new ApiError("public_league");
    const gameweek = me.current_event;
    if (gameweek === null) throw new ApiError("no_team_yet");
    if (!league.entry_rank) throw new ApiError("no_table");

    // One page of the table: the one the visitor is on, however big the league is.
    const page = Math.ceil(league.entry_rank / STANDINGS_PAGE_SIZE);
    const getPage = (n: number) => cache.get(cacheKeys.standings(leagueId, n, gameweek), CACHE_TTL_MS, () => client.getLeagueStandings(leagueId, n));
    const table = await getPage(page);
    // The nearest rivals can be over the page's edge: 51st's are 32nd to 50th too.
    const place = (league.entry_rank - 1) % STANDINGS_PAGE_SIZE;
    const reach = MAX_TEAMS - 1;
    const beside =
      place < reach && page > 1 ? page - 1 : STANDINGS_PAGE_SIZE - 1 - place < reach && table.standings.has_next ? page + 1 : null;
    const rows = [...table.standings.results, ...(beside === null ? [] : (await getPage(beside)).standings.results)];
    const nearest = nearestRivals(rows, entryId, league.entry_rank);
    if (nearest.length === 0) throw new ApiError("no_rivals");
    return { entryId, leagueId, me, league, rank: league.entry_rank, gameweek, table, rows, nearest };
  }

  async function rivals(entryText: string | null | undefined, leagueText: string | null | undefined): Promise<RivalsAnswer> {
    const { entryId, leagueId, me, league, rank, gameweek, rows, nearest } = await findRivals(entryText, leagueText);
    const getPicks = (id: number) => cache.get(cacheKeys.picks(id, gameweek), CACHE_TTL_MS, () => client.getEntryPicks(id, gameweek));
    // The visitor's first: without their team there is nothing to compare.
    let mine: EntryPicks;
    try {
      mine = await getPicks(entryId);
    } catch (error) {
      throw isNotFound(error) ? noPicks(gameweek) : error;
    }
    const results = await Promise.allSettled(nearest.map(async (row) => toTeam(row, await getPicks(row.entry))));
    const teams = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    if (teams.length === 0) {
      const failure = results.find((r) => r.status === "rejected" && !isNotFound(r.reason));
      throw failure?.status === "rejected" ? failure.reason : new ApiError("no_rivals");
    }

    const myRow = rows.find((r) => r.entry === entryId) ?? {
      entry: entryId,
      entry_name: me.name,
      rank,
      total: mine.entry_history.total_points,
    };
    return {
      gameweek,
      league: { id: leagueId, name: league.name, size: league.rank_count ?? null },
      you: toTeam(myRow, mine),
      rivals: teams,
      missing: nearest.length - teams.length,
    };
  }

  /**
   * The season of each team `rivals` compares, one FPL request a team. The
   * page asks for it after the comparison is on screen. A team FPL fails on,
   * or doesn't answer for in time, is left out and counted; its request goes
   * on, so trying again finds it in the cache.
   */
  async function leagueHistory(entryText: string | null | undefined, leagueText: string | null | undefined): Promise<LeagueHistoryAnswer> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new ApiError("fpl_unavailable")), timeoutMs * HISTORY_SHARE);
    });
    // Not waited for until the rivals are known, so a rejection before then isn't an unhandled one.
    late.catch(() => {});
    try {
      const { entryId, gameweek, table, rows, nearest } = await findRivals(entryText, leagueText);
      const from = table.league.start_event ?? 1;
      const totals = new Map(rows.map((r) => [r.entry, r.total]));
      const ids = [entryId, ...nearest.map((r) => r.entry)];
      const results = await Promise.allSettled(
        ids.map((id) => Promise.race([getLeagueHistory(id, gameweek, from, totals.get(id)), late])),
      );
      const teams = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
      const failure = results.find((r) => r.status === "rejected");
      if (teams.length === 0 && failure) throw isNotFound(failure.reason) ? new ApiError("fpl_unavailable") : failure.reason;
      return { gameweek, from, teams, missing: ids.length - teams.length };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * A team for the squad planner. Two FPL requests (the team, then its newest
   * gameweek's picks), sharing rival analysis's cache; a third only when that
   * gameweek was a Free Hit, whose squad FPL has since undone. One more for
   * the chips the team has played (its history), which the chip planner
   * reads: if that one fails the team is still answered, without them.
   */
  async function team(idText: string | null | undefined): Promise<TeamAnswer> {
    const id = parseId(idText);
    if (id === null) throw new ApiError("bad_request");
    const found = await getEntry(id);
    const gameweek = found.current_event;
    if (gameweek === null) throw new ApiError("no_team_yet");
    const getPicks = async (gw: number) => {
      try {
        return await cache.get(cacheKeys.picks(id, gw), CACHE_TTL_MS, () => client.getEntryPicks(id, gw));
      } catch (error) {
        throw isNotFound(error) ? noPicks(gw) : error;
      }
    };
    // The same cached request as the league's history (leagueHistory), so a team asked for by both is read once.
    const getChips = async (): Promise<Pick<TeamAnswer, "chips">> => {
      try {
        return { chips: (await getHistory(id, gameweek)).file.chips };
      } catch (error) {
        log(`chips left out: ${errorCode(error)}`);
        return {};
      }
    };
    // Asked for beside the picks, so the answer takes no longer. It never rejects.
    const chips = getChips();
    const latest = await getPicks(gameweek);
    if (!isFreeHit(latest)) return { ...teamAnswer(found, gameweek, latest), ...(await chips) };
    // A Free Hit in the team's first gameweek has no squad before it to go back to.
    if (gameweek <= 1) throw new ApiError("no_team_yet");
    return { ...teamAnswer(found, gameweek, latest, await getPicks(gameweek - 1)), ...(await chips) };
  }

  /**
   * A team's whole season for the season review: the team, its history, and
   * its picks in every gameweek it has played, so 2 + one a gameweek (19 at
   * Gameweek 17, 40 at the end). A finished gameweek's team is kept for a
   * week, so a second look costs 3 at most. The history decides which
   * gameweeks to ask for; without it, every one since the team started, and
   * the record comes from the teams themselves. A gameweek FPL fails on, or
   * doesn't answer for in time, is left out and counted; its request goes on,
   * so trying again finds it in the cache.
   */
  async function season(idText: string | null | undefined): Promise<SeasonAnswer> {
    const id = parseId(idText);
    if (id === null) throw new ApiError("bad_request");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new ApiError("fpl_unavailable")), timeoutMs * HISTORY_SHARE);
    });
    late.catch(() => {});
    try {
      const found = await getEntry(id);
      const gameweek = found.current_event;
      if (gameweek === null) throw new ApiError("no_team_yet");
      // The newest gameweek can still change (points, substitutions), and rival analysis and the import ask for it too.
      const newest = () => cache.get(cacheKeys.picks(id, gameweek), CACHE_TTL_MS, () => client.getEntryPicks(id, gameweek));
      const history = await Promise.race([getHistory(id, gameweek).then((kept) => kept.file), late])
        .then(async (kept) => {
          // Kept for an hour, it can be from before FPL settled the gameweek; the picks, kept 10 minutes, tell (as the table does in getLeagueHistory).
          const total = await Promise.race([newest(), late]).then((picks) => picks.entry_history.total_points, () => undefined);
          return Promise.race([getLeagueHistory(id, gameweek, 1, total), late]).catch(() => kept);
        })
        .catch((error) => {
          log(`season history left out: ${errorCode(error)}`);
          return null;
        });
      const first = Math.max(1, found.started_event ?? 1);
      const asked = history
        ? history.weeks.map((w) => w[0]).filter((gw) => gw >= 1 && gw <= gameweek)
        : Array.from({ length: Math.max(0, gameweek - first + 1) }, (_, i) => first + i);
      const read = async (gw: number): Promise<{ team: SeasonTeam; week: SeasonWeek }> => {
        const pack = (picks: EntryPicks) => ({ team: toSeasonTeam(gw, picks), week: weekOfPicks(picks) });
        if (gw >= gameweek) return pack(await newest());
        return seasonCache.get(cacheKeys.seasonTeam(id, gw), SEASON_TTL_MS, async () => pack(await client.getEntryPicks(id, gw)));
      };
      const results = await Promise.allSettled(asked.map((gw) => Promise.race([read(gw), late])));
      const teams = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
      if (!history && teams.length === 0) {
        const failure = results.find((r) => r.status === "rejected" && !isNotFound(r.reason));
        throw failure?.status === "rejected" ? failure.reason : noPicks(gameweek);
      }
      return {
        id: found.id,
        team: found.name,
        season: seasonOfJoined(found.joined_time),
        gameweek,
        // The history's rows have no bench figure missing; the teams' own may, in an answer without it.
        weeks: history ? history.weeks.map(([gw, points, cost, total, bench, transfers, rank]): SeasonWeek => [gw, points, cost, total, bench, transfers, rank]) : teams.map((t) => t.week),
        chips: history ? history.chips : teams.flatMap(({ team: [gw, chip] }) => (chip ? [[chip, gw] as [string, number]] : [])),
        teams: teams.map((t) => t.team),
        // For a while after a deadline FPL has the gameweek but not its teams: nothing is missing then.
        missing: results.filter((r, i) => r.status === "rejected" && !(asked[i] === gameweek && isNotFound(r.reason))).length,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Runs one endpoint behind the rate limit and the time limit, and turns a failure into an answer. */
  async function answer(caller: string, ids: readonly (string | null | undefined)[], run: () => Promise<unknown>, share: RateLimiter = limiter): Promise<Answer> {
    const headers = { "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff" };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // Before the limit: a request that can't reach FPL mustn't use up anyone's share.
      if (ids.some((id) => parseId(id) === null)) throw new ApiError("bad_request");
      if (!share.allow(caller)) throw new ApiError("rate_limited");
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ApiError("fpl_unavailable")), timeoutMs);
      });
      const body = await Promise.race([run(), late]);
      // An answer with teams missing may be complete a moment later.
      const complete = (body as { missing?: number }).missing ? "no-store" : `public, max-age=${MAX_AGE_SECONDS}`;
      return { status: 200, headers: { ...headers, "Cache-Control": complete }, body };
    } catch (error) {
      const code = errorCode(error);
      if (!(error instanceof ApiError)) log(`${code}: ${error instanceof Error ? error.message : "unknown error"}`);
      return {
        status: STATUS[code] ?? 422,
        headers: { ...headers, "Cache-Control": "no-store", ...(code === "rate_limited" ? { "Retry-After": "60" } : {}) },
        body: { error: code },
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    entry: (caller: string, id: string | null | undefined) => answer(caller, [id], () => entry(id)),
    team: (caller: string, id: string | null | undefined) => answer(caller, [id], () => team(id)),
    season: (caller: string, id: string | null | undefined) => answer(caller, [id], () => season(id), seasonLimiter),
    rivals: (caller: string, entryId: string | null | undefined, league: string | null | undefined) =>
      answer(caller, [entryId, league], () => rivals(entryId, league)),
    leagueHistory: (caller: string, entryId: string | null | undefined, league: string | null | undefined) =>
      answer(caller, [entryId, league], () => leagueHistory(entryId, league)),
  };
}
