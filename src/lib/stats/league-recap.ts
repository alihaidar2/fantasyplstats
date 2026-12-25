// The Mini-league hub's weekly recap: one settled gameweek of a mini-league in
// a few lines, and the same lines as plain text for a group chat. No AI writes
// it. Every figure comes from the hub's other rules (seasonSummaries,
// titleRace, liveTeams); this file only chooses which are worth saying and
// words them. An award that says nothing (everyone level, nobody took a hit)
// is left out. Pure and framework-free.

import { CHIP_NAMES, CHIP_SETS, type ChipName } from "../creators/chips";
import { othersAverage, seasonSummaries, titleRace, type TeamHistory } from "./league-history";
import { leagueTrimmed, liveTeams, type RivalsAnswer } from "./rivals";
import { ordinal } from "./words";

export interface RecapTeam {
  entry: number;
  team: string;
  history: TeamHistory;
}

/** What one team's armband and bench brought, for the gameweek whose picks the hub has. */
export interface RecapArmband {
  /** Who had the armband and his own points, before they were doubled; null when neither captain played. */
  captain: { id: number; points: number } | null;
  /** The captain's points as they counted: twice, or three times on a Triple Captain. */
  counted: number;
  /** What the four bench players added: 0 unless it was a Bench Boost. */
  bench: number;
}

export const RECAP_LINES = ["top", "low", "captain", "worst-captain", "bench", "hit", "climb", "fall", ...CHIP_NAMES, "race"] as const;
export type RecapLineId = (typeof RECAP_LINES)[number];

export interface RecapLine {
  id: RecapLineId;
  emoji: string;
  label: string;
  text: string;
}

const CHIPS: Record<ChipName, { emoji: string; label: string }> = {
  wildcard: { emoji: "🃏", label: "Wildcard" },
  freehit: { emoji: "🎲", label: "Free Hit" },
  bboost: { emoji: "💪", label: "Bench Boost" },
  "3xc": { emoji: "👑", label: "Triple Captain" },
};

const STARTERS = 11;
/** More teams than this are counted, not named. */
const NAMED = 3;

// ─── Words ──────────────────────────────────────────────────────────────────

const number = (n: number) => n.toLocaleString("en-GB").replace("-", "−");
const plural = (n: number, one: string) => `${number(n)} ${one}${Math.abs(n) === 1 ? "" : "s"}`;
const points = (n: number) => plural(n, "point");

const RIGHT_TO_LEFT = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

/**
 * A name someone typed into FPL, fit to stand in a line of ours: on one line,
 * without the invisible marks that turn the text around it, and with a
 * right-to-left name kept to itself so the figures beside it stay in place.
 */
export function chatName(name: string): string {
  const clean = name
    .replace(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/[\p{Cc}\s]+/gu, " ")
    .trim();
  if (clean === "") return "A team with no name";
  return RIGHT_TO_LEFT.test(clean) ? `\u2068${clean}\u2069` : clean;
}

const list = (names: readonly string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const teamNames = (teams: readonly { name: string }[]) => (teams.length > NAMED ? `${teams.length} teams` : list(teams.map((t) => t.name)));

// ─── What the recap can know ────────────────────────────────────────────────

/**
 * Each team's armband and bench by entry, or null when they can't be trusted.
 * `scores` is each player's points in the answer's gameweek. FPL's picks, its
 * live points and the teams' seasons are three answers fetched at different
 * times, so this is used only when they agree: for every team, the picks add
 * up to exactly what its season says it scored. (They do for every settled
 * gameweek of the tracked managers.)
 */
export function recapArmbands(answer: Pick<RivalsAnswer, "gameweek" | "you" | "rivals">, teams: readonly RecapTeam[], scores: ReadonlyMap<number, number>): Map<number, RecapArmband> | null {
  const picked = new Map([answer.you, ...answer.rivals].map((t) => [t.entry, t]));
  const sums = new Map(liveTeams(answer, scores).map((t) => [t.entry, t]));
  const armbands = new Map<number, RecapArmband>();
  for (const { entry, history } of teams) {
    const week = history.weeks.find((w) => w.gameweek === answer.gameweek);
    if (!week) continue;
    const team = picked.get(entry);
    const sum = sums.get(entry);
    if (!team || !sum || sum.points !== week.net) return null;
    const only = (picks: typeof team.picks) => liveTeams({ you: { ...team, cost: 0, picks }, rivals: [] }, scores)[0].points;
    armbands.set(entry, {
      captain: sum.captain,
      counted: only(team.picks.filter(([id]) => id === sum.captain?.id)),
      bench: only(team.picks.slice(STARTERS)),
    });
  }
  return armbands;
}

/** Teams left out because FPL didn't answer for them. */
const unread = (answer: RivalsAnswer, teams: readonly RecapTeam[]) => answer.rivals.length + 1 + answer.missing - teams.length;

/**
 * Whether these teams include the league's leader and whoever is next. In a
 * league with more teams than the hub compares, only when the visitor is near
 * the top, and only for the table as it stands.
 */
export const knowsLeaders = (answer: RivalsAnswer, teams: readonly RecapTeam[], gameweek: number): boolean =>
  unread(answer, teams) === 0 && (!leagueTrimmed(answer) || (gameweek === answer.gameweek && [answer.you, ...answer.rivals].some((t) => t.rank === 1)));

/** Whether these teams are the whole league, so that places among them are places in it. */
export const wholeLeague = (answer: RivalsAnswer, teams: readonly RecapTeam[]): boolean => unread(answer, teams) === 0 && !leagueTrimmed(answer);

/** Which teams the recap is about, when it isn't the whole league; null when it is. */
export function recapScope(answer: RivalsAnswer, teams: readonly RecapTeam[]): string | null {
  const missing = unread(answer, teams);
  const parts = [
    leagueTrimmed(answer) ? `The ${answer.rivals.length + 1 + answer.missing} teams around ${chatName(answer.you.team)}${answer.league.size ? `, of ${number(answer.league.size)}` : ""}` : "",
    missing > 0 ? `Without ${plural(missing, "team")} FPL didn't answer for` : "",
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(". ") : null;
}

// ─── The awards ─────────────────────────────────────────────────────────────

/** Everyone level on the most of something; nobody when the whole league is level, which is no award. */
function most<T>(rows: readonly T[], of: (row: T) => number): { value: number; rows: T[] } | null {
  const value = Math.max(...rows.map(of));
  const best = rows.filter((r) => of(r) === value);
  return best.length === 0 || best.length === rows.length ? null : { value, rows: best };
}

/** "Haaland scored 13 (Team A and Team B)". */
function captainText(rows: readonly { name: string; armband: RecapArmband }[], playerName: (id: number) => string): string {
  const played = rows.filter((r) => r.armband.captain !== null);
  const absent = rows.filter((r) => r.armband.captain === null);
  const ids = [...new Set(played.map((r) => r.armband.captain!.id))];
  const who = ids.length > NAMED ? `${ids.length} captains` : list(ids.map((id) => chatName(playerName(id))));
  return [
    played.length > 0 ? `${who} scored ${number(played[0].armband.captain!.points)}${ids.length > 1 ? " each" : ""} (${teamNames(played)})` : "",
    absent.length > 0 ? `neither captain nor vice-captain played (${teamNames(absent)})` : "",
  ]
    .filter(Boolean)
    .join("; ");
}

export interface RecapInput {
  teams: readonly RecapTeam[];
  /** The league's first scoring gameweek. */
  from: number;
  /** The settled gameweek to recap. */
  gameweek: number;
  /** From recapArmbands, for the one gameweek whose picks the hub has; null for any other. */
  armbands: ReadonlyMap<number, RecapArmband> | null;
  playerName: (id: number) => string;
  /** From knowsLeaders: without them there is no title race. */
  leaders: boolean;
  /**
   * From wholeLeague: without it nobody's climb or fall is given. A team from 25th to 18th passes others
   * the hub hasn't read, and "up 2 places" among those it has isn't what the league's table shows.
   */
  whole: boolean;
}

/** The gameweek's lines in reading order. Empty when fewer than two teams played it. */
export function leagueRecap({ teams, from, gameweek, armbands, playerName, leaders, whole }: RecapInput): RecapLine[] {
  const histories = teams.map((t) => t.history);
  // One gameweek's "season": its points after hits, bench and hits, by the Season part's own rules.
  const summaries = seasonSummaries(histories, gameweek, gameweek);
  const rows = teams.flatMap((t, i) => {
    const { best, bench, hits } = summaries[i];
    return best ? [{ entry: t.entry, name: chatName(t.team), history: t.history, score: best.points, bench, hits }] : [];
  });
  if (rows.length < 2) return [];
  const lines: RecapLine[] = [];
  const add = (id: RecapLineId, emoji: string, label: string, text: string) => lines.push({ id, emoji, label, text });
  const each = (group: readonly unknown[]) => (group.length > 1 ? " each" : "");

  const scoreText = ({ value, rows: group }: { value: number; rows: typeof rows }) =>
    `${teamNames(group)}, ${points(value)}${each(group)}${group.length === 1 && group[0].hits > 0 ? ` after a hit of ${group[0].hits}` : ""}`;
  const top = most(rows, (r) => r.score);
  const low = most(rows, (r) => -r.score);
  if (top) add("top", "🏆", "Top score", scoreText(top));
  if (low) add("low", "🥄", "Lowest score", scoreText({ value: 0 - low.value, rows: low.rows }));

  const captains = rows.flatMap((r) => {
    const armband = armbands?.get(r.entry);
    return armband ? [{ name: r.name, armband }] : [];
  });
  const captained = (r: (typeof captains)[number]) => r.armband.captain?.points ?? 0;
  const best = most(captains, captained);
  const worst = most(captains, (r) => -captained(r));
  if (best) add("captain", "🎯", "Best captain", captainText(best.rows, playerName));
  if (worst) add("worst-captain", "🙈", "Worst captain", captainText(worst.rows, playerName));

  const bench = most(rows, (r) => r.bench);
  if (bench && bench.value > 0) add("bench", "🪑", "Left on the bench", `${teamNames(bench.rows)}, ${points(bench.value)}${each(bench.rows)}`);
  // What a hit cost and what the team scored are facts; whether it paid off would need the transfers, which the hub doesn't have.
  const hit = most(rows, (r) => r.hits);
  if (hit && hit.value > 0) {
    add("hit", "💸", "Biggest hit", hit.rows.length === 1 ? `${hit.rows[0].name} paid ${points(hit.value)} and scored ${number(hit.rows[0].score)} after it` : `${teamNames(hit.rows)}, ${points(hit.value)} each`);
  }

  const race = titleRace(histories, from, gameweek);
  const moves = (whole ? rows : []).flatMap((r) => {
    const [before, now] = [race.lines.get(r.entry)!.at(-2), race.lines.get(r.entry)!.at(-1)];
    return before && now ? [{ name: r.name, up: before.place - now.place, place: now.place }] : [];
  });
  const moveText = (group: typeof moves, way: "up" | "down") =>
    `${teamNames(group)}, ${way} ${plural(Math.abs(group[0].up), "place")}${group.length > 1 ? " each" : ` to ${ordinal(group[0].place)}`}`;
  const climb = most(moves, (m) => m.up);
  const fall = most(moves, (m) => -m.up);
  if (climb && climb.value > 0) add("climb", "📈", "Biggest climb", moveText(climb.rows, "up"));
  // With two teams, one's fall is the other's climb.
  if (fall && fall.value > 0 && teams.length > 2) add("fall", "📉", "Biggest fall", moveText(fall.rows, "down"));

  for (const chip of CHIP_NAMES) {
    const played = rows.filter((r) => r.history.chips.some((c) => c.name === chip && c.gameweek === gameweek)).sort((a, b) => b.score - a.score);
    if (played.length === 0) continue;
    const { emoji, label } = CHIPS[chip];
    add(chip, emoji, label, chipText(chip, played));
  }

  function chipText(chip: ChipName, played: typeof rows): string {
    if (played.length > NAMED) {
      const first = played.filter((r) => r.score === played[0].score);
      return `${played.length} teams, ${first.length === played.length ? `${points(first[0].score)} each` : `best ${teamNames(first)} with ${number(first[0].score)}`}`;
    }
    if (played.length > 1) return played.map((r) => `${r.name} ${number(r.score)}`).join(", ");
    const [{ entry, name, score }] = played;
    const armband = armbands?.get(entry);
    const start = `${name} scored ${number(score)}`;
    if (chip === "bboost" && armband) return `${start}, with ${number(armband.bench)} from the bench`;
    if (chip === "3xc" && armband?.captain) return `${start}, with ${number(armband.counted)} from ${chatName(playerName(armband.captain.id))}`;
    const gap = Math.round(score - othersAverage(summaries, entry, (s) => s.best!.points)!);
    return `${start}, ${gap === 0 ? "level with" : `${Math.abs(gap)} ${gap > 0 ? "above" : "below"}`} the others' average`;
  }

  const table = teams.flatMap((t) => {
    const now = race.lines.get(t.entry)?.at(-1);
    return now ? [{ name: chatName(t.team), ...now }] : [];
  });
  if (leaders && table.length > 1) {
    const first = table.filter((t) => t.gap === 0);
    if (first.length > 1) add("race", "🥇", "Title race", `${teamNames(first)} level at the top on ${number(first[0].total)}`);
    else {
      const gap = Math.min(...table.filter((t) => t.gap > 0).map((t) => t.gap));
      const chasing = teamNames(table.filter((t) => t.gap === gap));
      if (gameweek === CHIP_SETS.at(-1)!.to) add("race", "🥇", "Champion", `${first[0].name}, ${points(gap)} clear of ${chasing}`);
      else add("race", "🥇", "Title race", `${first[0].name} leads ${chasing} by ${points(gap)}`);
    }
  }
  return lines;
}

/** The recap for a group chat: plain text with no markup, so it reads the same in every app. */
export function recapText({ league, gameweek, scope, lines, url }: Readonly<{ league: string; gameweek: number; scope: string | null; lines: readonly RecapLine[]; url: string }>): string {
  return [`Gameweek ${gameweek} recap: ${chatName(league)}`, ...(scope ? [scope] : []), "", ...lines.map((l) => `${l.emoji} ${l.label}: ${l.text}`), "", url].join("\n");
}
