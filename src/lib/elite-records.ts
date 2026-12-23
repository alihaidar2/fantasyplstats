// The season records on the Elite teams and manager pages: who each tracked
// manager captained and what it was worth, and whether the creators among them
// did what they said. Names, links and text for the pure numbers in
// creators/captaincy.ts and creators/said-did.ts. Relative imports, not `@/`,
// so the Vitest tests can import it.

import { playerKits, scoreInputs, signed, type PagePlayer } from "./creator-pages";
import type { CreatorCallsFile } from "./creators/calls";
import { captaincyRecords, captaincyWeeks, type CaptainChoice, type CaptaincyRecord, type CaptaincyWeek, type Differed, type Differential } from "./creators/captaincy";
import { managerById, MANAGERS } from "./creators/managers";
import { saidDidRecord, saidDidRecords, saidDidWeeks, type SaidDidTally } from "./creators/said-did";
import type { SaidAndDid } from "./creators/team-stats";
import type { ManagerTeams } from "./creators/teams";
import { foldForSearch, type Snapshot } from "./fpl";
import type { SaidDidLine } from "./manager-pages";
import { seasonOf } from "./recap/context";
import { managerPath, playerPath } from "./site";

type RecordsSnapshot = Pick<Snapshot, "bootstrap" | "generatedAt"> & Partial<Pick<Snapshot, "summaries">>;
type Sign = -1 | 0 | 1;

function playerLinks(snapshot: Pick<Snapshot, "bootstrap">): (id: number) => PagePlayer {
  const names = new Map(snapshot.bootstrap.elements.map((e) => [e.id, e.web_name]));
  const kit = playerKits(snapshot);
  return (id) => {
    const name = names.get(id);
    return name === undefined ? { name: `Player ${id}`, path: null } : { name, path: playerPath(id), ...kit(id) };
  };
}

const managerName = (id: string) => managerById(id)?.name ?? id;
const signOf = (value: number) => Math.sign(value) as Sign;

// ─── Captaincy ──────────────────────────────────────────────────────────────

export interface CaptaincyCell {
  /** "HAA 13": the captain's code and points, or the code alone without a result. */
  text: string;
  triple: boolean;
  /** Set when they went against the group: whether it gained, cost, or made no difference (or has no result yet). */
  differed: Sign | null;
}

/** Points gained or lost by going against someone, and in how many gameweeks: "+12" in 3. */
export interface DifferedStat {
  weeks: number;
  gain: string;
  sign: Sign;
}

export interface CaptaincyLine {
  id: string;
  path: string;
  name: string;
  /** One per gameweek of the page, in its order; null when they had no team. */
  cells: (CaptaincyCell | null)[];
  /** Gameweeks counted, their captains' points over them (not doubled), and the average ("7.9"). */
  scored: number;
  points: number;
  average: string | null;
  vsCohort: DifferedStat;
  vsGame: DifferedStat;
  /** "GW14 B.Fernandes +3": the weeks going against the group gained and cost most. */
  best: string | null;
  worst: string | null;
  /** "Haaland 11, B.Fernandes 3, Palmer 1". */
  favourites: string;
}

export interface CaptaincyGameweek {
  gameweek: number;
  settled: boolean;
  /** The group's choice and the game's, as in a cell; the game's is null when FPL hasn't said. */
  cohort: string;
  game: string | null;
  /** Everyone's captains, most first. */
  split: (PagePlayer & { count: number; points: number | null })[];
}

export interface CaptaincyPage {
  /** Newest first, so a phone shows the latest without scrolling. */
  gameweeks: CaptaincyGameweek[];
  /** Best overall rank first. */
  lines: CaptaincyLine[];
  /** The codes used in the cells, most captained first. */
  key: (PagePlayer & { code: string })[];
}

/**
 * A three-letter code for each name, the first of a clash keeping the obvious
 * one: "Calvert-Lewin" is CAL, and "Calafiori" after it CLF. An initial in
 * front ("B.Fernandes") is skipped.
 */
export function captainCodes(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const letters = foldForSearch(name)
      .replace(/^[a-z]+\.\s*(?=[a-z])/, "")
      .replace(/[^a-z]/g, "")
      .toUpperCase();
    const [first = "", ...rest] = letters;
    const consonants = rest.filter((c) => !"AEIOU".includes(c));
    const options = [letters.slice(0, 3), first + consonants.slice(0, 2).join("")];
    for (let i = 0; i < rest.length; i++) for (let j = i + 1; j < rest.length; j++) options.push(first + rest[i] + rest[j]);
    let code = options.find((o) => o.length > 0 && !used.has(o));
    for (let n = 2; code === undefined; n++) if (!used.has(`${first}${n}`)) code = `${first}${n}`;
    used.add(code);
    return code;
  });
}

const pointsText = (points: number) => (points < 0 ? signed(points) : String(points));
const differed = ({ weeks, gain }: Differed): DifferedStat => ({ weeks, gain: signed(gain), sign: signOf(gain) });

function loadCaptaincy(snapshot: RecordsSnapshot, teams: ManagerTeams | null): { weeks: CaptaincyWeek[]; records: CaptaincyRecord[] } | null {
  if (!teams || teams.season !== seasonOf(snapshot)) return null;
  const mostCaptained = new Map(snapshot.bootstrap.events.flatMap((e) => (e.most_captained === null ? [] : [[e.id, e.most_captained] as const])));
  const weeks = captaincyWeeks(teams, { ...scoreInputs(snapshot), mostCaptained });
  return weeks.length ? { weeks, records: captaincyRecords(teams, weeks) } : null;
}

/** The Captaincy section's data, or null when there is nothing to show: no file, or a file from another season. */
export function buildCaptaincyPage(snapshot: RecordsSnapshot, teams: ManagerTeams | null): CaptaincyPage | null {
  const loaded = loadCaptaincy(snapshot, teams);
  if (!loaded) return null;
  const { records } = loaded;
  const weeks = [...loaded.weeks].reverse();
  const player = playerLinks(snapshot);

  const times = new Map<number, number>();
  for (const { split } of weeks) for (const s of split) times.set(s.element, (times.get(s.element) ?? 0) + s.count);
  // The game's choice may be someone none of these managers captained: he needs a code too.
  for (const { game } of weeks) if (game && !times.has(game.element)) times.set(game.element, 0);
  const elements = [...times].sort(([a, x], [b, y]) => y - x || a - b).map(([element]) => element);
  const players = elements.map(player);
  const codes = captainCodes(players.map((p) => p.name));
  const codeOf = new Map(elements.map((element, i) => [element, codes[i]]));
  const cellText = ({ element, points }: CaptainChoice) => `${codeOf.get(element)}${points === null ? "" : ` ${pointsText(points)}`}`;
  const differential = (d: Differential | null) => (d ? `GW${d.gameweek} ${player(d.element).name} ${signed(d.gain)}` : null);

  const rank = new Map(teams!.managers.map((m) => [m.id, m.gameweeks[teams!.gameweek]?.overallRank ?? Infinity]));
  const order = new Map(MANAGERS.map((m, i) => [m.id, i]));
  return {
    gameweeks: weeks.map((w) => ({
      gameweek: w.gameweek,
      settled: w.settled,
      cohort: cellText(w.cohort),
      game: w.game && cellText(w.game),
      split: w.split.map((s) => ({ ...player(s.element), count: s.count, points: s.points })),
    })),
    lines: [...records]
      .sort((a, b) => {
        const [x, y] = [rank.get(a.id)!, rank.get(b.id)!];
        return x === y ? (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99) : x - y;
      })
      .map((r): CaptaincyLine => ({
        id: r.id,
        path: managerPath(r.id),
        name: managerName(r.id),
        cells: weeks.map((w): CaptaincyCell | null => {
          const own = w.captains.find((c) => c.id === r.id);
          if (!own) return null;
          return { text: cellText(own), triple: own.triple, differed: own.element === w.cohort.element ? null : signOf(own.vsCohort ?? 0) };
        }),
        scored: r.scored,
        points: r.points,
        average: r.average === null ? null : r.average.toFixed(1),
        vsCohort: differed(r.vsCohort),
        vsGame: differed(r.vsGame),
        best: differential(r.best),
        worst: differential(r.worst),
        favourites: r.favourites.map((f) => `${player(f.element).name} ${f.times}`).join(", "),
      })),
    key: players.map((p, i) => ({ ...p, code: codes[i] })),
  };
}

export interface ManagerCaptainWeek {
  gameweek: number;
  captain: PagePlayer;
  /** The captain they named, when he didn't play and the vice took over. */
  replaced: string | null;
  triple: boolean;
  /** Not doubled; null without a result. */
  points: number | null;
  /** The group's choice when they went against it, and the points gained or lost by that (null without a result). */
  against: { player: string; gain: string | null; sign: Sign } | null;
}

export interface ManagerCaptaincy {
  scored: number;
  points: number;
  average: string | null;
  vsCohort: DifferedStat;
  vsGame: DifferedStat;
  /** Newest first. */
  weeks: ManagerCaptainWeek[];
}

/** One manager's captains, or null when they have none to show. */
export function buildManagerCaptaincy(snapshot: RecordsSnapshot, teams: ManagerTeams | null, id: string): ManagerCaptaincy | null {
  const loaded = loadCaptaincy(snapshot, teams);
  const record = loaded?.records.find((r) => r.id === id);
  if (!loaded || !record) return null;
  const player = playerLinks(snapshot);
  return {
    scored: record.scored,
    points: record.points,
    average: record.average === null ? null : record.average.toFixed(1),
    vsCohort: differed(record.vsCohort),
    vsGame: differed(record.vsGame),
    weeks: [...loaded.weeks].reverse().flatMap((w): ManagerCaptainWeek[] => {
      const own = w.captains.find((c) => c.id === id);
      if (!own) return [];
      return [
        {
          gameweek: w.gameweek,
          captain: player(own.element),
          replaced: own.replaced === null ? null : player(own.replaced).name,
          triple: own.triple,
          points: own.points,
          against:
            own.element === w.cohort.element
              ? null
              : { player: player(w.cohort.element).name, gain: own.vsCohort === null ? null : signed(own.vsCohort), sign: signOf(own.vsCohort ?? 0) },
        },
      ];
    }),
  };
}

// ─── Said and did ───────────────────────────────────────────────────────────

/** One compared call in words. */
export function saidDidLine(id: string, result: SaidAndDid, player: (id: number) => PagePlayer): SaidDidLine {
  const list = (ids: readonly number[]) => ids.map((e) => player(e).name).join(", ");
  const moves = (m: { in: number[]; out: number[] }) => {
    const parts = [m.out.length ? `out ${list(m.out)}` : null, m.in.length ? `in ${list(m.in)}` : null].filter(Boolean);
    return parts.length ? parts.join("; ") : null;
  };
  const strayed = result.notMade.in.length + result.notMade.out.length + result.unannounced.in.length + result.unannounced.out.length;
  return {
    id,
    creator: managerName(id),
    status: result.status,
    asSaid: result.asSaid,
    verdict: result.asSaid ? "Did what they said" : strayed ? "Changed plans" : "Changed captain",
    made: moves(result.made),
    notMade: moves(result.notMade),
    unannounced: moves(result.unannounced),
    captain: result.captain
      ? result.captain.same
        ? `${player(result.captain.said).name}, as said`
        : `said ${player(result.captain.said).name}, went ${result.captain.did ? player(result.captain.did).name : "without one"}`
      : null,
  };
}

export interface SaidDidRecordLine {
  id: string;
  path: string;
  name: string;
  compared: number;
  /** "2 of 3": calls followed exactly; from final teams and early thoughts, null when there were none of that kind. */
  asSaid: string;
  final: string | null;
  provisional: string | null;
  /** Player moves: a transfer is two. */
  made: number;
  notMade: number;
  unannounced: number;
  /** "2 of 3" of the calls that named a captain, or null when none did. */
  captainKept: string | null;
}

export interface SaidDidSeason {
  /** Gameweeks with at least one call compared. */
  gameweeks: number;
  /** Everyone's calls together. */
  total: Omit<SaidDidRecordLine, "id" | "path" | "name">;
  /** In the order the creators are listed; one with nothing compared is left out. */
  lines: SaidDidRecordLine[];
}

const outOf = (count: number, base: number) => (base > 0 ? `${count} of ${base}` : null);

function recordText(r: SaidDidTally & { byStatus: Record<"final" | "provisional", SaidDidTally> }): SaidDidSeason["total"] {
  return {
    compared: r.compared,
    asSaid: `${r.asSaid} of ${r.compared}`,
    final: outOf(r.byStatus.final.asSaid, r.byStatus.final.compared),
    provisional: outOf(r.byStatus.provisional.asSaid, r.byStatus.provisional.compared),
    made: r.made,
    notMade: r.notMade,
    unannounced: r.unannounced,
    captainKept: outOf(r.captainKept, r.captainKept + r.captainChanged),
  };
}

/** Every creator's said-and-did record this season, or null until a call can be compared. */
export function buildSaidDidSeason(
  snapshot: Pick<Snapshot, "bootstrap" | "generatedAt">,
  teams: ManagerTeams | null,
  calls: readonly CreatorCallsFile[],
): SaidDidSeason | null {
  if (!teams || teams.season !== seasonOf(snapshot)) return null;
  const weeks = saidDidWeeks(teams, calls);
  if (weeks.length === 0) return null;
  return {
    gameweeks: new Set(weeks.map((w) => w.gameweek)).size,
    total: recordText(saidDidRecord(weeks)),
    lines: saidDidRecords(weeks).map((r) => ({ id: r.id, path: managerPath(r.id), name: managerName(r.id), ...recordText(r) })),
  };
}

export interface SaidDidHistory {
  record: SaidDidSeason["total"];
  /** Newest first. */
  weeks: (SaidDidLine & { gameweek: number })[];
}

/** One creator's calls beside what they did, gameweek by gameweek; null for a manager with none compared. */
export function buildSaidDidHistory(
  snapshot: Pick<Snapshot, "bootstrap" | "generatedAt">,
  teams: ManagerTeams | null,
  calls: readonly CreatorCallsFile[],
  id: string,
): SaidDidHistory | null {
  if (!teams || teams.season !== seasonOf(snapshot)) return null;
  const weeks = saidDidWeeks(teams, calls).filter((w) => w.id === id);
  if (weeks.length === 0) return null;
  const player = playerLinks(snapshot);
  return {
    record: recordText(saidDidRecord(weeks)),
    weeks: weeks.reverse().map((w) => ({ gameweek: w.gameweek, ...saidDidLine(id, w.result, player) })),
  };
}
