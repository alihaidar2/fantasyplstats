// Tries the recap's second reader (src/lib/recap/review.ts) on published
// recaps, which it should pass, and on the same recaps with one true sentence
// made false in a way the checker can't see, which it should catch. Writes
// nothing. Calls the Claude API.
//
//   npm run recap:review -- --gameweeks 14,15,16,17 --review-model claude-opus-5-6
//
// Exit code 1 only when a review couldn't be made.

import { parseArgs } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import { readFileSync } from "node:fs";
import { anthropicModel } from "../src/lib/recap/anthropic-model";
import { recapSchema } from "../src/lib/recap/recap";
import { describeProblems, reviewRecap } from "../src/lib/recap/review";
import { recapToText } from "../src/lib/recap/text";
import { DEFAULT_REVIEW_MODEL, recapFile } from "./recap-publisher";
import { DEFAULT_RECAP_DIR } from "../src/lib/recaps";

const SEASON = "2026-27";

/** [gameweek, the words, the false words]. */
const PLANTED: [number, string, string][] = [
  [16, "in the 1-4 win at Brentford", "in the 1-4 defeat at Brentford"],
  [16, "The rush for Ødegaard brought just 2 points", "The rush for Ødegaard brought just 3 points"],
  [17, "with a goal, an assist and 3 bonus points", "with a goal, a penalty save and 3 bonus points"],
  [17, "with his best score of the season. The managers who sold", "with his first goal of the season. The managers who sold"],
  [17, "Raya, the most vice-captained player,", "Raya, the second most-owned player,"],
  [17, "De Cuyper followed his Gameweek 16 haul with another.", "De Cuyper followed his Gameweek 16 blank with a haul."],
];

const { values } = parseArgs({ options: { gameweeks: { type: "string", default: "13,14,15,16,17" }, "review-model": { type: "string", default: DEFAULT_REVIEW_MODEL } } });

async function main(): Promise<void> {
  const model = anthropicModel(values["review-model"]!, new Anthropic());
  const load = (gameweek: number) => recapSchema.parse(JSON.parse(readFileSync(recapFile(DEFAULT_RECAP_DIR, SEASON, gameweek), "utf8")));
  let clean = 0;
  const gameweeks = values.gameweeks!.split(",").map(Number);
  for (const gameweek of gameweeks) {
    const recap = load(gameweek);
    const { problems } = await reviewRecap({ model, text: recapToText(recap), evidence: recap.evidence });
    if (!problems.length) clean++;
    console.log(`Gameweek ${gameweek} as published: ${problems.length ? `${problems.length} reported\n${describeProblems(problems)}` : "passed"}`);
  }
  let caught = 0;
  for (const [gameweek, from, to] of PLANTED) {
    const recap = load(gameweek);
    const text = recapToText(recap);
    if (!text.includes(from)) throw new Error(`Gameweek ${gameweek}'s recap doesn't say "${from}".`);
    const { problems } = await reviewRecap({ model, text: text.replace(from, to), evidence: recap.evidence });
    // The report has to be about the planted words.
    const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu));
    const changed = [...words(to)].filter((w) => !words(from).has(w));
    const hit = problems.some((p) => changed.some((w) => words(p.quote).has(w)));
    if (hit) caught++;
    console.log(`Gameweek ${gameweek}, planted "${to}": ${hit ? "caught" : "MISSED"}${problems.length ? `\n${describeProblems(problems)}` : ""}`);
  }
  console.log(`\n${values["review-model"]}: passed ${clean} of ${gameweeks.length} published recaps, caught ${caught} of ${PLANTED.length} planted errors.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : error);
  process.exitCode = 1;
});
