// The Creator calls page's view model: the newest gameweek's calls with names,
// links and the consensus, and a short line for each earlier gameweek. Pure;
// relative imports, not `@/`, so the Vitest tests can import it.
//
// The transcript quotes (each call's `evidence`) are for reviewing the pull
// request and never reach the page.

import type { Chip, CreatorCall, CreatorCallsFile } from "./creators/calls";
import { consensusOf, type PlayerCount } from "./creators/consensus";
import { CREATORS } from "./creators/sources";
import { formatDeadline } from "./deadline";
import type { Snapshot } from "./fpl";
import { formatSeason } from "./recaps";
import { playerPath } from "./site";

export interface PagePlayer {
  name: string;
  /** The player's page, or null when the snapshot no longer has them (they left the league). */
  path: string | null;
}

export interface PageCount extends PagePlayer {
  count: number;
  /** Share of the base (creators, or creators who named a captain), 0 to 100. */
  percent: number;
}

export interface PageCall {
  creatorId: string;
  creator: string;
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

export interface CreatorsPage {
  latest: PageGameweek | null;
  earlier: EarlierGameweek[];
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

function counts(players: readonly PlayerCount[], base: number, link: (p: { id: number; name: string }) => PagePlayer): PageCount[] {
  return players.slice(0, CONSENSUS_LENGTH).map((p) => ({
    ...link(p),
    count: p.count,
    percent: base > 0 ? Math.round((p.count / base) * 100) : 0,
  }));
}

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

/**
 * The page's data. `files` is newest first (as loadCreatorCalls returns). The
 * deadline counts as passed against the snapshot's time, so a rebuilt page
 * stops calling them plans once the gameweek has started.
 */
export function buildCreatorsPage(
  snapshot: Pick<Snapshot, "bootstrap" | "generatedAt">,
  files: readonly CreatorCallsFile[],
): CreatorsPage {
  const known = new Set(snapshot.bootstrap.elements.map((e) => e.id));
  const link = (p: { id: number; name: string }): PagePlayer => ({ name: p.name, path: known.has(p.id) ? playerPath(p.id) : null });
  const [newest, ...rest] = files;

  const latest: PageGameweek | null = newest
    ? (() => {
        const consensus = consensusOf(newest.calls);
        const have = new Set(newest.calls.map((c) => c.creatorId));
        const finalCount = newest.calls.filter((c) => c.status === "final").length;
        return {
          season: newest.season,
          seasonLabel: formatSeason(newest.season),
          gameweek: newest.gameweek,
          deadline: {
            time: newest.deadline,
            label: formatDeadline(newest.deadline),
            passed: Date.parse(newest.deadline) <= Date.parse(snapshot.generatedAt),
          },
          calls: sortCalls(newest.calls).map((c) => ({
            creatorId: c.creatorId,
            creator: creatorName(c.creatorId),
            status: c.status,
            out: c.transfersOut.map(link),
            in: c.transfersIn.map(link),
            captain: c.captain ? link(c.captain) : null,
            viceCaptain: c.viceCaptain ? link(c.viceCaptain) : null,
            chip: c.chip === null ? null : CHIP_LABELS[c.chip],
            notes: c.notes,
            episode: c.episode,
          })),
          finalCount,
          provisionalCount: newest.calls.length - finalCount,
          bought: counts(consensus.bought, newest.calls.length, link),
          sold: counts(consensus.sold, newest.calls.length, link),
          captains: counts(consensus.captains, consensus.captainCalls, link),
          missing: CREATORS.filter((c) => !have.has(c.id)).map((c) => c.name),
        };
      })()
    : null;

  const earlier = rest.map((file): EarlierGameweek => {
    const consensus = consensusOf(file.calls);
    const top = (players: readonly PlayerCount[], base: number) =>
      players[0] && base > 0 ? `${players[0].name} (${players[0].count} of ${base})` : null;
    return {
      season: file.season,
      seasonLabel: formatSeason(file.season),
      gameweek: file.gameweek,
      creators: file.calls.length,
      topCaptain: top(consensus.captains, consensus.captainCalls),
      topBought: top(consensus.bought, file.calls.length),
      topSold: top(consensus.sold, file.calls.length),
    };
  });

  return { latest, earlier };
}
