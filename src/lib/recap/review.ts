// The second reader of a recap. The checker (checker.ts) uses no AI and holds
// every figure and name to the results, but it can't read: docs/recap-checks.md
// lists the wording it lets through ("his first goal", a number that is the
// other player's, "the lowest average of the season"). A person used to read
// for those. This asks a model to, against the same results, and a recap with
// anything it can't back is not published.

import { z } from "zod";
import { NO_USAGE, addUsage, type ModelMessage, type ModelUsage, type RecapModel } from "./model";
import type { EvidenceEntry } from "./recap";
import type { ToolDefinition } from "./session";

export const REVIEW_TOOL = "submit_review";

export const reviewSchema = z.object({
  problems: z
    .array(
      z.object({
        quote: z.string().min(1).describe("The words in the recap, copied exactly."),
        kind: z.enum(["false", "unsupported"]).describe("false: the results say otherwise. unsupported: it states a fact the results don't show."),
        why: z.string().min(1).describe("One sentence: what the results say, with the figure."),
      }),
    )
    .describe("Every statement of fact that is false or unsupported. Empty when there is none."),
});

export type ReviewProblem = z.infer<typeof reviewSchema>["problems"][number];

export function reviewSystemPrompt(): string {
  return [
    "You are the last reader of a short Fantasy Premier League (FPL) gameweek recap before it is published with nobody else reading it. You are given the recap and the results it was written from. Find every statement of fact that the results contradict or don't show.",
    "",
    "A program has already checked that each figure on a card and each name is in the results. Read for what it can't see:",
    "- a number in a sentence that belongs to the other player or club named in it, or to another gameweek or stat;",
    "- who won or lost, at home or away, when a score is in a sentence;",
    "- goals, assists, clean sheets, bonus, cards, penalties or saves given to someone who didn't have them;",
    "- firsts, ranks and records: first goal, best, worst, most, second most, top score, only, highest or lowest of the season;",
    "- runs and streaks: how long, of what, and whether this gameweek ended or extended them;",
    "- who bought, sold, owned or captained a player, and how many;",
    "- a cause that is itself a fact and isn't in the results, such as an injury, a red card or a tactical change.",
    "",
    "Don't report:",
    "- opinion, mood and turns of phrase that follow from the figures: rewarded, punished, frustrating, a timely return, stole the show, a rare differential for someone few own;",
    "- fair rounding or vague amounts that are right: nearly a third, more than half;",
    "- what follows by simple arithmetic or by FPL's own rules: a captain's points are doubled, a Triple Captain's trebled; a blank is 2 points or fewer, a haul 8 or more;",
    "- style, spelling, or something you would have added.",
    "",
    "Scores are written home side first, so \"the 1-4 win at Brentford\" is an away win and is right. Work through the recap sentence by sentence and find each fact in the results before you decide. When the results are cut short or a list shows only some players, that alone doesn't make a statement unsupported if another result shows it.",
    `Reply only by calling ${REVIEW_TOOL}. An empty list is a good answer when the recap is right.`,
  ].join("\n");
}

export function reviewToolDefinition(): ToolDefinition {
  const schema: Record<string, unknown> = { ...z.toJSONSchema(reviewSchema, { io: "input" }) };
  delete schema.$schema;
  return { name: REVIEW_TOOL, description: "Submit the statements that are false or unsupported, or an empty list.", input_schema: schema };
}

export class ReviewError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReviewError";
  }
}

export interface ReviewOptions {
  model: RecapModel;
  /** The recap as plain text (recapToText). */
  text: string;
  evidence: readonly Pick<EvidenceEntry, "id" | "tool" | "input" | "result">[];
  maxOutputTokens?: number;
  signal?: AbortSignal;
}

export interface Review {
  problems: ReviewProblem[];
  model: string;
  usage: ModelUsage;
}

/** Quotes are compared without punctuation or case: a reader may straighten an apostrophe. */
const plain = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Asks the model to review a recap. Re-asks once when the reply can't be read or misquotes the recap, then throws: no answer is not a pass, and neither is dropping a problem when asked to quote it properly. */
export async function reviewRecap({ model, text, evidence, maxOutputTokens = 8000, signal }: ReviewOptions): Promise<Review> {
  const results = evidence.map((e) => `<result id="${e.id}" tool="${e.tool}" input=${JSON.stringify(JSON.stringify(e.input))}>\n${JSON.stringify(e.result)}\n</result>`).join("\n");
  const messages: ModelMessage[] = [
    { role: "user", content: [{ type: "text", text: `<results>\n${results}\n</results>\n\n<recap>\n${text}\n</recap>\n\nReview the recap against the results.` }] },
  ];
  let usage = NO_USAGE;
  let problem = "";
  const kept = new Map<string, ReviewProblem>();
  let misquoted = false;
  for (let ask = 0; ask < 2; ask++) {
    const response = await model.send({ system: reviewSystemPrompt(), messages, tools: [reviewToolDefinition()], maxOutputTokens, signal });
    usage = addUsage(usage, response.usage);
    const call = response.content.flatMap((b) => (b.type === "tool_use" && b.name === REVIEW_TOOL ? [b] : [])).at(-1);
    const parsed = call ? reviewSchema.safeParse(call.input) : null;
    if (parsed?.success) {
      const invented = parsed.data.problems.filter((p) => !plain(text).includes(plain(p.quote)));
      for (const p of parsed.data.problems) if (!invented.includes(p)) kept.set(plain(p.quote), p);
      if (!invented.length && (kept.size || !misquoted)) return { problems: [...kept.values()], model: model.id, usage };
      misquoted = true;
      if (invented.length) problem = `Copy each quote exactly from the recap. Not in it: ${invented.map((p) => `"${p.quote}"`).join(", ")}.`;
    } else {
      problem = parsed ? `The review was not in the expected shape: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}.` : `Reply by calling ${REVIEW_TOOL}.`;
    }
    messages.push({ role: "assistant", content: response.content });
    const calls = response.content.filter((b) => b.type === "tool_use");
    messages.push({
      role: "user",
      content: calls.length ? calls.map((c) => ({ type: "tool_result" as const, toolUseId: c.id, content: problem, isError: true })) : [{ type: "text", text: problem }],
    });
  }
  if (kept.size) return { problems: [...kept.values()], model: model.id, usage };
  throw new ReviewError(`The second reader (${model.id}) gave no usable review: ${problem}`);
}

export const describeProblems = (problems: readonly ReviewProblem[]) => problems.map((p) => `  - ${p.kind}: "${p.quote}": ${p.why}`).join("\n");
