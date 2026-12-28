// Reads one creator's calls out of an episode transcript with a model, then
// checks them before anything is saved:
//   - every player resolves to exactly one FPL player (a club can settle ties),
//   - every pick cites a quote that is really in the transcript, and when the
//     transcript has speaker labels, one said by the creator's own voice,
//   - nobody is both bought and sold, and the captain is someone they'd own.
// On a failed check the model gets two retries with the errors; after that the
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
import { parseTranscript } from "./speakers";

/**
 * clear: said outright, or a misheard name that can only be one player.
 * likely: pieced together, and nothing in the episode points another way.
 * guess: another reading is about as likely, or the episode contradicts itself.
 */
export const CERTAINTIES = ["clear", "likely", "guess"] as const;

const pickSchema = z.object({
  player: z.string().min(1).describe("The player's usual name, spelled correctly, e.g. \"Calvert-Lewin\" (transcripts misspell names)."),
  club: z.string().optional().describe("Club short name (e.g. \"CHE\") when the surname is shared."),
  at: z.string().describe("Timestamp of the transcript line the quote is on, mm:ss."),
  quote: z.string().min(1).describe("Words copied exactly from the transcript that show this pick."),
});

const submitSchema = z.object({
  mentioned: z.boolean().describe("False when this creator doesn't share their own moves in the episode."),
  speaker: z
    .string()
    .nullable()
    .optional()
    .describe('The creator\'s speaker label, e.g. "S2". Required when the transcript has labels and mentioned is true.'),
  status: z.enum(["final", "provisional"]).describe("final if they've settled on it; provisional if they're still deciding."),
  transfersOut: z.array(pickSchema),
  transfersIn: z.array(pickSchema),
  captain: pickSchema.nullable(),
  viceCaptain: pickSchema.nullable(),
  chip: z.enum(CHIPS).nullable().describe("null when the episode doesn't say."),
  chipQuote: z
    .object({ at: z.string().describe("Timestamp of the transcript line the quote is on, mm:ss."), quote: z.string().min(1).describe("Words copied exactly from the transcript.") })
    .nullable()
    .optional()
    .describe("Required when chip is a real chip: the words where they say they are playing it this gameweek."),
  notes: z
    .string()
    .max(400)
    .describe("Published as it is. One or two plain sentences: alternatives weighed, conditions (\"if X is fit\"). Correct player names, no quotes, nothing about the transcript."),
  certainty: z
    .object({
      speaker: z.enum(CERTAINTIES).describe("That the moves are this creator's own."),
      transfers: z.enum(CERTAINTIES).describe("Which players are bought and sold, or that there are no moves to record."),
      captain: z.enum(CERTAINTIES).describe("Who the captain is, or that none is named."),
      chip: z.enum(CERTAINTIES).describe("Which chip is played, or that none is."),
      why: z.string().max(300).describe("For each guess, what else it could be. Empty when there is no guess."),
    })
    .optional()
    .describe("How sure you are of what you recorded. Required when mentioned is true."),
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

/** What the model is told about who is speaking, with and without speaker labels in the transcript. */
function speakerRules(name: string, labelled: boolean): string[] {
  if (!labelled) {
    return [
      `Several people may speak, and the transcript doesn't say who. Record a move only when the transcript shows it is ${name}'s own (they're named, or the host hands over to them). If you'd be guessing which speaker is ${name}, submit with mentioned false.`,
    ];
  }
  return [
    'Each transcript line starts with a speaker label after its timestamp, like "[12:34] S2: ...". Labels come from the sound of the voices: S1 and S2 are different people, and the same label is the same person throughout. They are numbered in the order the voices are first heard, adverts included, so the numbers say nothing about who is who.',
    `First work out which label is ${name}: how the hosts introduce and address each other (someone who says "over to you, Sam" is not Sam, and the next label to answer usually is), who says "my team" when it is ${name}'s turn, and on a solo show the one label that does nearly all the talking. Hosts' names are misspelled by the transcript too, often as ordinary words that sound alike. Give that label as speaker.`,
    `Then record only moves said by that label about their own team, and quote only that label's lines. A quote may run across lines only when they all have that label. Another host's words are never evidence, even when they are talking about ${name}'s team.`,
    `${name} may not be on the episode at all: others sometimes read out an absent host's team or message. Then no label is ${name}: submit with mentioned false.`,
    `If you can't tell which label is ${name}, or you'd be guessing, submit with mentioned false.`,
    "The labels can be a word or two off where one voice takes over from another: when a line doesn't fit its label, don't rely on it.",
  ];
}

/** `labelled`: whether the transcript's lines carry speaker labels. */
export function systemPrompt(creator: CreatorFeed, gameweek: number, labelled = false, squads = ""): string {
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
    ...speakerRules(creator.name, labelled),
    "Mark the call provisional when they're still deciding, or a move depends on news.",
    "Give chipQuote for any chip they are playing. A chip they only consider, or mention as something they aren't doing, isn't recorded.",
    "On a Free Hit or a Wildcard the whole squad changes: record no transfers, only the chip and the captain, and describe the squad in notes.",
    "Nobody checks your answer before it is published, so rate each part in certainty. clear: said outright, or a misheard name that can only be one player. likely: you pieced it together and nothing in the episode points another way. guess: another reading is about as likely, a name could be two players, or the episode contradicts itself. The creator being undecided is not a guess: that is a provisional call, and you can be clear about it. Don't be shy of guess: a part left out is better than a wrong one.",
    ...(squads ? [`The players in the game, by club, to match misheard names against: ${squads}.`] : []),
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

/** Timestamps and speaker labels copied along with a quote: they aren't words anyone said. */
const LINE_PREFIXES = /\[\d{1,3}:\d{2}\]\s*(?:S\d{1,2}:\s)?|^\s*S\d{1,2}:\s/g;

/** "77:24" as seconds; 0 when it isn't a time. */
function secondsOf(at: string | null): number {
  const m = at?.match(/^(\d{1,3}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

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

/** A player named twice, with a quote for each, is still one transfer. */
const once = (players: PlayerRef[]) => players.filter((p, i) => players.findIndex((q) => q.id === p.id) === i);

/** Checks a submission and turns its names into FPL player ids. */
export function checkSubmission(submitted: SubmittedCalls, ctx: CheckContext): CheckResult {
  const errors: string[] = [];
  const index = createNameIndex(ctx.names);
  // The transcript as one string of words, so a quote can run across lines,
  // and where in it each line sits.
  let transcript = "";
  const lines: { at: string | null; speaker: string | null; from: number; to: number }[] = [];
  for (const line of parseTranscript(ctx.transcript)) {
    const text = normaliseForQuote(line.text);
    if (!text) continue;
    if (transcript) transcript += " ";
    lines.push({ at: line.at, speaker: line.speaker, from: transcript.length, to: transcript.length + text.length });
    transcript += text;
  }
  const labels = new Set(lines.flatMap((l) => (l.speaker ? [l.speaker] : [])));
  const speaker = submitted.speaker?.trim().toUpperCase() || null;
  if (submitted.mentioned && labels.size && (!speaker || !labels.has(speaker))) {
    errors.push(
      speaker
        ? `speaker: "${submitted.speaker}" is not a label in the transcript. Give the creator's label, or submit with mentioned false if you can't tell which it is.`
        : "speaker: this transcript has speaker labels. Give the creator's, or submit with mentioned false if you can't tell which it is.",
    );
  }
  const evidence: CreatorCall["evidence"] = [];
  const shortNames = new Map([...ctx.teamsByShortName].map(([short, id]) => [id, short]));

  /** Every place the words appear, as the lines each one touches. */
  const placesOf = (quote: string) => {
    const places: (typeof lines)[] = [];
    for (let i = transcript.indexOf(quote); i >= 0; i = transcript.indexOf(quote, i + 1)) {
      places.push(lines.filter((l) => l.from < i + quote.length && l.to > i));
    }
    return places;
  };

  /**
   * Checks a quote is in the transcript, said by the creator when it has
   * labels, and keeps it stamped with the line it starts on. The model's own
   * timestamp only chooses between places where the same words are said.
   */
  const keepQuote = ({ quote: raw, at }: { quote: string; at: string }, what: string): void => {
    const quoted = raw.replace(LINE_PREFIXES, "").trim();
    const quote = normaliseForQuote(quoted);
    if (quote.split(" ").length < MIN_QUOTE_WORDS) {
      // A word or two is in any transcript: it proves nothing.
      errors.push(`${what}: the quote "${quoted}" is too short. Quote at least ${MIN_QUOTE_WORDS} words.`);
      return;
    }
    const places = placesOf(quote);
    if (!places.length) {
      errors.push(`${what}: the quote "${quoted}" is not in the transcript. Copy it exactly.`);
      return;
    }
    const oneVoice = places.filter((touched) => new Set(touched.map((l) => l.speaker)).size === 1);
    if (!oneVoice.length) {
      const voices = places[0].map((l) => `${l.speaker ?? "no label"} at ${l.at ?? "?"}`).join(", ");
      errors.push(`${what}: the quote "${quoted}" runs across two speakers' lines (${voices}). Quote words said by one speaker, the creator.`);
      return;
    }
    const own = labels.size ? oneVoice.filter(([l]) => l.speaker === speaker) : oneVoice;
    if (!own.length) {
      // Without a valid label there is nothing to compare with, and that is already an error.
      if (speaker && labels.has(speaker)) {
        errors.push(`${what}: the quote "${quoted}" is said by ${oneVoice[0][0].speaker ?? "a voice with no label"}, not by ${speaker}. Quote only the creator's own words.`);
      }
      return;
    }
    const claimed = secondsOf(at);
    const [line] = own.reduce((a, b) => (Math.abs(secondsOf(b[0].at) - claimed) < Math.abs(secondsOf(a[0].at) - claimed) ? b : a));
    const entry = { at: line.at ?? "0:00", text: quoted.slice(0, 400), ...(line.speaker ? { speaker: line.speaker } : {}) };
    // One quote often covers both sides of a move ("Jackson to Calvert-Lewin").
    if (!evidence.some((e) => e.at === entry.at && e.text === entry.text)) evidence.push(entry);
  };

  const resolve = (pick: z.infer<typeof pickSchema>, role: string): PlayerRef | null => {
    keepQuote(pick, `${role} ${pick.player}`);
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

  // A Free Hit or a Wildcard changes the whole squad: a few names of it aren't transfers.
  const newSquad = submitted.chip === "freehit" || submitted.chip === "wildcard";
  const out = newSquad ? [] : submitted.transfersOut.map((p) => resolve(p, "Transfer out"));
  const inn = newSquad ? [] : submitted.transfersIn.map((p) => resolve(p, "Transfer in"));
  const captain = submitted.captain ? resolve(submitted.captain, "Captain") : null;
  const vice = submitted.viceCaptain ? resolve(submitted.viceCaptain, "Vice-captain") : null;

  const outIds = new Set(out.flatMap((p) => (p ? [p.id] : [])));
  for (const p of inn) if (p && outIds.has(p.id)) errors.push(`${p.name} is both bought and sold.`);
  if (captain && outIds.has(captain.id)) errors.push(`The captain ${captain.name} is being sold.`);
  if (captain && vice && captain.id === vice.id) errors.push("The captain and vice-captain are the same player.");
  if (submitted.transfersOut.length + submitted.transfersIn.length === 0 && !submitted.captain && submitted.chip === null) {
    errors.push("Nothing recorded: if they don't share their plans, submit with mentioned false.");
  }

  if (submitted.chip && submitted.chip !== "none") {
    if (submitted.chipQuote) keepQuote(submitted.chipQuote, "chipQuote");
    else errors.push("No quote backs the chip. Give chipQuote: the words where they say they are playing it, or don't record it.");
  }
  if (submitted.planQuote) keepQuote(submitted.planQuote, "planQuote");
  // A call with no picks (rolling the transfer, or still undecided) has no pick quotes: it needs this one.
  if (!errors.length && evidence.length === 0) {
    errors.push("No quote backs this call. Give planQuote: words copied from the transcript where they talk about their own plans.");
  }

  if (errors.length) return { errors, call: null };
  return {
    errors: [],
    call: {
      status: submitted.status,
      transfersOut: once(out as PlayerRef[]),
      transfersIn: once(inn as PlayerRef[]),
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
  /** Why there's no call: not mentioned, or the check kept failing (with its errors). */
  reason?: string;
  /** How sure the reader was, part by part. */
  certainty?: SubmittedCalls["certainty"];
  attempts: number;
  usage: ModelUsage;
}

/** "ARS: Raya, Saliba; AVL: ...", from the checker's own tables. */
export function squadList({ players, teamsByShortName }: Pick<CheckContext, "players" | "teamsByShortName">): string {
  const byTeam = new Map<number, string[]>();
  for (const p of players.values()) byTeam.set(p.team, [...(byTeam.get(p.team) ?? []), p.webName]);
  return [...teamsByShortName].map(([short, id]) => `${short}: ${(byTeam.get(id) ?? []).join(", ")}`).join("; ");
}

/** How often a reader may answer: the checks have several rules, and fixing one can trip another. */
export const MAX_ATTEMPTS = 3;

/** Runs the model on one creator's episode, with two retries on a failed check. */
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
  const system = systemPrompt(creator, gameweek, parseTranscript(check.transcript).some((line) => line.speaker), squadList(check));
  const messages: ModelMessage[] = [
    {
      role: "user",
      content: [{ type: "text", text: `Episode: ${episode.item.title}\n\nTranscript:\n${check.transcript}` }],
    },
  ];
  let usage = NO_USAGE;
  let lastErrors: string[] = [];

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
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
        certainty: parsed.data?.certainty,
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
  return { call: null, reason: `check failed: ${lastErrors.join(" ")}`, attempts: MAX_ATTEMPTS, usage };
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
