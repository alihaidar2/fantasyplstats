// What the tool results say about the gameweek itself, field by field: each
// player's own points, minutes, ownership, net transfers and runs, the
// results by side, who was most captained, the chips. checker.ts reads the
// same results as loose numbers with a stat and an owner, which can't tell
// a doubled score from a player's own, or a run of blanks from a run of
// goals. The typed fields of a card (card-fields.ts) and the claims a
// sentence makes in words (claims.ts) are compared with these.

import { extractNumbers } from "./numbers";
import type { NameIndex } from "./names";
import type { EvidenceEntry } from "./recap";
import { isSeasonField } from "./stats";

/** What a run of gameweeks is a run of. */
export type RunMeaning =
  | "scoring" | "returns" | "no-returns" | "blanks" | "minutes" | "no-minutes" | "captained" | "vice-captained"
  | "wins" | "unbeaten" | "winless" | "defeats";

const RUN_FIELDS: [RegExp, RunMeaning][] = [
  [/WithAGoalOrAssist/, "returns"],
  [/WithoutAGoalOrAssist/, "no-returns"],
  [/WithAGoal/, "scoring"],
  [/Blanking/, "blanks"],
  [/WithoutMinutes/, "no-minutes"],
  [/WithMinutes/, "minutes"],
  [/AsMostCaptained/, "captained"],
  [/^wins/, "wins"],
  [/^unbeaten/, "unbeaten"],
  [/^winless/, "winless"],
  [/^defeats/, "defeats"],
];

/** What a "...InARow..." field counts, and whether the run was over before this gameweek. Null for any other field. */
export function runOfField(field: string): { meaning: RunMeaning; ended: boolean } | null {
  if (!field.includes("InARow")) return null;
  const meaning = RUN_FIELDS.find(([pattern]) => pattern.test(field))?.[1];
  return meaning ? { meaning, ended: field.endsWith("BeforeThisOne") } : null;
}

/** A price change as the tools write it: "-£0.1m" is -1, "+£0.1m" 1, "£0.0m" 0. */
export const priceDirection = (text: string) => (/[1-9]/.test(text) ? (/^[-−]/.test(text.trim()) ? -1 : 1) : 0);

export interface PlayerFacts {
  /** Every value the results give for each: one, unless they disagree. */
  points: Set<number>;
  minutes: Set<number>;
  goals: Set<number>;
  assists: Set<number>;
  /** Known to be none where the result gives a player's full line (it has his bonus) and no clean sheets. */
  cleanSheets: Set<number>;
  /** How the tools put his gameweek in a phrase: "blanked", "returned". */
  outcome: Set<string>;
  /** Percentages, as numbers: 79.5. */
  ownership: Set<number>;
  /** Net transfers in: below zero when more sold than bought. */
  netTransfersIn: Set<number>;
  /** Runs that are still going, this gameweek included. */
  runs: Map<RunMeaning, Set<number>>;
  /** -1, 0 or 1: since the last gameweek, and since the first. */
  priceChange: Set<number>;
  priceChangeSinceFirst: Set<number>;
  /** Whether this was the player's best score of the season. */
  bestScore: Set<boolean>;
}

export interface ResultFact {
  homeId: number;
  awayId: number;
  home: number;
  away: number;
  text: string;
}

export interface GameweekFacts {
  players: Map<number, PlayerFacts>;
  results: ResultFact[];
  mostCaptained: Set<number>;
  mostViceCaptained: Set<number>;
  averageScore: Set<number>;
  highestScore: Set<number>;
  topScorerPoints: Set<number>;
  goals: Set<number>;
  matches: Set<number>;
  hauls: Set<number>;
  defensiveContributions: Set<number>;
  transfersMade: Set<number>;
  /** By the chip's name: how many played it, and their share of managers. */
  chips: Map<string, { played: Set<number>; share: Set<number> }>;
}

const newPlayer = (): PlayerFacts => ({
  points: new Set(), minutes: new Set(), goals: new Set(), assists: new Set(), cleanSheets: new Set(), outcome: new Set(), ownership: new Set(), netTransfersIn: new Set(),
  runs: new Map(), priceChange: new Set(), priceChangeSinceFirst: new Set(), bestScore: new Set(),
});

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const percentIn = (v: unknown) => (typeof v === "string" ? extractNumbers(v).find((t) => t.kind === "percent")?.value : undefined);

/** Reads this gameweek's figures from tool results. Season totals and other gameweeks' rows are left out. */
export function readGameweekFacts(entries: readonly EvidenceEntry[], names: NameIndex, gameweek: number): GameweekFacts {
  const facts: GameweekFacts = {
    players: new Map(), results: [], mostCaptained: new Set(), mostViceCaptained: new Set(), averageScore: new Set(), highestScore: new Set(),
    topScorerPoints: new Set(), goals: new Set(), matches: new Set(), hauls: new Set(), defensiveContributions: new Set(), transfersMade: new Set(), chips: new Map(),
  };
  const idOf = (value: unknown): number | null => {
    if (!isRecord(value) || typeof value.player !== "string") return null;
    const ref = typeof value.ref === "string" ? /^p(\d+)$/.exec(value.ref) : null;
    if (ref) return Number(ref[1]);
    const ids = names.lookupPlayer(value.player);
    return ids.length === 1 ? ids[0] : null;
  };
  const add = <T>(set: Set<T>, value: unknown, type: "number" | "boolean" = "number") => {
    if (typeof value === type) set.add(value as T);
  };

  const readPlayer = (id: number, row: Record<string, unknown>, sinceFirst: boolean) => {
    let player = facts.players.get(id);
    if (!player) facts.players.set(id, (player = newPlayer()));
    for (const field of ["points", "minutes", "goals", "assists"] as const) add(player[field], row[field]);
    if (typeof row.bonus === "number") player.cleanSheets.add(typeof row.cleanSheets === "number" ? row.cleanSheets : 0);
    if (typeof row.outcome === "string") player.outcome.add(row.outcome);
    const ownership = percentIn(row.ownership);
    if (ownership !== undefined) player.ownership.add(ownership);
    add(player.netTransfersIn, row.netTransfersIn);
    if (typeof row.netTransfersOut === "number") player.netTransfersIn.add(-row.netTransfersOut);
    if (typeof row.priceChange === "string") (sinceFirst ? player.priceChangeSinceFirst : player.priceChange).add(priceDirection(row.priceChange));
    if (typeof row.priceChangeSinceLastGameweek === "string") player.priceChange.add(priceDirection(row.priceChangeSinceLastGameweek));
    if (typeof row.priceChangeSinceFirstGameweek === "string") player.priceChangeSinceFirst.add(priceDirection(row.priceChangeSinceFirstGameweek));
    for (const [field, value] of Object.entries(row)) {
      const run = runOfField(field);
      if (!run || run.ended || typeof value !== "number") continue;
      const known = player.runs.get(run.meaning);
      if (known) known.add(value);
      else player.runs.set(run.meaning, new Set([value]));
    }
  };

  const walk = (value: unknown, owner: number | null, field: string, sinceFirst: boolean): void => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item, owner, field, sinceFirst);
      return;
    }
    if (!isRecord(value)) return;
    // Another gameweek's row, and a line of a points breakdown ({ stat, value, points }).
    if (typeof value.gameweek === "number" && value.gameweek !== gameweek) return;
    if (typeof value.scope === "string" && /season/i.test(value.scope)) return;
    if (typeof value.stat === "string") return;
    const id = idOf(value) ?? owner;
    const since = sinceFirst || /SinceFirst/i.test(field);

    const homeId = typeof value.home === "string" ? names.lookupTeam(value.home) : null;
    const awayId = typeof value.away === "string" ? names.lookupTeam(value.away) : null;
    const isMatch = typeof value.home === "string" && typeof value.away === "string";
    if (homeId !== null && awayId !== null && typeof value.score === "string") {
      const score = extractNumbers(value.score).find((t) => t.kind === "score");
      if (score) facts.results.push({ homeId, awayId, home: score.value, away: score.other!, text: `${value.home} ${value.score} ${value.away}` });
    }
    if (id !== null && !isMatch) readPlayer(id, value, since);
    else if (id === null && !isMatch && typeof value.team !== "string" && !since) {
      add(facts.averageScore, value.averageScore);
      add(facts.highestScore, value.highestScore);
      add(facts.goals, value.goals);
      add(facts.matches, value.matchCount);
      add(facts.hauls, value.doubleDigitHauls);
      add(facts.transfersMade, value.transfersMade);
      add(facts.defensiveContributions, value.defensiveContribution);
      if (typeof value.chip === "string") {
        const chip = facts.chips.get(value.chip) ?? { played: new Set<number>(), share: new Set<number>() };
        facts.chips.set(value.chip, chip);
        add(chip.played, value.played);
        const share = percentIn(value.shareOfManagers);
        if (share !== undefined) chip.share.add(share);
      }
    }
    if (id !== null && isRecord(value.season)) add(facts.players.get(id)!.bestScore, value.season.thisIsTheirBestScore, "boolean");
    const named = (key: string) => idOf(value[key]);
    const captain = named("mostCaptained");
    if (captain !== null) facts.mostCaptained.add(captain);
    const vice = named("mostViceCaptained");
    if (vice !== null) facts.mostViceCaptained.add(vice);
    if (isRecord(value.topScorer)) add(facts.topScorerPoints, value.topScorer.points);

    for (const [key, child] of Object.entries(value)) {
      if (isSeasonField(key) && !/SinceFirst/i.test(key)) continue;
      // A club's scorers and best players are players' rows; its table and points are not the gameweek's.
      if (key === "table" || key === "trend" || key === "previousHigh") continue;
      walk(child, id, key, since);
    }
  };
  for (const entry of entries) if (entry.ok && entry.tool !== "submit_recap") walk(entry.result, null, "", false);
  return facts;
}
