// What each season's FPL ids meant: content/seasons/<season>.json. FPL gives
// every player, match and club a new id each August, so once a season is over
// nothing in its data says who player 430 or match 123 was. This small file
// does: the site's old addresses (src/lib/old-addresses.ts) are worked out
// from it, so they lead to the right player or say plainly what they were,
// and never show someone else's page.
//
// `npm run season:archive` writes the current season's file; run it again at
// the end of the season (docs/new-season.md). Relative imports, not `@/`, so
// scripts and the Vitest tests can import this file. Server-only: it reads
// the file system.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { Snapshot } from "./fpl";
import { seasonOf } from "./recap/context";

/** Where the files live, relative to the project root. */
export const DEFAULT_SEASONS_DIR = "content/seasons";

const id = z.number().int().positive();
const score = z.number().int().nonnegative().nullable();

export const seasonArchiveSchema = z.object({
  version: z.literal(1),
  /** "2026-27" */
  season: z.string().regex(/^\d{4}-\d{2}$/),
  /** When the snapshot it was written from was fetched. */
  updatedAt: z.string(),
  /** [id, code, name, short name] */
  clubs: z.array(z.tuple([id, id, z.string(), z.string()])),
  /** [id, code, full name] */
  players: z.array(z.tuple([id, id, z.string()])),
  /** [id, gameweek, home club id, away club id, home score, away score]; scores are null until it is played. */
  matches: z.array(z.tuple([id, id.nullable(), id, id, score, score])),
});

export type SeasonArchive = z.infer<typeof seasonArchiveSchema>;

export class SeasonArchiveError extends Error {
  name = "SeasonArchiveError";
}

/** Every season's file, newest first. Throws on an invalid one, which fails the build. */
export function loadSeasonArchives(dir: string = path.resolve(DEFAULT_SEASONS_DIR)): SeasonArchive[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((file) => {
      const parsed = seasonArchiveSchema.safeParse(JSON.parse(readFileSync(path.join(dir, file), "utf8")));
      if (!parsed.success) throw new SeasonArchiveError(`${path.join(dir, file)} is invalid:\n${z.prettifyError(parsed.error)}`);
      if (`${parsed.data.season}.json` !== file) throw new SeasonArchiveError(`${path.join(dir, file)} holds ${parsed.data.season}.`);
      return parsed.data;
    })
    .sort((a, b) => b.season.localeCompare(a.season));
}

const nameOf = (e: Snapshot["bootstrap"]["elements"][number]) => `${e.first_name} ${e.second_name}`.trim() || e.web_name;

/**
 * The snapshot's season as an archive, on top of `previous` (the same
 * season's file, if there is one): a player FPL has since taken off its list
 * keeps his entry.
 */
export function buildSeasonArchive(
  snapshot: Pick<Snapshot, "generatedAt" | "bootstrap" | "fixtures">,
  previous: SeasonArchive | null = null,
): SeasonArchive {
  const season = seasonOf(snapshot);
  if (previous && previous.season !== season) {
    throw new SeasonArchiveError(`Can't add ${season} to the file for ${previous.season}.`);
  }
  const { elements, teams } = snapshot.bootstrap;
  const missing = elements.filter((e) => e.code <= 0);
  if (missing.length > 0) {
    throw new SeasonArchiveError(`${missing.length} players have no code in this snapshot. Run \`npm run fetch\` first.`);
  }
  const players = new Map((previous?.players ?? []).map((p) => [p[0], p]));
  for (const e of elements) players.set(e.id, [e.id, e.code, nameOf(e)]);
  return {
    version: 1,
    season,
    updatedAt: snapshot.generatedAt,
    clubs: teams.map((t): SeasonArchive["clubs"][number] => [t.id, t.code, t.name, t.short_name]).sort((a, b) => a[0] - b[0]),
    players: [...players.values()].sort((a, b) => a[0] - b[0]),
    matches: snapshot.fixtures
      .map((f): SeasonArchive["matches"][number] => [
        f.id,
        f.event,
        f.team_h,
        f.team_a,
        f.finished ? f.team_h_score : null,
        f.finished ? f.team_a_score : null,
      ])
      .sort((a, b) => a[0] - b[0]),
  };
}

/** The file's text: a row per line, so a diff shows what changed. */
export function seasonArchiveText(archive: SeasonArchive): string {
  const rows = (list: readonly unknown[]) => (list.length ? `[\n${list.map((r) => JSON.stringify(r)).join(",\n")}\n]` : "[]");
  const { version, season, updatedAt, clubs, players, matches } = archive;
  return (
    `{"version":${version},"season":${JSON.stringify(season)},"updatedAt":${JSON.stringify(updatedAt)},\n` +
    `"clubs":${rows(clubs)},\n"players":${rows(players)},\n"matches":${rows(matches)}}\n`
  );
}

/**
 * Gives players with no `code` theirs from the same season's archive. Only
 * snapshots fetched before the site kept the code need it (a cached file on
 * someone's machine); FPL sends it for every player.
 */
export function fillPlayerCodes<S extends Pick<Snapshot, "generatedAt" | "bootstrap">>(snapshot: S, archives: readonly SeasonArchive[]): S {
  if (snapshot.bootstrap.elements.every((e) => e.code > 0)) return snapshot;
  const archive = archives.find((a) => a.season === seasonOf(snapshot));
  if (!archive) return snapshot;
  const codes = new Map(archive.players.map(([playerId, code]) => [playerId, code]));
  const elements = snapshot.bootstrap.elements.map((e) => (e.code > 0 ? e : { ...e, code: codes.get(e.id) ?? 0 }));
  return { ...snapshot, bootstrap: { ...snapshot.bootstrap, elements } };
}

/** From this gameweek on, a build says when the season's file is out of date: it is about to be the only record. */
export const ARCHIVE_DUE_GAMEWEEK = 34;

/**
 * What the season's file lacks, as a sentence for the build log, or null when
 * it is complete enough or it isn't time yet.
 */
export function archiveReminder(
  snapshot: Pick<Snapshot, "generatedAt" | "bootstrap" | "fixtures">,
  archives: readonly SeasonArchive[],
): string | null {
  const settled = snapshot.bootstrap.events.filter((e) => e.finished).map((e) => e.id);
  if (Math.max(0, ...settled) < ARCHIVE_DUE_GAMEWEEK) return null;
  const season = seasonOf(snapshot);
  const archive = archives.find((a) => a.season === season);
  const run = "Run `npm run fetch` and `npm run season:archive`, and commit content/seasons/ (docs/new-season.md).";
  if (!archive) return `content/seasons/${season}.json doesn't exist, so this season's addresses will be dead links next August. ${run}`;
  const known = new Set(archive.players.map((p) => p[0]));
  const players = snapshot.bootstrap.elements.filter((e) => !known.has(e.id)).length;
  const scored = new Set(archive.matches.filter((m) => m[4] !== null).map((m) => m[0]));
  const results = snapshot.fixtures.filter((f) => f.finished && !scored.has(f.id)).length;
  if (players === 0 && results === 0) return null;
  return `content/seasons/${season}.json is missing ${players} players and ${results} results. ${run}`;
}
