// What a sentence says in words that the results can contradict: "Haaland
// blanks", "Ipswich Town thrash Brighton", "a run of 5 blanks", "his price
// fell". checker.ts asks here about each sentence, and about what a number in
// it means beyond its stat. A claim is refused only when the results say
// otherwise; one they have nothing on passes, and docs/recap-checks.md lists
// what is never looked at.

import { formatCount } from "./cards";
import { runOfField, type GameweekFacts, type PlayerFacts, type RunMeaning } from "./gameweek-facts";

export interface Named {
  start: number;
  end: number;
  text: string;
  ids: readonly number[];
}

export interface ClaimIssue {
  code: "wrong-outcome" | "wrong-result" | "wrong-captain" | "wrong-best";
  message: string;
}

// ─── What a run is a run of ─────────────────────────────────────────────────

const RUN_WORDS: [RegExp, readonly RunMeaning[]][] = [
  [/\bwithout (?:a |any )?(?:goals? or (?:an )?assists?|returns?)|\bno (?:goals? or (?:an )?assists?|returns?)/i, ["no-returns"]],
  [/\bgoals? or (?:an )?assists?|\bgoal involvements?|\breturn(?:s|ed|ing)?\b/i, ["returns", "scoring"]],
  [/\bwithout (?:minutes|playing|featuring|(?:playing )?a (?:single )?minute)|\b(?:did|has|have) ?(?:not|n['’]t) play|\bnot playing|\babsent|\bs[ia]ts? out|\bunused/i, ["no-minutes"]],
  [/\bblank/i, ["blanks"]],
  [/\bwithout (?:a goal|scoring)|\bgoalless/i, ["no-returns", "blanks"]],
  [/\bscor(?:e[ds]?|ing)\b|\bgoals?\b|\bnet(?:s|ted|ting)?\b(?! (?:transfers?|sales|buyers|sellers))/i, ["scoring"]],
  [/\bvice[- ]captain/i, ["vice-captained"]],
  [/\bcaptain|\barmband/i, ["captained"]],
  [/\bwinless|\bwithout a win/i, ["winless"]],
  [/\bunbeaten/i, ["unbeaten"]],
  [/\bwins?\b|\bwon\b|\bvictor/i, ["wins"]],
  [/\bdefeats?\b|\bloss(?:es)?\b|\blost\b/i, ["defeats"]],
];

function meaningsIn(text: string): Set<RunMeaning> {
  const found = new Set<RunMeaning>();
  let rest = text;
  for (const [pattern, meanings] of RUN_WORDS) {
    const all = new RegExp(pattern.source, "gi");
    if (!all.test(rest)) continue;
    for (const m of meanings) found.add(m);
    // Taken out, so "without a goal or assist" isn't read as goals too.
    rest = rest.replace(new RegExp(pattern.source, "gi"), " ");
  }
  return found;
}

const OVER = /\b(?:end(?:s|ed|ing)?|over|snap(?:s|ped)?|halt(?:s|ed)?|stop(?:s|ped)?|br(?:eak|eaks|oke|oken)|after|until|came to|previous|before)\b/i;
const RUN_LABEL: Record<RunMeaning, string> = {
  scoring: "gameweeks in a row with a goal", returns: "gameweeks in a row with a goal or assist", "no-returns": "gameweeks in a row without a goal or assist",
  blanks: "blanks in a row", minutes: "gameweeks in a row with minutes", "no-minutes": "gameweeks in a row without minutes", captained: "gameweeks in a row as most captained",
  "vice-captained": "gameweeks in a row as most vice-captained", wins: "wins in a row", unbeaten: "matches unbeaten", winless: "matches without a win", defeats: "defeats in a row",
};

/** The words "in a row" and the like close to a number, whichever side they are. */
export const isRun = (before: string, after: string) =>
  /^(?:st|nd|rd|th)?[\s-]*(?:[\p{L}'’]+\s+){0,4}(?:in a row|running|in succession|on the bounce|on the spin)\b/iu.test(after) ||
  /^(?:st|nd|rd|th)\s+(?:game)?week\b/i.test(after) ||
  /^(?:st|nd|rd|th)?[\s-]+(?:straight|consecutive|successive)\b/i.test(after) ||
  /^-(?:game(?:week)?|week|match)\b[^.;]*\b(?:run|streak)\b/i.test(after) ||
  /\b(?:run|streak) of\s+$/i.test(before);

/** The part of a sentence around a position, up to the nearest comma, dash or joining word. */
function clauseAt(sentence: string, at: number): string {
  const breaks = [...sentence.matchAll(/[,;:()]|\s[–—-]\s|\b(?:and|but|while|as|yet|though|although)\b/gi)];
  const from = breaks.filter((b) => b.index + b[0].length <= at).at(-1);
  const to = breaks.find((b) => b.index >= at);
  return sentence.slice(from ? from.index + from[0].length : 0, to?.index);
}

export interface FigureContext {
  sentence: string;
  /** Where the number is in the sentence. */
  at: number;
  before: string;
  after: string;
}

/** A figure in the results, as far as its meaning goes. */
export interface Figure {
  field: string;
  stats: readonly string[];
  /** The number as the results have it, sign and all. */
  raw: number;
  text: string;
  chip: string | null;
}

/** Up, down or neither, from the words of a clause. */
function direction(text: string): number {
  const up = /\b(?:r[io]s(?:e[sn]?|ing)|up|climb\w*|gain\w*|increas\w*|jump\w*|risers?)\b/i.test(text);
  const down = /\b(?:f[ae]ll(?:s|ing|en|ers?)?|dr[oi]p\w*|down|slid\w*|dip\w*|decreas\w*|lost|loses|cut)\b/i.test(text);
  return up === down ? 0 : up ? 1 : -1;
}

/** In or out, from the words nearest a count of transfers; 0 when they don't say. */
function flow({ before, after, sentence, at }: FigureContext): number {
  const next = after.slice(0, 40);
  if (/^\s*(?:more |further )?(?:net )?(?:transfers?|moves?) out\b|^\s*(?:net )?(?:sales|sellers|sold)\b|^\s*managers (?:who )?sold\b/i.test(next)) return -1;
  if (/^\s*(?:more |further )?(?:net )?(?:transfers?|moves?) in\b|^\s*(?:net )?(?:buys|buyers|bought|signings)\b|^\s*managers (?:who )?bought\b/i.test(next)) return 1;
  if (/\bsold by\s+(?:\w+\s+)?$|\b(?:lost|shed)\s+(?:\w+\s+)?$/i.test(before)) return -1;
  if (/\bbought by\s+(?:\w+\s+)?$|\b(?:drew|gained|attracted)\s+(?:\w+\s+)?$/i.test(before)) return 1;
  const clause = clauseAt(sentence, at);
  const out = /\b(?:out|sold|sell(?:s|ers?|ing)?|sales)\b/i.test(clause);
  const into = /\b(?:bought|buy(?:s|ers?|ing)?)\b/i.test(clause);
  return out === into ? 0 : out ? -1 : 1;
}

/**
 * Why a figure that has the right number, stat, owner and gameweek still
 * isn't what the words say. Null when it is.
 */
export function misread(figure: Figure, context: FigureContext): string | null {
  const { sentence, at, before, after } = context;
  const minus = /(?:^|[^\p{L}\p{N}])[-−]$|\bminus\s+$/iu.test(before);
  if (figure.stats.includes("points") && figure.raw < 0 !== minus) {
    return figure.raw < 0 ? `the score was below zero: write ${figure.text} with its minus sign` : `the score was not below zero: write ${figure.text}`;
  }
  if (figure.field === "captainPoints" && !/captain|armband|doubled|double points/i.test(sentence)) {
    return `${figure.text} is the score doubled for a captain, not the player's own. Give the player's own points, or say it is what a captain earned`;
  }
  if (figure.field === "tripleCaptainPoints" && !/triple/i.test(sentence)) {
    return `${figure.text} is the score tripled for a Triple Captain, not the player's own. Give the player's own points, or say it is what a Triple Captain earned`;
  }
  const run = runOfField(figure.field);
  if (run) {
    const near = meaningsIn(clauseAt(sentence, at));
    const said = near.size ? near : meaningsIn(sentence);
    if (said.size > 0 && !said.has(run.meaning)) return `${figure.text} is ${RUN_LABEL[run.meaning]}, which is not what the words say`;
    if (run.ended && !OVER.test(sentence)) return `that run of ${figure.text} ended this gameweek: say that it ended`;
  }
  if (/^netTransfers/.test(figure.field)) {
    const real = Math.sign(figure.raw) * (figure.field.startsWith("netTransfersOut") ? -1 : 1);
    const said = flow(context);
    if (said !== 0 && real !== 0 && said !== real) return `those net transfers were ${real > 0 ? "in, not out" : "out, not in"}`;
  }
  if (/^priceChange/.test(figure.field)) {
    const real = /[1-9]/.test(figure.text) ? (/^[-−]/.test(figure.text) ? -1 : 1) : 0;
    const said = direction(clauseAt(sentence, at));
    if (said !== 0 && said !== real) return `the price ${real > 0 ? "rose" : real < 0 ? "fell" : "did not change"}`;
  }
  if (figure.chip && /\b(?:triple captain|bench boost|free hit|wildcard)/i.test(sentence)) {
    const names = (text: string) => (text.match(/\b(?:triple captain|bench boost|free hit|wildcard)/gi) ?? []).map((n) => n.toLowerCase());
    const direct = names(after.slice(0, 40).split(/[,.;]|\band\b/)[0]).slice(0, 1);
    const said = direct.length ? direct : names(before).length ? names(before).slice(-1) : names(sentence);
    if (!said.includes(figure.chip.toLowerCase())) return `that is the figure for ${figure.chip}`;
  }
  return null;
}

// ─── What a player or a club did ────────────────────────────────────────────

/** Words between a name and a verb that turn the verb round or give it another subject. */
const BLOCK =
  /\b(?:as|while|when|whose|who|after|before|end(?:s|ed)?|snap\w*|run|streak|without|not|never|no|avoid\w*|spared|from|until|despite|than|but|if|saw|see|watch\w*|left|made|makes?)\b|n['’]t\b|[.;!?]/i;
const every = (values: Iterable<number>, test: (n: number) => boolean) => {
  const list = [...values];
  return list.length > 0 && list.every(test);
};
/** Points under which nobody would call a score a haul, and the most that is a blank. */
export const HAUL_FROM = 8;
export const BLANK_TO = 2;

interface Outcome {
  pattern: RegExp;
  /** Whether the results contradict it. */
  wrong: (p: PlayerFacts) => boolean;
  /** Read as the name's own possession: "Barnes's haul". */
  noun?: boolean;
}
const OUTCOMES: Outcome[] = [
  { pattern: /\b(?:blank(?:s|ed)?|dr[ae]ws? a blank)\b(?! for .{0,30}\b(?:in a row|running))/gi, wrong: (p) => every(p.points, (n) => n > BLANK_TO) },
  { pattern: /\b(?:hauls?|hauled)\b/gi, wrong: (p) => every(p.points, (n) => n < HAUL_FROM), noun: true },
  { pattern: /\b(?:did(?: not|n['’]t) play|s[ia]ts? out|never got off the bench|missed out)\b/gi, wrong: (p) => every(p.minutes, (n) => n > 0) || (p.minutes.size === 0 && every(p.points, (n) => n > 0)) },
  { pattern: /\b(?:scored|scores|nets|netted|found the net|finds the net)\b(?=\s*(?:$|[.,;)]|again\b|once\b|in\b|at\b|for\b|against\b|and\b|as\b|to\b|his\b|the winner\b|too\b))/gi, wrong: (p) => every(p.goals, (n) => n === 0) },
  { pattern: /\b(?:assisted|provided an assist)\b(?=\s*(?:$|[.,;)]|again\b|in\b|at\b|for\b|against\b|and\b|as\b))/gi, wrong: (p) => every(p.assists, (n) => n === 0) },
];

const OBJECT_OF = /\b(?:who|whose|that)\s+\S+\s+$|\b(?:of|by|on|in|with|without|over|than|for|from|against|sold|bought|sell\w*|buy\w*|own\w*|kept|back\w*|trust\w*|captain\w*|bench\w*)\s+$/i;

/** The names a word is said of: the nearest before it, and any joined to that one ("Rogers, Raya and Groß"). */
function subjectsOf(sentence: string, at: number, players: readonly Named[], clubs: readonly Named[], noun: boolean): Named[] {
  const before = players.filter((p) => p.end <= at);
  const last = before.at(-1);
  if (!last || clubs.some((c) => c.start >= last.end && c.end <= at)) return [];
  const gap = sentence.slice(last.end, at);
  const owned = /^['’]s?\s/.test(gap);
  if (gap.length > 45 || (owned && !noun) || (!owned && BLOCK.test(gap)) || (owned && /\b(?:owner|seller|buyer|captain|manager|bandwagon|team)/i.test(gap))) return [];
  const group = [last];
  for (let i = before.length - 2; i >= 0; i--) {
    const joined = sentence.slice(before[i].end, group[0].start).replace(/\([^)]*\)/g, "");
    if (!/^\s*(?:,|,?\s*and)\s*$/i.test(joined)) break;
    group.unshift(before[i]);
  }
  // "Those who kept Barnes blanked": the name is what someone else did it with.
  return !noun && OBJECT_OF.test(sentence.slice(0, group[0].start)) ? [] : group;
}

const WIN = String.raw`(?:beat(?:s|en)?|thrash(?:es|ed|ing)?|thump(?:s|ed|ing)?|hammer(?:s|ed|ing)?|rout(?:s|ed|ing)?|crush(?:es|ed|ing)?|edg(?:e|es|ed|ing)(?: out| past)?|see(?:s|ing)? off|saw off|defeat(?:s|ed|ing)|overc[oa]me(?:s)?|s[iau]nk(?:s|ing)?|stun(?:s|ned|ning)?|demolish(?:es|ed|ing)?|humbl(?:e|es|ed|ing)|down(?:s|ed|ing))`;
const OBJECT = String.raw`\s+(?:\S+\s+){0,1}`;
const ends = (pattern: string) => new RegExp(`(?:${pattern})$`, "i");
const starts = (pattern: string) => new RegExp(`^(?:${pattern})`, "i");

/** What the words just before or after a club say of its match. */
const CLUB_BEFORE: [RegExp, "won" | "lost" | "drew"][] = [
  [ends(String.raw`\b(?:beaten|thrashed|thumped|hammered|routed|crushed|stunned|humbled|defeated|sunk|edged out)(?: \S+)? by\s+`), "won"],
  [ends(String.raw`\b(?:win|victory|won|triumph|winner|rout)\s+(?:\d{1,2}-\d{1,2}\s+)?(?:over|against|at|of|to)\s+`), "lost"],
  [ends(String.raw`\b(?:defeat|loss|lost|lose|loses|losing)\s+(?:\d{1,2}-\d{1,2}\s+)?(?:to|by|at|against|over)\s+`), "won"],
  [ends(String.raw`\b(?:draw|drew|draws|drawn)\s+(?:\d{1,2}-\d{1,2}\s+)?(?:with|at|against)\s+`), "drew"],
  [ends(String.raw`\b${WIN}\s+`), "lost"],
];
const CLUB_AFTER: [RegExp, "won" | "lost" | "drew"][] = [
  [starts(String.raw`\s+(?:were|was|are|get|got)\s+(?:\S+\s+)?(?:beaten|thrashed|thumped|hammered|routed|crushed|stunned|humbled|defeated|sunk)\b`), "lost"],
  [starts(String.raw`(?:['’]s?)?\s+(?:win|wins|won|victory|triumph)\b(?!\s*(?:\w+ )?(?:in a row|running))`), "won"],
  [starts(String.raw`(?:['’]s?)?\s+(?:defeat|loss|lose|loses|lost)\b(?!\s*(?:\w+ )?(?:in a row|running))`), "lost"],
  [starts(String.raw`(?:['’]s?)?\s+(?:drew|draw|draws)\b(?! a blank)`), "drew"],
];
const VERSUS = new RegExp(`^${OBJECT.replace("{0,1}", "{0,2}")}?${WIN}\\s+$`, "i");

/** Every claim in one sentence that the results contradict. `at` offsets are within the sentence. */
export function checkClaims(
  sentence: string,
  players: readonly Named[],
  clubs: readonly Named[],
  facts: GameweekFacts,
  options: { otherGameweek: boolean; quote: string },
): ClaimIssue[] {
  const issues: ClaimIssue[] = [];
  if (options.otherGameweek) return issues;
  const factsOf = (name: Named) => (name.ids.length === 1 ? facts.players.get(name.ids[0]) : undefined);

  for (const { pattern, wrong, noun } of OUTCOMES) {
    for (const match of sentence.matchAll(pattern)) {
      for (const name of subjectsOf(sentence, match.index, players, clubs, noun === true)) {
        const p = factsOf(name);
        if (!p || !wrong(p)) continue;
        const did = [
          p.points.size && `${[...p.points].map(formatCount).join(" or ")} points`,
          p.goals.size && `${Math.max(...p.goals)} goals`,
          p.assists.size && `${Math.max(...p.assists)} assists`,
          p.minutes.size && `${[...p.minutes].join(" or ")} minutes`,
        ].filter(Boolean);
        issues.push({
          code: "wrong-outcome",
          message: `"${match[0]}" ${options.quote} is not what the results say of ${name.text}: ${did.join(", ")} this gameweek. (A blank is ${BLANK_TO} points or fewer, a haul ${HAUL_FROM} or more.)`,
        });
      }
    }
  }

  // ── Results ──
  const said = new Map<Named, Set<"won" | "lost" | "drew">>();
  const claim = (club: Named, outcome: "won" | "lost" | "drew") => {
    if (club.ids.length === 1) said.set(club, (said.get(club) ?? new Set()).add(outcome));
  };
  const denied = (text: string) => /\b(?:not|never|without|fail\w*|could|no)\b(?:\s+\S+){0,2}\s*$|n['’]t(?:\s+\S+){0,1}\s*$/i.test(text);
  clubs.forEach((club, i) => {
    const before = sentence.slice(0, club.start);
    const after = sentence.slice(club.end);
    for (const [pattern, outcome] of CLUB_BEFORE) {
      const match = pattern.exec(before);
      if (!match) continue;
      if (!denied(before.slice(0, match.index)) && !/\ba blank\s/i.test(match[0])) claim(club, outcome);
      break;
    }
    const direct = CLUB_AFTER.find(([pattern]) => pattern.test(after));
    if (direct) claim(club, direct[1]);
    const next = clubs[i + 1];
    if (!next) return;
    const between = sentence.slice(club.end, next.start);
    if (VERSUS.test(between) && !BLOCK.test(between)) claim(club, "won");
    // "Brentford 1-4 Newcastle": each club's own goals beside it.
    const score = /^\s+(\d{1,2})\s?[-–]\s?(\d{1,2})\s+$/.exec(between);
    if (score && club.ids.length === 1 && next.ids.length === 1) {
      const [a, b] = [Number(score[1]), Number(score[2])];
      const met = facts.results.filter((r) => [r.homeId, r.awayId].includes(club.ids[0]) && [r.homeId, r.awayId].includes(next.ids[0]));
      if (met.length > 0 && !met.some((r) => (r.homeId === club.ids[0] ? r.home === a && r.away === b : r.away === a && r.home === b))) {
        issues.push({ code: "wrong-result", message: `"${sentence.slice(club.start, next.end)}" ${options.quote} has the goals the wrong way round: the result was ${met.map((r) => r.text).join(" and ")}, home side first. Give each club its own goals.` });
      }
    }
  });
  for (const [club, outcomes] of said) {
    const own = facts.results.filter((r) => r.homeId === club.ids[0] || r.awayId === club.ids[0]);
    if (own.length === 0) continue;
    const real = new Set(
      own.map((r) => {
        const [scored, conceded] = r.homeId === club.ids[0] ? [r.home, r.away] : [r.away, r.home];
        return scored > conceded ? "won" : scored < conceded ? "lost" : "drew";
      }),
    );
    for (const outcome of outcomes) {
      if (real.has(outcome)) continue;
      issues.push({ code: "wrong-result", message: `The words ${options.quote} say that ${club.text} ${outcome}, but the result was ${own.map((r) => r.text).join(" and ")}. Say what happened, or leave the result out.` });
    }
  }

  // ── The most captained, and a best score ──
  for (const [pattern, right, what] of [
    [/\bmost[- ]captained\b|\bmost popular captain\b/i, facts.mostCaptained, "most-captained"],
    [/\bmost[- ]vice[- ]captained\b|\bmost popular vice[- ]captain\b/i, facts.mostViceCaptained, "most vice-captained"],
  ] as const) {
    if (!pattern.test(sentence) || right.size === 0 || players.length === 0) continue;
    if (players.some((p) => p.ids.some((id) => right.has(id)))) continue;
    issues.push({ code: "wrong-captain", message: `The words ${options.quote} make ${players.map((p) => p.text).join(" or ")} the ${what} player, and that was p${[...right].join(" or p")}. Name the right player, or drop the claim.` });
  }
  for (const match of sentence.matchAll(/\b(?:his|her|their) best (?:score |return |haul |gameweek )?(?:of|this|in) (?:the )?season\b/gi)) {
    const name = players.filter((p) => p.end <= match.index).at(-1);
    const flags = name && factsOf(name)?.bestScore;
    if (flags?.size && !flags.has(true)) issues.push({ code: "wrong-best", message: `"${match[0]}" ${options.quote}: this was not ${name!.text}'s best score of the season.` });
  }
  return issues;
}
