// The example the Mini-league hub shows before a team id is entered: real
// players in a made-up league. It has the API's own two answers, so the page
// draws it with the same parts as a real league. Squads are picked from FPL's
// ownership figures, so they are players people own this week; the teams'
// points are invented around each gameweek's real average. The same data
// always makes the same example.

import { settledGameweeks } from "./fpl/accessors";
import type { Bootstrap, Fixture } from "./fpl/schemas";
import { seasonOfKickoffs } from "./season";
import { LIVE_FEED_VERSION, type FeedPlayer, type LiveFeed } from "./stats/live-feed";
import type { Snapshot } from "./fpl/snapshot-schema";
import type { LeagueHistoryAnswer, WeekTuple } from "./stats/league-history";
import { hubPlayers, type HubPlayer } from "./stats/players-hub";
import type { RivalPick, RivalsAnswer, RivalTeam } from "./stats/rivals";
import { MAX_PER_CLUB, POSITION_RULES, type PositionId } from "./stats/tools";

/** How many made-up rivals the example has. */
export const EXAMPLE_RIVALS = 6;

const NAMES = ["Example Rovers", "Example Albion", "Example City", "Example Athletic", "Example Wanderers", "Example Town"];
/** The visitor's place in the made-up league: in the middle, so there is someone to chase and someone chasing. */
const YOUR_PLACE = 3;
/** The starting formation: 1-4-4-2. */
const STARTING: Record<PositionId, number> = { 1: 1, 2: 4, 3: 4, 4: 2 };
/** How many of the most-owned players of a position the squads are picked from, for each place in the squad. */
const POOL = 2.2;

export interface ExamplePlayer {
  id: number;
  code: number;
  name: string;
  team: string;
  position: PositionId;
  /** FPL's id for his club, which the live feed's matches use. */
  teamId: number;
  /** The site's expected points for the next gameweek, when there are any. */
  xp?: number;
}

export interface RivalExample {
  answer: RivalsAnswer;
  history: LeagueHistoryAnswer;
  /** Every player in the made-up squads. */
  players: ExamplePlayer[];
  /** The gameweek the players' expected points are for. */
  next: number | null;
  /** The squads' real points in the example's gameweek, [player id, points]: its teams' last scores add up from them. */
  points?: [id: number, points: number][];
  /**
   * The gameweek half played, with made-up points, in the live feed's own
   * format: about half of its matches are over, one is in play and the rest
   * are to come. Null without the gameweek's fixtures.
   */
  live: LiveFeed | null;
}

/** The minute the example's match in play has reached. */
const EXAMPLE_MINUTE = 63;

/**
 * A made-up gameweek in play for the example's teams. One starter and another
 * team's captain didn't play, so the example shows a projected substitution
 * and an armband passed on.
 */
function exampleLive(gameweek: number, fixtures: readonly Pick<Fixture, "id" | "event" | "kickoff_time" | "team_h" | "team_a">[], teams: readonly RivalTeam[], you: RivalTeam, clubOf: ReadonlyMap<number, number>, positionOf: ReadonlyMap<number, number>): LiveFeed | null {
  const matches = fixtures.filter((f) => f.event === gameweek && f.kickoff_time !== null).sort((a, b) => a.kickoff_time!.localeCompare(b.kickoff_time!) || a.id - b.id);
  if (matches.length < 3) return null;
  const captainOf = (team: RivalTeam) => team.picks.find(([, m]) => m >= 2)?.[0];
  // The match of a captain the visitor didn't choose is put among those that are over, so there is an armband to pass on.
  const other = captainOf(teams.find((t) => t !== you && captainOf(t) !== captainOf(you)) ?? you);
  const first = matches.findIndex((f) => other !== undefined && [f.team_h, f.team_a].includes(clubOf.get(other) ?? -1));
  if (first > 0) matches.unshift(...matches.splice(first, 1));
  const done = Math.ceil(matches.length / 2);
  /** 3 confirmed, 1 in play, 0 to come. */
  const stateOf = (i: number) => (i < done ? 3 : i === done ? 1 : 0);
  const matchOf = new Map<number, number>();
  matches.forEach((f, i) => {
    for (const club of [f.team_h, f.team_a]) if (!matchOf.has(club)) matchOf.set(club, i);
  });
  const over = (id: number) => {
    const match = matchOf.get(clubOf.get(id) ?? -1);
    return match !== undefined && stateOf(match) === 3;
  };
  const absent = new Set<number>();
  // A starter in the position of a substitute who has played, so the substitution is always legal: the visitor's, unless a Bench Boost leaves nobody to bring on.
  const subbed = [you, ...teams].find((t) => t.chip !== "bboost");
  const sub = subbed?.picks.slice(12).find(([id]) => over(id));
  const starter = sub && subbed!.picks.slice(1, 11).find(([id, m]) => m === 1 && id !== subbed!.vice && over(id) && positionOf.get(id) === positionOf.get(sub[0]));
  if (starter) absent.add(starter[0]);
  const leader = teams.find((t) => t !== subbed && over(captainOf(t) ?? -1) && captainOf(t) !== captainOf(subbed ?? you) && captainOf(t) !== sub?.[0]);
  if (leader) absent.add(captainOf(leader)!);

  const players = [...new Set(teams.flatMap((t) => t.picks.map(([id]) => id)))].sort((a, b) => a - b).flatMap((id): FeedPlayer[] => {
    const match = matchOf.get(clubOf.get(id) ?? -1);
    if (match === undefined || stateOf(match) === 0 || absent.has(id)) return [];
    const random = numbers(id + 97);
    const live = stateOf(match) === 1;
    // Two for playing, and now and then a goal, an assist or a clean sheet on top.
    const points = (live ? 1 : 2) + (random() > 0.6 ? Math.round(random() * random() * 12) : 0);
    return [[id, points, live ? EXAMPLE_MINUTE : 90, 0, 0, 0, 0, 0, match]];
  });
  return {
    v: LIVE_FEED_VERSION,
    season: seasonOfKickoffs(matches) ?? "",
    gameweek,
    fetchedAt: 0,
    sentAt: 0,
    fixtures: matches.map((f, i) => [f.id, Date.parse(f.kickoff_time!) / 1000, stateOf(i), stateOf(i) === 3 ? 90 : stateOf(i) === 1 ? EXAMPLE_MINUTE : 0, f.team_h, f.team_a, stateOf(i) ? 1 : null, stateOf(i) ? 1 : null, []]),
    players,
    days: [],
  };
}


/** Numbers from 0 to 1 that look random and are always the same for a seed. */
function numbers(seed: number) {
  let state = (seed * 2654435761) >>> 0;
  return () => {
    state = (Math.imul(state ^ (state >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
    return ((state ^ (state >>> 13)) >>> 0) / 2 ** 32;
  };
}

/** Fifteen players within FPL's squad rules, or null when the pool is too small. Prices aren't checked. */
function squadOf(pools: ReadonlyMap<PositionId, HubPlayer[]>, random: () => number): { starters: HubPlayer[]; bench: HubPlayer[] } | null {
  const clubs = new Map<string, number>();
  const starters: HubPlayer[] = [];
  const bench: HubPlayer[] = [];
  for (const { id, squad } of POSITION_RULES) {
    // The more owned a player is, the likelier he is to be picked.
    const ranked = pools
      .get(id)!
      .map((player, i) => ({ player, order: i + random() * squad * POOL }))
      .sort((a, b) => a.order - b.order);
    const chosen: HubPlayer[] = [];
    for (const { player } of ranked) {
      if (chosen.length === squad || (clubs.get(player.team) ?? 0) >= MAX_PER_CLUB) continue;
      chosen.push(player);
      clubs.set(player.team, (clubs.get(player.team) ?? 0) + 1);
    }
    if (chosen.length < squad) return null;
    chosen.sort((a, b) => b.ownership - a.ownership || a.id - b.id);
    starters.push(...chosen.slice(0, STARTING[id]));
    bench.push(...chosen.slice(STARTING[id]));
  }
  return { starters, bench };
}

/** What each player with a match in a gameweek scored in it, by id: empty when the build has no players' histories. */
export function gameweekScores(summaries: Snapshot["summaries"], gameweek: number): Map<number, number> {
  return new Map(
    Object.entries(summaries).flatMap(([id, { history }]) => {
      const matches = history.filter((h) => h.round === gameweek);
      return matches.length > 0 ? [[Number(id), matches.reduce((sum, h) => sum + h.total_points, 0)] as const] : [];
    }),
  );
}

/**
 * Null until a gameweek has settled, and when too few players are owned to
 * pick squads from. `expected` is each player's expected points for the next
 * gameweek, by id (playerExpected in projection-pages.ts). `scored` is each
 * player's real points in the last settled gameweek, by id: with it, that
 * gameweek's team scores are the sum of their players', so the recap's
 * captains fit them; without it they are invented like the rest.
 */
export function buildRivalExample(
  bootstrap: Pick<Bootstrap, "events" | "elements" | "teams" | "element_types">,
  expected: ReadonlyMap<number, readonly [gameweek: number, points: number, ...rest: unknown[]]> = new Map(),
  scored: ReadonlyMap<number, number> = new Map(),
  fixtures: readonly Pick<Fixture, "id" | "event" | "kickoff_time" | "team_h" | "team_a">[] = [],
): RivalExample | null {
  const gameweek = settledGameweeks(bootstrap.events).at(-1);
  if (gameweek === undefined) return null;
  const averages = new Map(bootstrap.events.map((e) => [e.id, e.average_entry_score ?? 50]));
  const toPlayer = hubPlayers(bootstrap);
  const owned = bootstrap.elements.filter((e) => e.status === "a" && Number(e.selected_by_percent) > 0);
  const pools = new Map(
    POSITION_RULES.map(({ id, squad }) => [
      id,
      owned
        .filter((e) => e.element_type === id)
        .sort((a, b) => Number(b.selected_by_percent) - Number(a.selected_by_percent) || a.id - b.id)
        .slice(0, Math.ceil(squad * (POOL + 1)))
        .map(toPlayer),
    ]),
  );

  const made = Array.from({ length: EXAMPLE_RIVALS + 1 }, (_, i) => {
    const random = numbers(i + 1);
    const squad = squadOf(pools, random);
    // The chips played so far, a few gameweeks apart: team i has played i of them, up to three.
    const chips = (["wildcard", "bboost", "3xc"] as const).slice(0, i % 4).map((name, c): [string, number] => [name, 2 + c * 4 + (i % 3)]);
    const chip = chips.find(([, at]) => at === gameweek)?.[0] ?? null;
    // Every third team goes its own way with the armband, which goes to an outfield player.
    const byOwnership = squad ? squad.starters.filter((p) => p.positionId !== 1).sort((a, b) => b.ownership - a.ownership || a.id - b.id) : [];
    const captain = byOwnership[i % 3 === 0 ? 1 : 0]?.id;
    const vice = byOwnership[i % 3 === 0 ? 0 : 1]?.id;
    const times = (p: HubPlayer): number => (p.id === captain ? (chip === "3xc" ? 3 : 2) : 1);
    const picks = squad ? [...squad.starters.map((p): RivalPick => [p.id, times(p)]), ...squad.bench.map((p): RivalPick => [p.id, chip === "bboost" ? 1 : 0])] : [];
    const real = (of: (multiplier: number) => number) => picks.reduce((sum, [id, multiplier]) => sum + (scored.get(id) ?? 0) * of(multiplier), 0);
    let total = 0;
    const weeks = Array.from({ length: gameweek }, (_, w): WeekTuple => {
      const gw = w + 1;
      // Most gameweeks land within 15 points or so of the average, a few much higher.
      const invented = Math.max(18, Math.round((averages.get(gw) || 50) + 4 + (random() + random() - 1) * 26 + (random() > 0.92 ? 16 : 0)));
      const cost = gw > 1 && random() > 0.86 ? 4 : 0;
      const boosted = chips.some(([name, at]) => name === "bboost" && at === gw);
      const benched = boosted ? 0 : Math.round(random() * random() * 26);
      const played = gw === gameweek && scored.size > 0;
      const points = played ? real((multiplier) => multiplier) : invented;
      total += points - cost;
      return [gw, points, cost, total, played ? real((multiplier) => (multiplier === 0 ? 1 : 0)) : benched, gw === 1 ? 0 : 1 + cost / 4, null];
    });
    return { squad, chip, picks, vice, weeks, total, chips: chips.filter(([, at]) => at <= gameweek) };
  });
  if (made.some((t) => t.squad === null)) return null;

  const ranked = [...made].sort((a, b) => b.total - a.total);
  let name = 0;
  const teams = ranked.map((team, i): RivalTeam => ({
    entry: i + 1,
    team: i + 1 === YOUR_PLACE ? "Your team" : NAMES[name++],
    rank: 1 + ranked.filter((t) => t.total > team.total).length,
    total: team.total,
    chip: team.chip,
    cost: team.weeks[gameweek - 1][2],
    picks: team.picks,
    ...(team.vice === undefined ? {} : { vice: team.vice }),
  }));

  const you = teams[YOUR_PLACE - 1];
  const used = new Set(teams.flatMap((t) => t.picks.map(([id]) => id)));
  const next = expected.values().next().value?.[0] ?? null;
  const pooled = [...pools.values()].flat();
  return {
    answer: { gameweek, league: { id: 1, name: "Example league", size: teams.length }, you, rivals: teams.filter((t) => t !== you), missing: 0 },
    history: { gameweek, from: 1, teams: ranked.map((t, i) => ({ entry: i + 1, weeks: t.weeks, chips: t.chips })), missing: 0 },
    players: [...pools.values()]
      .flat()
      .filter((p) => used.has(p.id))
      .map((p) => ({ id: p.id, code: p.code, name: p.name, team: p.team, position: p.positionId as PositionId, teamId: p.teamId, ...(next === null ? {} : { xp: expected.get(p.id)?.[1] ?? 0 }) })),
    next,
    live: exampleLive(gameweek, fixtures, teams, you, new Map(pooled.map((p) => [p.id, p.teamId])), new Map(pooled.map((p) => [p.id, p.positionId]))),
    ...(scored.size > 0 ? { points: [...used].map((id): [number, number] => [id, scored.get(id) ?? 0]) } : {}),
  };
}
