// The Mini-league hub's live table and "who to cheer for": the visitor's
// league re-ranked as the gameweek's points come in, and what a goal from a
// player still to play, or a clean sheet for a club, does to the visitor
// against the league or one rival. Pure and framework-free.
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
import { ordinal } from "./words";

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
//
// Two kinds of line, each one thing that can happen in a match still open:
//
// - A goal from a midfielder or forward: his points for it, for every team he
//   counts for.
// - A clean sheet for a club: one event for its goalkeeper, its defenders and
//   its midfielders together, because they keep it or lose it together. It is
//   listed while no player's points have it yet, for the players who can still
//   reach the 60 minutes it takes. Once FPL has added it (from the 60th
//   minute) it is in the live table, and nothing here says what losing it
//   would cost: that depends on who is still on the pitch, which the feed
//   doesn't say.
//
// What a line moves each gap by is the visitor's multipliers less the
// rival's, on the teams as projected (projectTeam), times the event's points.
// test/cheer-brute.test.ts checks every line and every sentence by adding the
// event to a feed and reading the gaps off the live table before and after.

export type CheerEvent = "goal" | "assist" | "cleanSheet";

/** What each event is worth, by position: the site's scoring rules. */
export const EVENT_POINTS: Readonly<Record<CheerEvent, Readonly<Record<PositionId, number>>>> = {
  goal: GOAL_POINTS,
  assist: { 1: ASSIST_POINTS, 2: ASSIST_POINTS, 3: ASSIST_POINTS, 4: ASSIST_POINTS },
  cleanSheet: CLEAN_SHEET_POINTS,
};

export interface Swing {
  entry: number;
  team: string;
  /** What the event moves the gap to this rival by: positive is in the visitor's favour. */
  points: number;
}

/**
 * How a scorer counts for the visitor: not at all, once, with the armband
 * (his own, or passed to him as vice-captain), or three times.
 */
export type CheerRole = "none" | "yours" | "captain" | "vice" | "triple";

export interface CheerLine {
  /** Stable while the feed changes: "goal-<player>" or "sheet-<club>". */
  key: string;
  kind: "goal" | "cleanSheet";
  /** The scorer; or the club's players the clean sheet counts for in some team, the visitor's first, then by id. */
  players: number[];
  /** The players' club, by FPL's id; undefined for a scorer the page has no club for. */
  club: number | undefined;
  /** The club is playing now. */
  playing: boolean;
  /** A goal: how many times his points count for the visitor. A clean sheet: how many of `players` count for them. */
  yours: number;
  role: CheerRole;
  /** One per rival compared, in table order. */
  swings: Swing[];
  /** The swings added up. */
  total: number;
  /** The visitor's place in the live table as it stands and with this event on top; null when the table has no place for them. */
  place: { from: number; to: number } | null;
}

export interface Cheer {
  /** What helps the visitor most, biggest first. */
  cheer: CheerLine[];
  /** What hurts most, worst first. */
  fear: CheerLine[];
  /** Players still to play that someone's points count for. */
  left: number;
  /** The one rival looked at, when there is one and they are in the league. */
  against: { entry: number; team: string } | null;
}

type Projected = readonly { team: Pick<RivalTeam, "entry" | "team">; projection: { picks: RivalTeam["picks"] } }[];

/** What points shared out as `parts` move each gap by: for each rival, the visitor's multipliers less theirs, times the points. */
export function swingsOf(parts: readonly { id: number; points: number }[], teams: Projected): Swing[] {
  const worth = (picks: RivalTeam["picks"]) => parts.reduce((sum, part) => sum + (picks.find(([pick]) => pick === part.id)?.[1] ?? 0) * part.points, 0);
  const [you, ...rivals] = teams;
  const mine = worth(you.projection.picks);
  return rivals.map(({ team, projection }) => ({ entry: team.entry, team: team.team, points: mine - worth(projection.picks) }));
}

/** The visitor's place now and after the gaps move by `swings`: places are the live table's, among the teams with a total. */
function placeAfter(league: LiveLeague | null | undefined, swings: readonly Swing[]): CheerLine["place"] {
  const mine = league?.rows.find((r) => r.yours);
  if (!league || !mine || mine.total === null || mine.place === null || !league.totals) return null;
  const moved = new Map(swings.map((s) => [s.entry, s.points]));
  const ahead = league.rows.filter((r) => !r.yours && r.total !== null && r.total - mine.total! - (moved.get(r.entry) ?? 0) > 0).length;
  return { from: mine.place, to: 1 + ahead };
}

export interface CheerOptions {
  /** Lines listed each way. */
  length?: number;
  /** One rival to look at, by entry: the lines are ranked by the gap to them alone. Anyone not compared means the whole league. */
  against?: number | null;
  /** The live table of the same teams and feed, for the visitor's place. */
  league?: LiveLeague | null;
}

/**
 * Every line there is, in no order: also those that move nothing. It uses the
 * teams as projected, so a substitute expected to come on counts, and it works
 * before the first kick-off: the picks are known from the deadline. `club` is
 * a player's club by FPL's id.
 */
export function cheerLines(
  answer: Pick<RivalsAnswer, "you" | "rivals">,
  facts: GameweekFacts,
  position: (id: number) => PositionId | undefined,
  club: (id: number) => number | undefined,
  league?: LiveLeague | null,
): { lines: CheerLine[]; left: number } {
  const teams = projectLeague(answer, facts, position);
  const times = (id: number) => teams[0].projection.picks.find(([pick]) => pick === id)?.[1] ?? 0;
  const counted = [...new Set(teams.flatMap(({ projection }) => projection.picks.filter(([, m]) => m > 0).map(([id]) => id)))];
  const open = counted.flatMap((id) => {
    const pos = position(id);
    return pos === undefined || !facts.left(id) ? [] : [{ id, position: pos }];
  });
  const line = (rest: Pick<CheerLine, "key" | "kind" | "players" | "club" | "playing" | "yours" | "role">, parts: { id: number; points: number }[]): CheerLine => {
    const swings = swingsOf(parts, teams);
    return { ...rest, swings, total: swings.reduce((sum, s) => sum + s.points, 0), place: placeAfter(league, swings) };
  };

  const goals = open
    .filter((p) => p.position >= 3)
    .map((p) => {
      const mine = times(p.id);
      const role: CheerRole = mine >= 3 ? "triple" : mine === 2 ? (answer.you.vice === p.id ? "vice" : "captain") : mine === 1 ? "yours" : "none";
      return line({ key: `goal-${p.id}`, kind: "goal", players: [p.id], club: club(p.id), playing: facts.playing(p.id), yours: mine, role }, [{ id: p.id, points: EVENT_POINTS.goal[p.position] }]);
    });

  const keepers = open.filter((p) => EVENT_POINTS.cleanSheet[p.position] > 0 && club(p.id) !== undefined && facts.canKeep(p.id));
  const sheets = [...new Set(keepers.map((p) => club(p.id)!))].map((id) => {
    const players = keepers.filter((p) => club(p.id) === id).sort((a, b) => Number(times(b.id) > 0) - Number(times(a.id) > 0) || a.id - b.id);
    return line(
      {
        key: `sheet-${id}`,
        kind: "cleanSheet",
        players: players.map((p) => p.id),
        club: id,
        playing: players.some((p) => facts.playing(p.id)),
        yours: players.filter((p) => times(p.id) > 0).length,
        role: "none",
      },
      players.map((p) => ({ id: p.id, points: EVENT_POINTS.cleanSheet[p.position] })),
    );
  });
  return { lines: [...goals, ...sheets], left: open.length };
}

/**
 * The lines that matter most to the visitor, each way: against the whole
 * league (the gaps added up), or against one rival.
 */
export function cheerFor(
  answer: Pick<RivalsAnswer, "you" | "rivals">,
  facts: GameweekFacts,
  position: (id: number) => PositionId | undefined,
  club: (id: number) => number | undefined,
  { length = 3, against = null, league = null }: CheerOptions = {},
): Cheer {
  const { lines, left } = cheerLines(answer, facts, position, club, league);
  const rival = answer.rivals.find((r) => r.entry === against);
  const shown = rival
    ? lines.map((l) => {
        const swings = l.swings.filter((s) => s.entry === rival.entry);
        return { ...l, swings, total: swings.reduce((sum, s) => sum + s.points, 0) };
      })
    : lines;
  const by = (sign: number) => (a: CheerLine, b: CheerLine) => sign * (b.total - a.total) || Number(b.playing) - Number(a.playing) || a.key.localeCompare(b.key, "en", { numeric: true });
  return {
    cheer: shown.filter((l) => l.total > 0).sort(by(1)).slice(0, length),
    fear: shown.filter((l) => l.total < 0).sort(by(-1)).slice(0, length),
    left,
    against: rival ? { entry: rival.entry, team: rival.team } : null,
  };
}

// ─── In words ───────────────────────────────────────────────────────────────

/** "a, b and c". */
const list = (parts: readonly string[]) => (parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

/** Rivals named at most in one group; more are counted. */
const NAMED = 2;

/** What happens, as the start of a sentence: "A Haaland goal", "A clean sheet for ARS". `name` is the scorer's or the club's. */
export const cheerSubject = (kind: CheerLine["kind"], name: string) =>
  kind === "cleanSheet" ? `A clean sheet for ${name}` : `${/^[aeiouøöéáóúíåæ]/i.test(name) ? "An" : "A"} ${name} goal`;

/** Different amounts listed at most in one direction; more are given as a range. */
const LISTED = 2;

/**
 * One event in plain words: "A Haaland goal gains you 4 on Dave and costs you
 * nothing against Sam." Rivals moved by the same amount are named when there
 * are one or two, and counted otherwise. More than two different amounts one
 * way are given as their range: "costs you from 2 to 16 against 12 rivals,
 * most against Dave".
 */
export function swingWords(subject: string, swings: readonly Swing[]): string {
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
  const side = (found: ReturnType<typeof groups>, verb: string, towards: string) => {
    if (found.length === 0) return null;
    if (found.length <= LISTED) return `${verb} ${list(found.map((g) => `${g.size} ${towards} ${who(g.teams)}`))}`;
    const all = found.reduce((n, g) => n + g.teams.length, 0);
    const most = found[0].teams.length <= NAMED ? `, most ${towards} ${list(found[0].teams)}` : "";
    const words = `${verb} from ${found[found.length - 1].size} to ${found[0].size} ${towards} ${all} ${counted ? "more" : "rivals"}${most}`;
    counted = true;
    return words;
  };
  const gains = groups((s) => s.points > 0);
  const costs = groups((s) => s.points < 0);
  const level = swings.filter((s) => s.points === 0).map((s) => s.team);
  if (gains.length === 0 && costs.length === 0) return `${subject} changes nothing for you.`;
  const gained = side(gains, "gains you", "on");
  const cost = side(costs, "costs you", "against");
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
  const parts = [gained, cost, rest].filter((p): p is string => p !== null);
  // A part with a comma of its own is set off by semicolons.
  return `${subject} ${parts.some((p) => p.includes(", most ")) && parts.length > 1 ? parts.join("; ") : list(parts)}.`;
}

/**
 * The same in a few characters, for a picture: "+4 on Dave, −5 on 3 rivals". Rivals are named only when
 * all of them can be, and more than two different amounts one way are given as their range: "+2 to +8 on 9 rivals".
 */
export function swingBrief(swings: readonly Swing[], names = true): string {
  const moved = swings.filter((s) => s.points !== 0);
  if (moved.length === 0) return "no change";
  const signed = (n: number) => `${n > 0 ? "+" : "−"}${Math.abs(n)}`;
  const rivals = (n: number) => `${n} ${n === 1 ? "rival" : "rivals"}`;
  const named = names && moved.length <= NAMED;
  return [1, -1]
    .flatMap((sign) => {
      const side = moved.filter((s) => Math.sign(s.points) === sign);
      const sizes = [...new Set(side.map((s) => s.points))].sort((x, y) => sign * (y - x));
      if (sizes.length > LISTED) return [`${signed(sizes[sizes.length - 1])} to ${signed(sizes[0])} on ${rivals(side.length)}`];
      return sizes.map((points) => {
        const teams = side.filter((s) => s.points === points).map((s) => s.team);
        return `${signed(points)} on ${named ? list(teams) : rivals(teams.length)}`;
      });
    })
    .join(", ");
}

/** What the event does to the visitor's place, or "" when it stays: "That would take you from 3rd to 2nd." */
export function placeWords(place: CheerLine["place"]): string {
  if (!place || place.from === place.to) return "";
  return `That would ${place.to < place.from ? "take" : "drop"} you from ${ordinal(place.from)} to ${ordinal(place.to)}.`;
}
