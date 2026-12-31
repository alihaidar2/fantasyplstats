// The Creator calls page's view model: the newest gameweek's calls with names,
// links and the consensus, and a short line for each earlier gameweek. Pure;
// relative imports, not `@/`, so the Vitest tests can import it.
//
// The transcript quotes (each call's `evidence`) are for reviewing the pull
// request and never reach the page.

import type { Chip, CreatorCall, CreatorCallsFile } from "./creators/calls";
import { consensusOf, type PlayerCount } from "./creators/consensus";
import { buildRecords, HORIZONS, scoreFile, type CallScore, type Horizon, type ScoreInputs, type Tally } from "./creators/score";
import { MANAGERS } from "./creators/managers";
import { showName } from "./creators/shows";
import { ACTIVE_CREATORS, creatorById, CREATORS } from "./creators/sources";
import { formatDeadline } from "./deadline";
import { settledGameweeks, type Snapshot } from "./fpl";
import { seasonOf } from "./recap/context";
import { formatSeason } from "./recaps";
import { creatorPath, managerPath, playerPath } from "./site";

/** A position as the shared `pos-*` classes name it. */
export type PagePosition = "gk" | "def" | "mid" | "fwd";

export interface PagePlayer {
  name: string;
  /** The player's page, or null when the snapshot no longer has them (they left the league). */
  path: string | null;
  /** The club's short name ("ARS") and the position, for the shirt beside the name; absent when the snapshot no longer has them. */
  club?: string;
  pos?: PagePosition;
}

const POSITION_KEYS: Record<number, PagePosition> = { 1: "gk", 2: "def", 3: "mid", 4: "fwd" };

/** Each player's club code and position by id; nothing for a player the snapshot doesn't have. */
export function playerKits(snapshot: Pick<Snapshot, "bootstrap">): (id: number) => Pick<PagePlayer, "club" | "pos"> {
  const clubs = new Map(snapshot.bootstrap.teams.map((t) => [t.id, t.short_name]));
  const kits = new Map(snapshot.bootstrap.elements.map((e) => [e.id, { club: clubs.get(e.team) ?? "", pos: POSITION_KEYS[e.element_type] }]));
  return (id) => kits.get(id) ?? {};
}

export interface PageCount extends PagePlayer {
  count: number;
  /** Share of the base (creators, or creators who named a captain), 0 to 100. */
  percent: number;
}

export interface PageCall {
  creatorId: string;
  creator: string;
  /** The creator's page. */
  path: string;
  status: CreatorCall["status"];
  out: PagePlayer[];
  in: PagePlayer[];
  captain: PagePlayer | null;
  viceCaptain: PagePlayer | null;
  /** "Wildcard", "none" or null when the episode didn't say. */
  chip: string | null;
  notes: string;
  episode: { title: string; url: string; published: string };
}

export interface PageGameweek {
  season: string;
  /** From an earlier season than the snapshot's: until the new one has calls of its own. */
  lastSeason: boolean;
  seasonLabel: string;
  gameweek: number;
  deadline: { time: string; label: string; passed: boolean };
  calls: PageCall[];
  finalCount: number;
  provisionalCount: number;
  bought: PageCount[];
  sold: PageCount[];
  captains: PageCount[];
  /** Creators tracked who have no call this gameweek. */
  missing: string[];
}

export interface EarlierGameweek {
  season: string;
  seasonLabel: string;
  gameweek: number;
  creators: number;
  /** "Haaland (7 of 9)", or null when nobody named a captain. */
  topCaptain: string | null;
  topBought: string | null;
  topSold: string | null;
}

/** A number with its sample size, ready to print: "+4.5" from 2 calls. */
export interface PageStat {
  text: string;
  /** For colouring: above, level with or below zero. */
  sign: -1 | 0 | 1;
  n: number;
}

export interface PageRecord {
  creatorId: string;
  creator: string;
  /** The creator's page. */
  path: string;
  /** Graded gameweeks (final teams only). */
  gameweeks: number;
  /** Their captains' average points, not doubled. */
  captainAverage: PageStat | null;
  /** Total points against the consensus captain, and "2–1–0" (beat, matched, lost). */
  captainDelta: (PageStat & { split: string }) | null;
  /** Average points gained by their transfers over the next 1, 3 and 6 gameweeks. */
  transfers: Record<Horizon, PageStat | null>;
}

export interface GradedCall {
  creator: string;
  /** The creator's page. */
  path: string;
  status: CreatorCall["status"];
  captain: (PagePlayer & { points: number }) | null;
  /** Against the consensus captain; null with no consensus or no captain. */
  captainDelta: PageStat | null;
  /** The transfers' gain that gameweek, or why they weren't graded. */
  transferGain: PageStat | null;
  transferNote: string | null;
}

export interface GradedGameweek {
  seasonLabel: string;
  gameweek: number;
  consensusCaptain: (PagePlayer & { points: number }) | null;
  calls: GradedCall[];
}

export interface CreatorsPage {
  latest: PageGameweek | null;
  earlier: EarlierGameweek[];
  /** The newest settled gameweek's calls, graded; null until one is. */
  graded: GradedGameweek | null;
  /** Each creator's running record this season, from final teams; empty until a gameweek is graded. */
  records: PageRecord[];
}

/** How one call did, once its gameweek settled. */
export interface CallResult {
  captain: { points: number; delta: PageStat | null } | null;
  /** The transfers' gain over each horizon that is settled. */
  transfers: { horizon: Horizon; gain: PageStat }[];
  /** Why the transfers weren't graded, or null. */
  transferNote: string | null;
}

export interface CreatorWeek {
  seasonLabel: string;
  gameweek: number;
  call: PageCall;
  /** "pending" before the gameweek settles; null when it can't be graded (another season, or nothing to grade). */
  result: CallResult | "pending" | null;
}

/** One creator's page. */
export interface CreatorPage {
  id: string;
  name: string;
  /** The podcast and its public feed; null for a creator who is no longer tracked. */
  show: { name: string | null; feedUrl: string } | null;
  /** Their real team's page, when they are also a tracked manager with one. */
  team: { id: string; path: string } | null;
  /** This season's record, from final teams; null until one is graded. */
  record: PageRecord | null;
  /** Every gameweek with a call, newest first. */
  weeks: CreatorWeek[];
}

const CHIP_LABELS: Record<Chip, string> = {
  none: "none",
  wildcard: "Wildcard",
  freehit: "Free Hit",
  bboost: "Bench Boost",
  "3xc": "Triple Captain",
};

/** How many of each list the consensus panel shows. */
export const CONSENSUS_LENGTH = 5;

export function creatorName(id: string): string {
  return CREATORS.find((c) => c.id === id)?.name ?? id;
}

/** Everyone level at the top of a list that is sorted by count. */
export function levelTop<T extends { count: number }>(players: readonly T[]): T[] {
  return players.filter((p) => p.count === players[0].count);
}

/** The first few of a list, or its first `whole` when that is more. */
function counts(players: readonly PlayerCount[], base: number, link: (p: { id: number; name: string }) => PagePlayer, whole = 0): PageCount[] {
  return players.slice(0, Math.max(CONSENSUS_LENGTH, whole)).map((p) => ({
    ...link(p),
    count: p.count,
    percent: base > 0 ? Math.round((p.count / base) * 100) : 0,
  }));
}

const MINUS = "−";

/** "+4", "−2.5", "0": at most one decimal, with a real minus sign. */
export function signed(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  if (rounded === 0) return "0";
  return `${rounded > 0 ? "+" : MINUS}${Math.abs(rounded)}`;
}

const stat = (value: number, n: number, text = signed(value)): PageStat => ({ text, sign: Math.sign(Math.round(value * 10)) as -1 | 0 | 1, n });
const meanStat = (tally: Tally): PageStat | null => (tally.mean === null ? null : stat(tally.mean, tally.n));

const SKIPPED_NOTES = { none: "no transfers", chip: "chip week", uneven: "not like-for-like" } as const;

/** The snapshot's points and settled gameweeks, as the scorer wants them. */
export function scoreInputs(snapshot: Pick<Snapshot, "bootstrap"> & Partial<Pick<Snapshot, "summaries">>): ScoreInputs {
  return {
    settled: new Set(settledGameweeks(snapshot.bootstrap.events)),
    points: (playerId, gameweek) => {
      const history = snapshot.summaries?.[playerId]?.history;
      if (!history) return null;
      return history.filter((h) => h.round === gameweek).reduce((sum, h) => sum + h.total_points, 0);
    },
  };
}

function gradedGameweek(file: CreatorCallsFile, scores: readonly CallScore[], link: (p: { id: number; name: string }) => PagePlayer): GradedGameweek {
  const byCreator = new Map(scores.map((s) => [s.creatorId, s]));
  const consensus = scores.find((s) => s.captain?.consensus)?.captain?.consensus ?? null;
  return {
    seasonLabel: formatSeason(file.season),
    gameweek: file.gameweek,
    consensusCaptain: consensus ? { ...link(consensus), points: consensus.points } : null,
    calls: sortCalls(file.calls).map((call): GradedCall => {
      const score = byCreator.get(call.creatorId);
      const gain = score?.transfers?.gains[1] ?? null;
      return {
        creator: creatorName(call.creatorId),
        path: creatorPath(call.creatorId),
        status: call.status,
        captain: score?.captain ? { ...link(score.captain.player), points: score.captain.points } : null,
        captainDelta: score?.captain?.delta != null ? stat(score.captain.delta, 1) : null,
        transferGain: gain === null ? null : stat(gain, 1),
        transferNote: gain !== null ? null : score?.skipped ? SKIPPED_NOTES[score.skipped] : null,
      };
    }),
  };
}

type Linker = (p: { id: number; name: string }) => PagePlayer;

/**
 * Links the players a file's calls name. A file holds FPL ids, which name
 * other players in another season, so an earlier season's calls keep their
 * names with no links or shirts.
 */
function playerLinker(snapshot: Pick<Snapshot, "bootstrap" | "generatedAt">, season: string | undefined): Linker {
  if (season !== seasonOf(snapshot)) return (p) => ({ name: p.name, path: null });
  const elements = new Map(snapshot.bootstrap.elements.map((e) => [e.id, e]));
  const kit = playerKits(snapshot);
  return (p) => {
    const e = elements.get(p.id);
    return { name: p.name, path: e ? playerPath(e) : null, ...kit(p.id) };
  };
}

/** A call as a card shows it. Never its transcript quotes. */
const pageCall = (c: CreatorCall, link: Linker): PageCall => ({
  creatorId: c.creatorId,
  creator: creatorName(c.creatorId),
  path: creatorPath(c.creatorId),
  status: c.status,
  out: c.transfersOut.map(link),
  in: c.transfersIn.map(link),
  captain: c.captain ? link(c.captain) : null,
  viceCaptain: c.viceCaptain ? link(c.viceCaptain) : null,
  chip: c.chip === null ? null : CHIP_LABELS[c.chip],
  notes: c.notes,
  episode: c.episode,
});

/** Tracked creators first, in the order of CREATORS; final calls before provisional ones within that. */
function sortCalls(calls: readonly CreatorCall[]): CreatorCall[] {
  const order = new Map(CREATORS.map((c, i) => [c.id, i]));
  return [...calls].sort(
    (a, b) =>
      Number(a.status === "provisional") - Number(b.status === "provisional") ||
      (order.get(a.creatorId) ?? 99) - (order.get(b.creatorId) ?? 99) ||
      a.creatorId.localeCompare(b.creatorId),
  );
}

type SnapshotInput = Pick<Snapshot, "bootstrap" | "generatedAt"> & Partial<Pick<Snapshot, "summaries">>;

/**
 * This season's graded gameweeks, newest first, and each creator's record.
 * Points come from this season's snapshot, so only this season's calls can be graded.
 */
function gradeSeason(snapshot: SnapshotInput, files: readonly CreatorCallsFile[]) {
  const season = seasonOf(snapshot);
  const inputs = scoreInputs(snapshot);
  const scored = files
    .filter((f) => f.season === season)
    .map((file) => ({ file, scores: scoreFile(file, inputs) }))
    .filter(({ scores }) => scores.some((s) => s.captain || s.transfers));
  const order = new Map(CREATORS.map((c, i) => [c.id, i]));
  const records = buildRecords(scored.flatMap((s) => s.scores))
    .sort((a, b) => (order.get(a.creatorId) ?? 99) - (order.get(b.creatorId) ?? 99) || a.creatorId.localeCompare(b.creatorId))
    .map((r): PageRecord => {
      const transfers = {} as Record<Horizon, PageStat | null>;
      for (const horizon of HORIZONS) transfers[horizon] = meanStat(r.transfers[horizon]);
      return {
        creatorId: r.creatorId,
        creator: creatorName(r.creatorId),
        path: creatorPath(r.creatorId),
        gameweeks: r.gameweeks,
        captainAverage: r.captain.mean === null ? null : stat(r.captain.mean, r.captain.n, String(Math.round(r.captain.mean * 10) / 10)),
        captainDelta: r.captainDelta.n
          ? { ...stat(r.captainDelta.total, r.captainDelta.n), split: `${r.captainDelta.beat}–${r.captainDelta.matched}–${r.captainDelta.lost}` }
          : null,
        transfers,
      };
    });
  return { season, settled: inputs.settled, scored, records };
}

/**
 * The page's data. `files` is newest first (as loadCreatorCalls returns). The
 * deadline counts as passed against the snapshot's time, so a rebuilt page
 * stops calling them plans once the gameweek has started.
 */
export function buildCreatorsPage(
  snapshot: SnapshotInput,
  files: readonly CreatorCallsFile[],
): CreatorsPage {
  const [newest, ...rest] = files;
  const link = playerLinker(snapshot, newest?.season);

  const latest: PageGameweek | null = newest
    ? (() => {
        const consensus = consensusOf(newest.calls);
        const have = new Set(newest.calls.map((c) => c.creatorId));
        const finalCount = newest.calls.filter((c) => c.status === "final").length;
        return {
          season: newest.season,
          lastSeason: newest.season !== seasonOf(snapshot),
          seasonLabel: formatSeason(newest.season),
          gameweek: newest.gameweek,
          deadline: {
            time: newest.deadline,
            label: formatDeadline(newest.deadline),
            passed: Date.parse(newest.deadline) <= Date.parse(snapshot.generatedAt),
          },
          calls: sortCalls(newest.calls).map((c) => pageCall(c, link)),
          finalCount,
          provisionalCount: newest.calls.length - finalCount,
          bought: counts(consensus.bought, newest.calls.length, link),
          sold: counts(consensus.sold, newest.calls.length, link),
          captains: counts(consensus.captains, consensus.captainCalls, link, levelTop(consensus.captains).length),
          missing: ACTIVE_CREATORS.filter((c) => !have.has(c.id)).map((c) => c.name),
        };
      })()
    : null;

  const earlier = rest.map((file): EarlierGameweek => {
    const consensus = consensusOf(file.calls);
    const top = (players: readonly PlayerCount[], base: number) => {
      const level = levelTop(players);
      return level.length && base > 0 ? `${level.map((p) => p.name).join(", ")} (${level[0].count}${level.length > 1 ? " each" : ""} of ${base})` : null;
    };
    // Transfers are often level at one each, so only the captain is shown as a tie.
    const first = (players: readonly PlayerCount[], base: number) => top(players.slice(0, 1), base);
    return {
      season: file.season,
      seasonLabel: formatSeason(file.season),
      gameweek: file.gameweek,
      creators: file.calls.length,
      topCaptain: top(consensus.captains, consensus.captainCalls),
      topBought: first(consensus.bought, file.calls.length),
      topSold: first(consensus.sold, file.calls.length),
    };
  });

  const { scored, records } = gradeSeason(snapshot, files);
  const newestGraded = scored[0];

  return {
    latest,
    earlier,
    graded: newestGraded ? gradedGameweek(newestGraded.file, newestGraded.scores, playerLinker(snapshot, newestGraded.file.season)) : null,
    records,
  };
}

/** The ids of the creators who have a page: everyone with a call in the files, tracked creators first. */
export function creatorPageIds(files: readonly { calls: readonly { creatorId: string }[] }[]): string[] {
  const have = new Set(files.flatMap((f) => f.calls.map((c) => c.creatorId)));
  const tracked = CREATORS.map((c) => c.id).filter((id) => have.has(id));
  return [...tracked, ...[...have].filter((id) => !tracked.includes(id)).sort()];
}

/** The route's one param when no creator has a page: a static export refuses a dynamic route with none. It renders the not-found page. */
export const CREATOR_PLACEHOLDER_ID = "none";

function callResult(score: CallScore): CallResult | null {
  const transfers = HORIZONS.flatMap((horizon) => {
    const gain = score.transfers?.gains[horizon] ?? null;
    return gain === null ? [] : [{ horizon, gain: stat(gain, 1) }];
  });
  if (!score.captain && transfers.length === 0) return null;
  return {
    captain: score.captain ? { points: score.captain.points, delta: score.captain.delta === null ? null : stat(score.captain.delta, 1) } : null,
    transfers,
    transferNote: transfers.length === 0 && score.skipped ? SKIPPED_NOTES[score.skipped] : null,
  };
}

/**
 * One creator's page, or null for someone with no call in `files` (newest
 * first). `managerIds` are the tracked managers who have a page.
 */
export function buildCreatorPage(
  snapshot: SnapshotInput,
  files: readonly CreatorCallsFile[],
  managerIds: readonly string[],
  id: string,
): CreatorPage | null {
  const { scored, records, season, settled } = gradeSeason(snapshot, files);
  const weeks = files.flatMap((file): CreatorWeek[] => {
    const call = file.calls.find((c) => c.creatorId === id);
    if (!call) return [];
    const score = scored.find((s) => s.file === file)?.scores.find((s) => s.creatorId === id);
    const pending = file.season === season && !settled.has(file.gameweek);
    return [
      {
        seasonLabel: formatSeason(file.season),
        gameweek: file.gameweek,
        call: pageCall(call, playerLinker(snapshot, file.season)),
        result: pending ? "pending" : score ? callResult(score) : null,
      },
    ];
  });
  if (weeks.length === 0) return null;

  const feed = creatorById(id);
  const manager = MANAGERS.find((m) => m.creatorId === id && managerIds.includes(m.id));
  return {
    id,
    name: creatorName(id),
    show: feed ? { name: showName(feed.feedUrl), feedUrl: feed.feedUrl } : null,
    team: manager ? { id: manager.id, path: managerPath(manager.id) } : null,
    record: records.find((r) => r.creatorId === id) ?? null,
    weeks,
  };
}
