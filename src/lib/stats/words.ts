// Small pieces of wording several pages share: places and match states.
// Framework-free and without imports, because browser code uses it too.

/** 1 -> "1st", 2 -> "2nd", 3 -> "3rd", 11 -> "11th". */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${(!teen && { 1: "st", 2: "nd", 3: "rd" }[n % 10]) || "th"}`;
}

/**
 * Where a match is, in one set of names. The live pages' `MatchState` calls
 * full time "finished" and FPL's confirmation "confirmed"; the match pages'
 * calls them "provisional" and "finished".
 */
export type MatchStage = "postponed" | "upcoming" | "live" | "full-time" | "confirmed";

/**
 * Each stage's label in the three places that show one: the live page's cards,
 * where the points can still change; the match and gameweek pages; and the
 * home page's small score tiles.
 */
const STAGE_LABELS: Record<MatchStage, { card: string; page: string; tile: string }> = {
  postponed: { card: "Postponed", page: "Postponed", tile: "Postponed" },
  upcoming: { card: "Not started", page: "Not started", tile: "Date to come" },
  live: { card: "Live", page: "Live", tile: "Live" },
  "full-time": { card: "Full time · provisional", page: "Provisional", tile: "Full time" },
  confirmed: { card: "Confirmed", page: "Full time", tile: "Confirmed" },
};

/** The stage in words; a live match's with its minute, an upcoming one's with its kick-off, where there is one. */
export function matchStageLabel(
  stage: MatchStage,
  place: "card" | "page" | "tile",
  { minutes = 0, kickoff = null }: { minutes?: number; kickoff?: string | null } = {},
): string {
  if (stage === "live" && minutes > 0) return { card: `Live · ${minutes}′`, page: `Live, ${minutes}'`, tile: `${minutes}′` }[place];
  if (stage === "upcoming" && kickoff) return place === "card" ? `Kick-off ${kickoff}` : kickoff;
  return STAGE_LABELS[stage][place];
}
