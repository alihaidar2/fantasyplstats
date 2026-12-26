// The Mini-league hub's live table and "who to cheer for": the visitor's
// league re-ranked as the gameweek's points come in, and what a goal, an
// assist or a clean sheet from each player still to play does to the visitor
// against the league. Pure and framework-free.
//
// One rule each, all reused: points are liveTeams' (rivals.ts) on
// projectedPoints (live.ts), teams are projectTeam's (auto-subs.ts), totals
// before the gameweek are titleRace's (league-history.ts), and what an event
// is worth is the projections' scoring constants.

import { projectTeam, type GameweekFacts, type ProjectedArmband, type ProjectedSub } from "./auto-subs";
import { titleRace, type TeamHistory } from "./league-history";
import { ASSIST_POINTS, CLEAN_SHEET_POINTS, GOAL_POINTS } from "./projections/constants";
import { liveTeams, type RivalsAnswer, type RivalTeam } from "./rivals";
import type { PositionId } from "./tools";

// ─── The live table ─────────────────────────────────────────────────────────

export interface LiveRow {
  entry: number;
  team: string;
  yours: boolean;
  chip: string | null;
  /** This gameweek's points so far, after the transfer cost. */
  points: number;
  cost: number;
  /** The league total before this gameweek; null when the team's season couldn't be read. */
  before: number | null;
  /** `before` plus `points`. */
  total: number | null;
  /** Place among the teams with a total, by it; level teams share one. Null without a total. */
  place: number | null;
  /** The place before the gameweek, the same way. */
  was: number | null;
  /** Places gained (positive) or lost since the gameweek began. */
  moved: number | null;
  /** Who has the armband after any projection, his points before they are multiplied, and by how much they are. */
  captain: { id: number; points: number; times: number; vice: boolean } | null;
  /** Players whose points count and whose club is playing now, and those with a match still to come or in play. */
  playing: number;
  left: number;
  subs: ProjectedSub[];
  armband: ProjectedArmband | null;
  /** FPL's own substitutions are counted, so none are projected. */
  fpl: boolean;
}

export interface LiveLeague {
  /** By total where there is one, then the teams without, by this gameweek's points. */
  rows: LiveRow[];
  /** False when no team's season was read: the order is this gameweek's points alone. */
  totals: boolean;
  /** Teams with no total. */
  unread: number;
}

export interface LeagueSeasons {
  teams: readonly { history: TeamHistory }[];
  /** The league's first scoring gameweek. */
  from: number;
}

/** Each team as FPL is expected to count it, the visitor's first. */
export function projectLeague({ you, rivals }: Pick<RivalsAnswer, "you" | "rivals">, facts: Pick<GameweekFacts, "state">, position: (id: number) => PositionId | undefined) {
  return [you, ...rivals].map((team) => ({ team, projection: projectTeam(team, facts.state, position) }));
}

const placeIn = (values: readonly number[], value: number) => 1 + values.filter((v) => v > value).length;

/**
 * The league as it stands with this gameweek's points so far. `points` is
 * each player's projected points (projectedPoints in live.ts). A team starts
 * from its league total before this gameweek, from its history, and never
 * from FPL's current total, which may already have some of these points in it.
 */
export function liveLeague(
  answer: Pick<RivalsAnswer, "you" | "rivals" | "gameweek">,
  points: ReadonlyMap<number, number>,
  facts: GameweekFacts,
  position: (id: number) => PositionId | undefined,
  seasons: LeagueSeasons | null,
): LiveLeague {
  const projected = projectLeague(answer, facts, position);
  const as = (team: RivalTeam, i: number): RivalTeam => ({ ...team, picks: projected[i].projection.picks });
  const scored = liveTeams({ you: as(answer.you, 0), rivals: answer.rivals.map((r, i) => as(r, i + 1)) }, points);

  const histories = seasons?.teams.map((t) => t.history) ?? [];
  const race = seasons ? titleRace(histories, seasons.from, answer.gameweek - 1) : null;
  const known = new Set(histories.map((h) => h.entry));
  /** A team in its first gameweek, or a league in its first, starts from nothing. */
  const before = (entry: number) => (known.has(entry) ? (race!.lines.get(entry)?.findLast((p) => p !== null)?.total ?? 0) : null);

  const rows = scored.map((s) => {
    const { team, projection } = projected.find((p) => p.team.entry === s.entry && (p.team === answer.you) === s.yours)!;
    const counted = projection.picks.filter(([, m]) => m > 0);
    const start = before(s.entry);
    return {
      entry: s.entry,
      team: s.team,
      yours: s.yours,
      chip: team.chip,
      points: s.points,
      cost: s.cost,
      before: start,
      total: start === null ? null : start + s.points,
      captain: s.captain && { ...s.captain, times: projection.picks.find(([id]) => id === s.captain!.id)?.[1] ?? 2, vice: s.captain.id === team.vice },
      playing: counted.filter(([id]) => facts.playing(id)).length,
      left: counted.filter(([id]) => facts.left(id)).length,
      subs: projection.subs,
      armband: projection.armband,
      fpl: projection.fpl,
    };
  });
  const totals = rows.flatMap((r) => (r.total === null ? [] : [r.total]));
  const starts = rows.flatMap((r) => (r.before === null ? [] : [r.before]));
  const gameweek = rows.map((r) => r.points);
  const ranked = rows.map((r): LiveRow => {
    if (r.total === null || r.before === null) return { ...r, place: totals.length ? null : placeIn(gameweek, r.points), was: null, moved: null };
    const place = placeIn(totals, r.total);
    const was = placeIn(starts, r.before);
    return { ...r, place, was, moved: was - place };
  });
  const order = (r: LiveRow) => (r.total === null && totals.length ? Infinity : r.place!);
  return {
    rows: ranked.sort((a, b) => order(a) - order(b) || (a.total === null ? b.points - a.points : 0) || Number(b.yours) - Number(a.yours) || b.points - a.points || a.entry - b.entry),
    totals: totals.length > 0,
    unread: rows.length - totals.length,
  };
}

// ─── Who to cheer for ───────────────────────────────────────────────────────

export type CheerEvent = "goal" | "assist" | "cleanSheet";

/** What each event is worth, by position: the site's scoring rules. */
export const EVENT_POINTS: Readonly<Record<CheerEvent, Readonly<Record<PositionId, number>>>> = {
  goal: GOAL_POINTS,
  assist: { 1: ASSIST_POINTS, 2: ASSIST_POINTS, 3: ASSIST_POINTS, 4: ASSIST_POINTS },
  cleanSheet: CLEAN_SHEET_POINTS,
};

/** The event a player is listed by: a clean sheet at the back, a goal further forward. */
export const headlineEvent = (position: PositionId): CheerEvent => (position <= 2 ? "cleanSheet" : "goal");

export interface Swing {
  entry: number;
  team: string;
  /** What the event moves the gap to this rival by: positive is in the visitor's favour. */
  points: number;
}

export interface CheerPlayer {
  id: number;
  position: PositionId;
  /** His club is playing now. */
  playing: boolean;
  /** How many times his points count for the visitor: 0 when they don't. */
  yours: number;
  event: CheerEvent;
  /** One per rival, in table order, for `event`. */
  swings: Swing[];
  /** The swings added up. */
  total: number;
}

export interface Cheer {
  /** Players whose points help the visitor most against the league, biggest first. */
  cheer: CheerPlayer[];
  /** Players whose points hurt most, worst first. */
  fear: CheerPlayer[];
  /** Players still to play that someone's points count for. */
  left: number;
}

/** What `event` from a player moves each gap by: the visitor's multiplier less the rival's, times the event's points. */
export function swingsFor(
  id: number,
  event: CheerEvent,
  position: PositionId,
  teams: readonly { team: Pick<RivalTeam, "entry" | "team">; projection: { picks: RivalTeam["picks"] } }[],
): Swing[] {
  const times = (picks: RivalTeam["picks"]) => picks.find(([pick]) => pick === id)?.[1] ?? 0;
  const [you, ...rivals] = teams;
  const mine = times(you.projection.picks);
  return rivals.map(({ team, projection }) => ({ entry: team.entry, team: team.team, points: (mine - times(projection.picks)) * EVENT_POINTS[event][position] }));
}

/**
 * The players still playing or to play who matter most to the visitor, each
 * way. It uses the teams as projected, so a substitute expected to come on
 * counts. It works before the first kick-off too: the picks are known from
 * the deadline.
 */
export function cheerFor(
  answer: Pick<RivalsAnswer, "you" | "rivals">,
  facts: GameweekFacts,
  position: (id: number) => PositionId | undefined,
  length = 3,
): Cheer {
  const teams = projectLeague(answer, facts, position);
  const ids = new Set(teams.flatMap(({ projection }) => projection.picks.filter(([, m]) => m > 0).map(([id]) => id)));
  const players = [...ids].flatMap((id): CheerPlayer[] => {
    const pos = position(id);
    if (pos === undefined || !facts.left(id)) return [];
    const event = headlineEvent(pos);
    const swings = swingsFor(id, event, pos, teams);
    return [
      {
        id,
        position: pos,
        playing: facts.playing(id),
        yours: teams[0].projection.picks.find(([pick]) => pick === id)?.[1] ?? 0,
        event,
        swings,
        total: swings.reduce((sum, s) => sum + s.points, 0),
      },
    ];
  });
  // A clean sheet that has already gone is nothing to cheer for.
  const possible = players.filter((p) => p.event !== "cleanSheet" || facts.cleanSheet(p.id));
  const by = (sign: number) => (a: CheerPlayer, b: CheerPlayer) => sign * (b.total - a.total) || Number(b.playing) - Number(a.playing) || a.id - b.id;
  return {
    cheer: possible.filter((p) => p.total > 0).sort(by(1)).slice(0, length),
    fear: possible.filter((p) => p.total < 0).sort(by(-1)).slice(0, length),
    left: players.length,
  };
}

const EVENT_WORDS: Record<CheerEvent, string> = { goal: "goal", assist: "assist", cleanSheet: "clean sheet" };

/** "a, b and c". */
const list = (parts: readonly string[]) => (parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

/** Rivals named at most in one group; more are counted. */
const NAMED = 2;

/**
 * One event in plain words: "A Haaland goal gains you 4 on Dave and costs you
 * nothing against Sam." Rivals moved by the same amount are named when there
 * are one or two, and counted otherwise.
 */
export function swingWords(name: string, event: CheerEvent, swings: readonly Swing[]): string {
  const groups = (keep: (s: Swing) => boolean) => {
    const sizes = [...new Set(swings.filter(keep).map((s) => Math.abs(s.points)))].sort((a, b) => b - a);
    return sizes.map((size) => ({ size, teams: swings.filter((s) => keep(s) && Math.abs(s.points) === size).map((s) => s.team) }));
  };
  let counted = false;
  const who = (teams: readonly string[]) => {
    if (teams.length <= NAMED) return list(teams);
    const words = `${teams.length} ${counted ? "more" : "rivals"}`;
    counted = true;
    return words;
  };
  const gains = groups((s) => s.points > 0);
  const costs = groups((s) => s.points < 0);
  const level = swings.filter((s) => s.points === 0).map((s) => s.team);
  const subject = `${/^[aeiouøöéáóúíåæ]/i.test(name) ? "An" : "A"} ${name} ${EVENT_WORDS[event]}`;
  if (gains.length === 0 && costs.length === 0) return `${subject} changes nothing for you.`;
  const gained = gains.length ? `gains you ${list(gains.map((g) => `${g.size} on ${who(g.teams)}`))}` : null;
  const cost = costs.length ? `costs you ${list(costs.map((g) => `${g.size} against ${who(g.teams)}`))}` : null;
  const rest =
    level.length === 0
      ? null
      : level.length > NAMED
        ? `changes nothing against the other ${level.length}`
        : gained && !cost
          ? `costs you nothing against ${list(level)}`
          : cost && !gained
            ? `gains you nothing on ${list(level)}`
            : `changes nothing against ${list(level)}`;
  return `${subject} ${list([gained, cost, rest].filter((p): p is string => p !== null))}.`;
}
