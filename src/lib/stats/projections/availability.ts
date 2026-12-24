// FPL's injury flag as a factor on a player's forecast. A file of its own so
// that the squad planner can use the same rule in the browser without the rest
// of the model.

/**
 * How much of FPL's flag applies `ahead` gameweeks on (0 = the next one).
 * FPL's "chance of playing" is about the next gameweek only. A player who has
 * left his club or the league (status "u") stays out. For anyone else the
 * doubt is halved with each further gameweek: an untested rule of thumb, as
 * no history of flags exists to measure it on (docs/projections.md). A ban is
 * no doubt: with its end in the news (`backFrom`, in gameweeks ahead) he is
 * out until then and fully back from there.
 */
export function availabilityFactor(player: { chance?: number | null; status?: string | null; backFrom?: number }, ahead: number): number {
  const chance = player.chance == null ? 1 : Math.min(1, Math.max(0, player.chance / 100));
  if (ahead <= 0 || player.status === "u") return chance;
  if (player.status === "s" && player.backFrom !== undefined) return ahead >= player.backFrom ? 1 : chance;
  return 1 - (1 - chance) * 0.5 ** ahead;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const HALF_A_YEAR_MS = 183 * 86_400_000;

/** "2027-01-02" from "Suspended until 2 Jan", in the year nearest to `now`; null when the news has no such date. */
export function banEnds(news: string, now: number): string | null {
  const match = /\bsuspended until (\d{1,2}) ([a-z]{3})/i.exec(news);
  const month = match ? MONTHS.indexOf(match[2].toLowerCase()) : -1;
  if (!match || month < 0) return null;
  const thisYear = new Date(now).getUTCFullYear();
  const day = [thisYear - 1, thisYear, thisYear + 1].map((y) => Date.UTC(y, month, Number(match[1]))).find((t) => Math.abs(t - now) <= HALF_A_YEAR_MS);
  return day === undefined ? null : new Date(day).toISOString().slice(0, 10);
}
