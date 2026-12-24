// The build's side of "Your season" (/tools/season/): the file of every
// player's points by gameweek that the page reads in the browser, the tracked
// managers' figures it is compared with, and the made-up season shown before a
// team id is entered. Relative imports, not `@/`, so the Vitest tests can
// import it.

import type { ManagerTeams } from "./creators/teams";
import type { Snapshot } from "./fpl/snapshot-schema";
import { seasonOf } from "./recap/context";
import {
  buildSeasonReview,
  seasonBenchmark,
  seasonContext,
  type SeasonAnswer,
  type SeasonBenchmark,
  type SeasonData,
  type SeasonPick,
  type SeasonPlayer,
  type SeasonReview,
  type SeasonTeam,
  type SeasonWeek,
} from "./stats/season-review";
import { MAX_PER_CLUB, POSITION_RULES, TRANSFER_HIT, type PositionId } from "./stats/tools";

type SeasonSnapshot = Pick<Snapshot, "bootstrap" | "generatedAt" | "summaries">;

/** Every gameweek whose deadline had passed, and what each player scored in it (both matches of a double, 0 for a blank). */
export function buildSeasonData(snapshot: SeasonSnapshot): SeasonData {
  const built = Date.parse(snapshot.generatedAt);
  const events = snapshot.bootstrap.events.filter((e) => e.deadline_time !== null && Date.parse(e.deadline_time) <= built).sort((a, b) => a.id - b.id);
  const column = new Map(events.map((e, i) => [e.id, i]));
  const clubs = new Map(snapshot.bootstrap.teams.map((t) => [t.id, t.short_name]));
  return {
    season: seasonOf(snapshot),
    generatedAt: snapshot.generatedAt,
    gameweeks: events.map((e) => {
      const settled = e.finished && e.data_checked;
      return [e.id, settled ? 1 : 0, settled ? e.average_entry_score : null, e.most_captained];
    }),
    players: snapshot.bootstrap.elements.flatMap((e): SeasonPlayer[] => {
      const history = snapshot.summaries[e.id]?.history;
      // Without a history there are no points to count him with: the page then names him by his id.
      if (!history) return [];
      const points = events.map(() => 0);
      for (const h of history) {
        const at = column.get(h.round);
        if (at !== undefined) points[at] += h.total_points;
      }
      return [[e.id, e.code, e.web_name, clubs.get(e.team) ?? "", ...points]];
    }),
  };
}

// ─── The example ────────────────────────────────────────────────────────────

/** The made-up team's name. Its id, 0, is no team's. */
export const EXAMPLE_TEAM = "Example United";
/** How many of a position's most-owned players the bench's cheap ones are picked from. */
const BENCH_POOL = 18;
/** 1-4-4-2. */
const STARTING: Record<PositionId, number> = { 1: 1, 2: 4, 3: 4, 4: 2 };

/** Numbers from 0 to 1 that look random and are always the same for a seed. */
function numbers(seed: number) {
  let state = (seed * 2654435761) >>> 0;
  return () => {
    state = (Math.imul(state ^ (state >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
    return ((state ^ (state >>> 13)) >>> 0) / 2 ** 32;
  };
}

/**
 * A made-up season in the API's own format, so the page draws it with the
 * same parts as a real one: real players and their real points, but a squad,
 * captains, transfers, chips and ranks that nobody had. The squad starts as
 * the most-owned players that fit FPL's rules and changes a player most
 * weeks. The same data always makes the same example. Null before a gameweek
 * has settled, or when too few players have a history.
 */
export function buildSeasonExample(snapshot: SeasonSnapshot, data: SeasonData = buildSeasonData(snapshot)): SeasonAnswer | null {
  const context = seasonContext(data);
  if (context.settled.size === 0) return null;
  const known = new Set(data.players.map((p) => p[0]));
  const elements = snapshot.bootstrap.elements
    .filter((e) => known.has(e.id) && Number(e.selected_by_percent) > 0)
    .sort((a, b) => Number(b.selected_by_percent) - Number(a.selected_by_percent) || a.id - b.id);
  const byId = new Map(elements.map((e) => [e.id, e]));
  const minutes = (id: number, gameweek: number) =>
    (snapshot.summaries[id]?.history ?? []).filter((h) => h.round === gameweek).reduce((sum, h) => sum + h.minutes, 0);
  const points = (id: number, gameweek: number) => context.points(id, gameweek) ?? 0;

  // The squad: the most-owned of each position start, and the cheapest of the well-owned sit on the bench, three a club at most.
  const clubs = new Map<number, number>();
  const take = (pool: typeof elements, count: number) => {
    const chosen: number[] = [];
    for (const e of pool) {
      if (chosen.length === count) break;
      if (starters.includes(e.id) || (clubs.get(e.team) ?? 0) >= MAX_PER_CLUB) continue;
      clubs.set(e.team, (clubs.get(e.team) ?? 0) + 1);
      chosen.push(e.id);
    }
    return chosen;
  };
  const starters: number[] = [];
  const bench: number[] = [];
  for (const { id, squad } of POSITION_RULES) {
    const pool = elements.filter((e) => e.element_type === id);
    starters.push(...take(pool, STARTING[id]));
    bench.push(...take([...pool.slice(0, BENCH_POOL)].sort((a, b) => a.now_cost - b.now_cost || a.id - b.id), squad - STARTING[id]));
  }
  if (starters.length + bench.length !== 15) return null;
  let squad = [...starters, ...bench];
  const keep = new Set(elements.filter((e) => squad.indexOf(e.id) > 0 && squad.indexOf(e.id) < 11).slice(0, 3).map((e) => e.id));

  const random = numbers(data.gameweeks.length * 97 + 11);
  const last = context.latest;
  // Chips only when the season is old enough to have room for them.
  const tripleWeek = last >= 6 ? Math.round(last * 0.6) : 0;
  const boostWeek = last >= 8 ? Math.round(last * 0.35) : 0;
  const hitWeek = last >= 4 ? Math.round(last * 0.5) : 0;

  /** Sells one outfield player for the most-owned player of his position the squad doesn't have. */
  const transfer = () => {
    // Never one of the three most-owned: nobody sells those every other week.
    const sellable = squad.slice(1, 11).filter((id) => !keep.has(id));
    const out = byId.get(sellable[Math.floor(random() * sellable.length)]);
    if (!out) return;
    const counts = new Map<number, number>();
    for (const id of squad) if (id !== out.id) counts.set(byId.get(id)!.team, (counts.get(byId.get(id)!.team) ?? 0) + 1);
    const options = elements.filter((e) => e.element_type === out.element_type && !squad.includes(e.id) && (counts.get(e.team) ?? 0) < MAX_PER_CLUB).slice(0, 3);
    const bought = options[Math.floor(random() * options.length)];
    if (bought) squad = squad.map((id) => (id === out.id ? bought.id : id));
  };

  const weeks: SeasonWeek[] = [];
  const teams: SeasonTeam[] = [];
  const chips: SeasonAnswer["chips"] = [];
  let total = 0;
  let over = 0;
  for (const [gameweek] of data.gameweeks) {
    let transfers = 0;
    if (gameweek > 1 && (gameweek === hitWeek || random() < 0.7)) {
      const before = squad;
      transfer();
      if (gameweek === hitWeek) for (let i = 0; i < 2; i++) transfer();
      transfers = squad.filter((id, i) => id !== before[i]).length;
    }
    const cost = gameweek === hitWeek ? Math.max(0, transfers - 1) * TRANSFER_HIT : 0;
    const chip = gameweek === tripleWeek ? "3xc" : gameweek === boostWeek ? "bboost" : null;

    // The captain is one of the eleven's three most-owned outfield players, and the next of them is the vice-captain.
    const stars = squad.slice(1, 11).sort((a, b) => elements.indexOf(byId.get(a)!) - elements.indexOf(byId.get(b)!));
    const roll = random();
    const captain = stars[roll < 0.6 ? 0 : roll < 0.85 ? 1 : 2];
    const vice = stars.find((id) => id !== captain)!;
    // As FPL does: the armband passes to the vice-captain when the captain doesn't play.
    const armband = minutes(captain, gameweek) > 0 || minutes(vice, gameweek) === 0 ? captain : vice;
    const picks = squad.map((id, i): SeasonPick => {
      const playing = i < 11 || chip === "bboost";
      return [id, !playing ? 0 : id === armband ? (chip === "3xc" ? 3 : 2) : 1, id === captain ? 1 : id === vice ? 2 : 0];
    });
    const score = picks.reduce((sum, [id, multiplier]) => sum + points(id, gameweek) * multiplier, 0);
    const benched = picks.reduce((sum, [id, multiplier]) => sum + (multiplier === 0 ? points(id, gameweek) : 0), 0);
    total += score - cost;
    over += score - cost - (context.averages.get(gameweek) ?? score - cost);
    // A rank that moves the way the points do: invented, like the team.
    const rank = Math.round(Math.min(9_000_000, Math.max(20_000, 2_400_000 - over * 14_000)));
    weeks.push([gameweek, score, cost, total, benched, transfers, rank]);
    teams.push([gameweek, chip, picks]);
    if (chip) chips.push([chip, gameweek]);
  }
  return { id: 0, team: EXAMPLE_TEAM, season: data.season, gameweek: last, weeks, chips, teams, missing: 0 };
}

// ─── The page ───────────────────────────────────────────────────────────────

export interface SeasonPage {
  season: string;
  /** The build's snapshot time: it keys the data file's request. */
  version: string;
  /** The tracked managers' figures; null when the build has no teams of theirs. */
  benchmark: SeasonBenchmark | null;
  /** The made-up season's review; null before the first settled gameweek. */
  example: SeasonReview | null;
}

export function buildSeasonPage(snapshot: SeasonSnapshot, managers: ManagerTeams | null): SeasonPage {
  const data = buildSeasonData(snapshot);
  const context = seasonContext(data);
  const benchmark = managers && seasonBenchmark(managers, context);
  const answer = buildSeasonExample(snapshot, data);
  const result = answer && buildSeasonReview(answer, context, benchmark);
  return { season: data.season, version: snapshot.generatedAt, benchmark, example: result?.ok ? result.review : null };
}
