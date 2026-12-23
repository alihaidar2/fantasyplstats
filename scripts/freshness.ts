// Decides whether the live site's /health.json is fresh enough. Kept apart from
// check-freshness.ts (which does the network request and exits) so tests can
// import it without side effects.

import { z } from "zod";
import type { FetchFailure } from "./fetch-failure";

export const DEFAULT_HEALTH_URL = "https://fantasyplstats.com/health.json";
export const DEFAULT_MAX_AGE_HOURS = 6;
/** Clock skew allowed between the build runner and the checking runner. */
export const MAX_FUTURE_MINUTES = 5;

/**
 * How old the site's data may get in season while FPL's own answer is "the
 * game is being updated". FPL's updates (after a deadline, overnight checks)
 * take minutes to a few hours, and the check only looks past MAX_AGE_HOURS (6),
 * so this gives a long one 6 hours more. Any longer isn't a routine update,
 * and with gameweeks as little as three days apart the owner needs to know
 * the same day.
 */
export const UPDATING_LIMIT_HOURS = 12;
/**
 * How long after the season the check stays quiet while FPL is down. FPL
 * reopens around eight weeks after the last match (this season's first player
 * news is dated 23 July 2026), and the new season starts in mid-August, so silence beyond this is a
 * fault to look at before the first deadline.
 */
export const OFF_SEASON_LIMIT_DAYS = 70;

// Only the fields the check needs; anything else in health.json is ignored.
export const healthSchema = z.object({
  generatedAt: z.iso.datetime({ offset: true }),
  currentGameweek: z.number().int().nullable().optional(),
  seasonFinished: z.boolean().optional(),
});

export type FreshnessResult = {
  ok: boolean;
  message: string;
  /** The data is old because the season is over and FPL is down until the next one: nothing to alert about. */
  offSeason?: true;
  /** The data is old because FPL is updating the game: don't open an alert yet (an open one stays open). */
  paused?: true;
};

const HOUR_MS = 60 * 60 * 1000;

function formatAge(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  return `${(ms / HOUR_MS).toFixed(1)} h`;
}

/** Parses MAX_AGE_HOURS: unset or empty means the default; anything else must be a positive number. */
export function parseMaxAgeHours(value: string | undefined): number {
  if (value === undefined || value.trim() === "") return DEFAULT_MAX_AGE_HOURS;
  const hours = Number(value);
  if (!Number.isFinite(hours) || hours <= 0) {
    throw new Error(`MAX_AGE_HOURS must be a positive number, got "${value}"`);
  }
  return hours;
}

/** Whether a fetch failed since the site's data was fetched, and lately enough to describe FPL now. */
function isRecent(failure: FetchFailure, generatedAt: string, now: Date, maxAgeHours: number): boolean {
  const at = Date.parse(failure.at);
  const age = now.getTime() - at;
  return at > Date.parse(generatedAt) && age >= -MAX_FUTURE_MINUTES * 60_000 && age <= maxAgeHours * HOUR_MS;
}

/**
 * Checks a parsed health.json body against the current time. `lastFailure` is
 * why the deploy workflow's latest failed data fetch failed, if known: it only
 * counts when it happened since the site's data was fetched and within the age
 * limit, so a deploy that stopped running, or fails after its fetch, can't pass
 * for FPL being down.
 */
export function checkFreshness(
  body: unknown,
  now: Date,
  maxAgeHours: number,
  lastFailure: FetchFailure | null = null,
): FreshnessResult {
  const parsed = healthSchema.safeParse(body);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ");
    return { ok: false, message: `health.json is invalid: ${issues}` };
  }

  const { generatedAt, currentGameweek, seasonFinished = false } = parsed.data;
  const ageMs = now.getTime() - Date.parse(generatedAt);
  const gameweek = currentGameweek == null ? "" : `, gameweek ${currentGameweek}`;

  if (ageMs < -MAX_FUTURE_MINUTES * 60_000) {
    return {
      ok: false,
      message: `generatedAt ${generatedAt} is ${formatAge(-ageMs)} in the future`,
    };
  }
  if (ageMs > maxAgeHours * HOUR_MS) {
    const failure = lastFailure && isRecent(lastFailure, generatedAt, now, maxAgeHours) ? lastFailure : null;
    const age = `generated ${generatedAt} (${formatAge(ageMs)} ago, limit ${maxAgeHours} h${gameweek})`;
    if (seasonFinished && failure && failure.kind !== "error" && ageMs <= OFF_SEASON_LIMIT_DAYS * 24 * HOUR_MS) {
      return {
        ok: true,
        offSeason: true,
        message: `The season is over and FPL is ${failure.kind === "updating" ? "updating the game" : "down"}, so the site keeps the final data: ${age}. No alert until the new season's data appears, or for ${OFF_SEASON_LIMIT_DAYS} days at most`,
      };
    }
    const why = failure ? `. The last data fetch failed at ${failure.at}: ${failure.message}` : "";
    const message = `Site data is stale: ${age}${why}`;
    if (!seasonFinished && failure?.kind === "updating" && ageMs <= UPDATING_LIMIT_HOURS * HOUR_MS) {
      return { ok: false, paused: true, message };
    }
    return { ok: false, message };
  }
  return {
    ok: true,
    message: `Site data is fresh: generated ${generatedAt} (${formatAge(Math.max(ageMs, 0))} ago, limit ${maxAgeHours} h${gameweek})${seasonFinished ? "; the season is over" : ""}`,
  };
}
