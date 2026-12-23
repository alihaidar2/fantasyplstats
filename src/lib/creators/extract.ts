// Reads one creator's calls out of an episode transcript with a model, then
// checks them before anything is saved:
//   - every player resolves to exactly one FPL player (a club can settle ties),
//   - every pick cites a quote that is really in the transcript,
//   - nobody is both bought and sold, and the captain is someone they'd own.
// On a failed check the model gets one retry with the errors; after that the
// call is dropped rather than saved wrong.

import { z } from "zod";
import type { ModelMessage, ModelUsage, RecapModel } from "../recap/model";
import { addUsage, NO_USAGE } from "../recap/model";
import type { NameEntry } from "../recap/context";
import { createNameIndex, fold } from "../recap/names";
import type { ToolDefinition } from "../recap/session";
import { CHIPS, type CreatorCall, type PlayerRef } from "./calls";
import type { TeamEpisode } from "./feed";
import type { CreatorFeed } from "./sources";

const pickSchema = z.object({
  player: z.string().min(1).describe("The player's usual name, spelled correctly, e.g. \"Calvert-Lewin\" (transcripts misspell names)."),
  club: z.string().optional().describe("Club short name (e.g. \"CHE\") when the surname is shared."),
  at: z.string().describe("Timestamp of the transcript line the quote is on, mm:ss."),
  quote: z.string().min(1).describe("Words copied exactly from the transcript that show this pick."),
});

const submitSchema = z.object({
  mentioned: z.boolean().describe("False when this creator doesn't share their own moves in the episode."),
  status: z.enum(["final", "provisional"]).describe("final if they've settled on it; provisional if they're still deciding."),
  transfersOut: z.array(pickSchema),
  transfersIn: z.array(pickSchema),
  captain: pickSchema.nullable(),
  viceCaptain: pickSchema.nullable(),
  chip: z.enum(CHIPS).nullable().describe("null when the episode doesn't say."),
  notes: z.string().max(400).describe("One or two plain sentences: alternatives weighed, conditions (\"if X is fit\")."),
  planQuote: z
    .object({
      at: z.string().describe("Timestamp of the transcript line the quote is on, mm:ss."),
      quote: z.string().min(1).describe("Words copied exactly from the transcript."),
    })
    .nullable()
    .optional()
    .describe("Required when there are no transfers and no captain (rolling, or undecided): where they talk about their own plans."),
});
export type SubmittedCalls = z.infer<typeof submitSchema>;

export const SUBMIT_TOOL = "submit_calls";

export function submitTool(): ToolDefinition {
  const schema: Record<string, unknown> = { ...z.toJSONSchema(submitSchema, { io: "input" }) };
  delete schema.$schema;
  return {
    name: SUBMIT_TOOL,
    description: "Submit this creator's own transfers, captain and chip for the gameweek.",
    input_schema: schema,
  };
}

export function systemPrompt(creator: CreatorFeed, gameweek: number): string {
  return [
    `You read a Fantasy Premier League podcast transcript and record ${creator.name}'s own plans for gameweek ${gameweek}:`,
    "the players they're selling and buying, their captain and vice-captain, and any chip.",
    `${creator.name} is referred to as ${creator.spokenAs.map((s) => `"${s}"`).join(", ")}. Other hosts and guests may talk about their own teams: ignore them.`,
    "Only record moves they say they're making or leaning towards for this gameweek. Don't record players they merely discuss, recommend to others, or plan for later gameweeks; put those in notes.",
    "When they're choosing between alternatives (this move or that one), record only the one they say they favour. If they don't favour one, record none of them as transfers and describe the options in notes: the lists must be a set of moves they could make together, never both sides of an either/or.",
    "Each quote must be the words where they name that player or that move, not a nearby sentence.",
    "The transcript is machine-made and misspells names: write each player's correct name, and copy the quote exactly as it appears in the transcript.",
    "Each pick needs a quote and its mm:ss timestamp from the transcript line it's on.",
    "When they name no transfers and no captain (they're rolling the transfer, or haven't decided), give planQuote: the words where they say so.",
    "Give a club only when two players share the name, and take it from the transcript, not from memory: players move.",
    `Several people may speak, and the transcript doesn't say who. Record a move only when the transcript shows it is ${creator.name}'s own (they're named, or the host hands over to them). If you'd be guessing which speaker is ${creator.name}, submit with mentioned false.`,
    "Mark the call provisional when they're still deciding, or a move depends on news.",
    `If ${creator.name} doesn't share their own plans, submit with mentioned false and empty lists.`,
    `Reply only by calling ${SUBMIT_TOOL}.`,
  ].join(" ");
}

/** Lower-case letters and digits only, single spaces: how quotes are compared with the transcript. */
export function normaliseForQuote(text: string): string {
  return fold(text).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** The fewest words a quote may have to count as evidence. */
export const MIN_QUOTE_WORDS = 3;

export interface PlayerInfo {
  id: number;
  webName: string;
  /** FPL team id. */
  team: number;
}

export interface CheckContext {
  transcript: string;
  names: readonly NameEntry[];
  players: ReadonlyMap<number, PlayerInfo>;
  /** FPL team id by short name, e.g. "CHE" -> 7. */
  teamsByShortName: ReadonlyMap<string, number>;
}

export interface CheckResult {
  errors: string[];
  call: Omit<CreatorCall, "creatorId" | "episode"> | null;
}

/** Checks a submission and turns its names into FPL player ids. */
export function checkSubmission(submitted: SubmittedCalls, ctx: CheckContext): CheckResult {
  const errors: string[] = [];
  const index = createNameIndex(ctx.names);
  const lines = ctx.transcript.split("\n").map((line) => {
    const m = line.match(/^\[(\d{1,3}:\d{2})\]\s*(.*)$/);
    return { at: m?.[1] ?? null, text: normaliseForQuote(m ? m[2] : line) };
  });
  // Timestamps left out, so a quote can run across two lines.
  const transcript = lines.map((l) => l.text).filter(Boolean).join(" ");
  const evidence: CreatorCall["evidence"] = [];
  const shortNames = new Map([...ctx.teamsByShortName].map(([short, id]) => [id, short]));

  /** Checks a quote is in the transcript and keeps it, stamped with the line it starts on. */
  const keepQuote = (quoted: string, what: string): void => {
    const quote = normaliseForQuote(quoted);
    if (quote.split(" ").length < MIN_QUOTE_WORDS) {
      // A word or two is in any transcript: it proves nothing.
      errors.push(`${what}: the quote "${quoted}" is too short. Quote at least ${MIN_QUOTE_WORDS} words.`);
    } else if (!transcript.includes(quote)) {
      errors.push(`${what}: the quote "${quoted}" is not in the transcript. Copy it exactly.`);
    } else {
      // The timestamp comes from the transcript line the quote starts on, not from the model.
      const head = quote.split(" ").slice(0, 3).join(" ");
      const line = lines.find((l) => l.text.includes(quote)) ?? lines.find((l) => l.text && l.text.includes(head));
      const entry = { at: line?.at ?? "0:00", text: quoted.slice(0, 400) };
      // One quote often covers both sides of a move ("Jackson to Calvert-Lewin").
      if (!evidence.some((e) => e.at === entry.at && e.text === entry.text)) evidence.push(entry);
    }
  };

  const resolve = (pick: z.infer<typeof pickSchema>, role: string): PlayerRef | null => {
    keepQuote(pick.quote, `${role} ${pick.player}`);
    const named = index.lookupPlayer(pick.player);
    let ids = named;
    if (pick.club) {
      const team = ctx.teamsByShortName.get(pick.club.trim().toUpperCase());
      if (team !== undefined) ids = named.filter((id) => ctx.players.get(id)?.team === team);
      // The club is only there to settle a shared name. When the name alone is
      // one player, a wrong club (they moved in the summer) doesn't unsettle it.
      if (ids.length === 0 && named.length === 1) ids = named;
    }
    const candidates = () =>
      named
        .slice(0, 6)
        .map((id) => `${ctx.players.get(id)?.webName ?? id} (${shortNames.get(ctx.players.get(id)?.team ?? -1) ?? "?"})`)
        .join(", ");
    if (ids.length === 0) {
      errors.push(
        named.length
          ? `${role} "${pick.player}" isn't at ${pick.club}. It could be: ${candidates()}. Give the right club.`
          : `${role} "${pick.player}" is not an FPL player. Use the player's real name.`,
      );
      return null;
    }
    if (ids.length > 1) {
      errors.push(`${role} "${pick.player}" could be ${ids.length} players: ${candidates()}. Add their club.`);
      return null;
    }
    const player = ctx.players.get(ids[0]);
    if (!player) {
      errors.push(`${role} "${pick.player}" has no FPL record.`);
      return null;
    }
    return { id: player.id, name: player.webName };
  };

  if (!submitted.mentioned) return { errors: [], call: null };

  const out = submitted.transfersOut.map((p) => resolve(p, "Transfer out"));
  const inn = submitted.transfersIn.map((p) => resolve(p, "Transfer in"));
  const captain = submitted.captain ? resolve(submitted.captain, "Captain") : null;
  const vice = submitted.viceCaptain ? resolve(submitted.viceCaptain, "Vice-captain") : null;

  const outIds = new Set(out.flatMap((p) => (p ? [p.id] : [])));
  for (const p of inn) if (p && outIds.has(p.id)) errors.push(`${p.name} is both bought and sold.`);
  if (captain && outIds.has(captain.id)) errors.push(`The captain ${captain.name} is being sold.`);
  if (captain && vice && captain.id === vice.id) errors.push("The captain and vice-captain are the same player.");
  if (submitted.transfersOut.length + submitted.transfersIn.length === 0 && !submitted.captain && submitted.chip === null) {
    errors.push("Nothing recorded: if they don't share their plans, submit with mentioned false.");
  }

  if (submitted.planQuote) keepQuote(submitted.planQuote.quote, "planQuote");
  // A call with no picks (rolling the transfer, or still undecided) has no pick quotes: it needs this one.
  if (!errors.length && evidence.length === 0) {
    errors.push("No quote backs this call. Give planQuote: words copied from the transcript where they talk about their own plans.");
  }

  if (errors.length) return { errors, call: null };
  return {
    errors: [],
    call: {
      status: submitted.status,
      transfersOut: out as PlayerRef[],
      transfersIn: inn as PlayerRef[],
      captain,
      viceCaptain: vice,
      chip: submitted.chip,
      notes: submitted.notes,
      evidence,
    },
  };
}

export interface ExtractResult {
  call: CreatorCall | null;
  /** Why there's no call: not mentioned, or the check failed twice (with its errors). */
  reason?: string;
  attempts: number;
  usage: ModelUsage;
}

/** Runs the model on one creator's episode, with one retry on a failed check. */
export async function extractCall(args: {
  model: RecapModel;
  creator: CreatorFeed;
  episode: TeamEpisode;
  episodeUrl: string;
  gameweek: number;
  check: CheckContext;
  maxOutputTokens?: number;
}): Promise<ExtractResult> {
  const { model, creator, episode, gameweek, check } = args;
  const tools = [submitTool()];
  const system = systemPrompt(creator, gameweek);
  const messages: ModelMessage[] = [
    {
      role: "user",
      content: [{ type: "text", text: `Episode: ${episode.item.title}\n\nTranscript:\n${check.transcript}` }],
    },
  ];
  let usage = NO_USAGE;
  let lastErrors: string[] = [];

  for (let attempt = 1; attempt <= 2; attempt++) {
    const response = await model.send({ system, messages, tools, maxOutputTokens: args.maxOutputTokens ?? 4000 });
    usage = addUsage(usage, response.usage);
    const use = response.content.find((b) => b.type === "tool_use" && b.name === SUBMIT_TOOL);
    if (!use || use.type !== "tool_use") {
      lastErrors = [`The model replied without calling ${SUBMIT_TOOL}.`];
      // The API refuses an empty assistant turn.
      messages.push({ role: "assistant", content: response.content.length ? response.content : [{ type: "text", text: "(no reply)" }] });
      messages.push({ role: "user", content: [{ type: "text", text: `Call ${SUBMIT_TOOL}.` }] });
      continue;
    }
    const parsed = submitSchema.safeParse(use.input);
    const result = parsed.success
      ? checkSubmission(parsed.data, check)
      : { errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`), call: null };
    if (result.errors.length === 0) {
      if (!result.call) return { call: null, reason: "not mentioned", attempts: attempt, usage };
      return {
        call: {
          creatorId: creator.id,
          episode: {
            title: episode.item.title,
            url: args.episodeUrl,
            published: episode.item.published.toISOString(),
          },
          ...result.call,
          // An early-week episode stays provisional whatever the creator says.
          status: episode.kind === "provisional" ? "provisional" : result.call.status,
        },
        attempts: attempt,
        usage,
      };
    }
    lastErrors = result.errors;
    messages.push({ role: "assistant", content: response.content });
    messages.push({
      role: "user",
      content: [
        {
          type: "tool_result",
          toolUseId: use.id,
          content: `Rejected:\n- ${result.errors.join("\n- ")}\nFix these and call ${SUBMIT_TOOL} again.`,
          isError: true,
        },
      ],
    });
  }
  return { call: null, reason: `check failed: ${lastErrors.join(" ")}`, attempts: 2, usage };
}

/** The lookups the checker needs, from FPL's bootstrap players and teams. */
export function checkTables(bootstrap: {
  elements: readonly { id: number; web_name: string; first_name: string; second_name: string; known_name?: string | null; team: number }[];
  teams: readonly { id: number; name: string; short_name: string }[];
}): Omit<CheckContext, "transcript"> {
  const names: NameEntry[] = [
    ...bootstrap.elements.map(
      (e): NameEntry => ({
        kind: "player",
        id: e.id,
        webName: e.web_name,
        firstName: e.first_name,
        secondName: e.second_name,
        knownName: e.known_name ?? "",
      }),
    ),
    ...bootstrap.teams.map((t): NameEntry => ({ kind: "team", id: t.id, name: t.name, shortName: t.short_name })),
  ];
  return {
    names,
    players: new Map(bootstrap.elements.map((e) => [e.id, { id: e.id, webName: e.web_name, team: e.team }])),
    teamsByShortName: new Map(bootstrap.teams.map((t) => [t.short_name.toUpperCase(), t.id])),
  };
}
