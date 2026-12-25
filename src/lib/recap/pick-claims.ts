// Checks what a recap says about the tracked managers and the creators
// (picks.ts). The general rules in checker.ts tie a number to a player and a
// stat, which is not enough here: "12 of the 18 tracked managers captained
// Haaland" is a count, a total, a group, an action and a player that must all
// belong together. So these statements are allowed only in fixed forms, read
// back into those five parts and compared with one row of a cited result:
//
//   Haaland was captained by 12 of the 18 tracked managers.
//   12 of the 18 tracked managers captained Haaland.          (or "him")
//   Ben Crellin captained Semenyo. / Semenyo was captained by Ben Crellin.
//   Haaland was named captain by 8 of the 9 creators.
//   3 of the 9 creators named Barnes as a buy.                (or "as a sale")
//
// Any other mention of either group, or of one of the people, is rejected,
// and so is anything else a sentence adds beyond the player's own gameweek,
// or adds that the results contradict ("... and blanked").
//
// So is a claim about some of the game's managers that nothing could back:
// "everyone else captained Barnes", "six of them sold him", "top managers
// avoided Haaland". Plain talk of owners and sellers ("the managers who sold
// him", "many managers owned him") is the recap's own and stays.
// This holds with no such data too: then no form can be right.

import type { NameMention, PersonMention } from "./names";
import { BLANK_TO, HAUL_FROM } from "./claims";
import type { PlayerFacts } from "./gameweek-facts";
import { fold } from "./names";
import { GROUP_ACTIONS, PICK_GROUPS, type PickAction, type PickGroupName } from "./picks";

/** One player's picks by one group, read from a tool result. */
export interface PickRow {
  playerId: number;
  group: PickGroupName;
  of: number;
  counts: Partial<Record<PickAction, number>>;
  names: Partial<Record<PickAction, string[]>>;
}

/** Reads a `picks` object (pickFact in picks.ts). Null when it isn't one. */
export function readPickFact(value: Record<string, unknown>, playerId: number): PickRow | null {
  const group = PICK_GROUPS.find((g) => g === value.group);
  if (!group || typeof value.of !== "number") return null;
  const row: PickRow = { playerId, group, of: value.of, counts: {}, names: {} };
  for (const action of GROUP_ACTIONS[group]) {
    const count = value[action];
    if (typeof count === "number") row.counts[action] = count;
    const by = value[`${action}By`];
    if (Array.isArray(by)) row.names[action] = by.filter((n): n is string => typeof n === "string");
  }
  return row;
}

/** Titles that say what a card is about and claim nothing. */
export const NEUTRAL_PICK_TITLES: Record<PickGroupName, string> = {
  "tracked managers": "What the tracked managers did",
  creators: "What the creators said",
};

const WORD_NUMBERS =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ");
const NUM = `(?:\\d{1,3}|${WORD_NUMBERS.slice(1).join("|")})`;
const numberOf = (text: string) => (/^\d/.test(text) ? Number(text) : WORD_NUMBERS.indexOf(text.toLowerCase()));

/** Words that make a sentence one about either group. */
const TRIGGER = new RegExp(
  [
    String.raw`\btracked\b`,
    String.raw`\belites?\b(?=\s+(?:fpl\s+)?(?:managers?|teams?|squads?|names?|group|players))`,
    String.raw`\bthe\s+elites?\b(?=\s*(?:[.,;:]|$|(?:all|had|have|captain|own|b[ou]ught|buy|sold|sell|back|trust)))`,
    String.raw`\b(?:expert|famous|well-known|pro)\s+(?:fpl\s+)?managers?\b`,
    String.raw`(?<!\b(?:chance|goal)[\s-])\bcreators?\b`,
    String.raw`\b(?:influencers?|podcast\w*|pundits?|experts?)\b`,
    // "12 of the 18 managers": no FPL figure is written like that.
    String.raw`\b(?:of|all)\s+(?:of\s+)?(?:the\s+)?${NUM}\s+(?:fpl\s+)?managers\b`,
  ].join("|"),
  "i",
);

/** A sentence that carries on about whoever the last one was about. */
const CARRIES_ON = /\b(?:they|them|their|theirs|the others?|the rest|the remaining)\b/i;

/**
 * Everything else such a sentence may say: how the player did. Figures are
 * checked by the ordinary rules. No "not", no feelings, no reasons.
 */
const PLAIN_WORDS = new Set(
  (
    "a an and but while who he his was were is the this that in for on it at before deadline gameweek " +
    "scored returned returning hauled blanked blank got point points pts goal goals assist assists bonus clean sheet sheets minutes played also"
  ).split(" "),
);

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");

/** What a sentence claims: who, what and whom, with where it says so. */
interface Claim {
  start: number;
  end: number;
  group: PickGroupName;
  action: PickAction;
  by: { count: number; of: number } | { names: string[]; only: boolean };
}

const VERBS: Record<PickGroupName, (object: string, by: string) => { pattern: string; action: PickAction | null }[]> = {
  "tracked managers": (object, by) => [
    { pattern: `(?<verb>owned|captained|bought|sold)\\s+by\\s+${by}`, action: null },
    { pattern: `${by}\\s+(?<verb>owned|captained|bought|sold)\\s+${object}`, action: null },
  ],
  creators: (object, by) => [
    { pattern: `(?:named|called)\\s+(?:as\\s+)?(?:(?:the|their)\\s+)?captain\\s+by\\s+${by}`, action: "captain" },
    { pattern: `${by}\\s+(?:named|called)\\s+${object}\\s+(?:as\\s+)?(?:(?:the|their)\\s+)?captain`, action: "captain" },
    { pattern: `(?:named|called)\\s+as\\s+a\\s+(?<verb>buy|sale)\\s+by\\s+${by}`, action: null },
    { pattern: `${by}\\s+(?:named|called)\\s+${object}\\s+as\\s+a\\s+(?<verb>buy|sale)`, action: null },
  ],
};
const NOUN: Record<PickGroupName, string> = { "tracked managers": "tracked\\s+managers?", creators: "creators?" };

// ─── Claims about managers in no form at all ────────────────────────────────

/**
 * What a manager does with a player. Most of these are everyday verbs too
 * ("kept clean sheets", "dropped points", "gave little"), so they count only
 * with a player straight after them. Players' names are read as "him" here.
 */
const PLAYER = String.raw`him(?!['’]s?\b)`;
/** "Kept him quiet", "picked him out": what a defence or a team-mate does. */
const ON_THE_PITCH = String.raw`(?!\s+(?:quiet|under|out|off|up|down|at bay|in check|waiting|guessing|honest|scoreless|goalless|from|to)\b)`;
const PICKS = String.raw`(?:(?:own(?:s|ed)?|b[ou]ys?|bought|sells?|sold|back(?:s|ed)?|avoid(?:s|ed)?|trust(?:s|ed)?|tip(?:s|ped)?|shun(?:s|ned)?|ignor(?:es?|ed)|drops?|dropped|keeps?|kept|brought in|bring in|moved on|went (?:for|with|without)|had|have|has|chose|picks?|picked|benched)\s+${PLAYER}${ON_THE_PITCH}|captained\b(?!\s+(?:his|their|the)\s+(?:side|team|club|country)\b)|captains?\s+${PLAYER}|(?:g[ai]ves?|hand(?:s|ed)?)\s+${PLAYER}\s+(?:the|their)\s+(?:armband|captaincy)|(?:g[ai]ves?|hand(?:s|ed)?|put)\s+the(?:ir)?\s+armband\s+(?:to|on)\s+${PLAYER}|named\s+${PLAYER}\s+(?:as\s+)?(?:their\s+)?captain)`;
/** The same said of the player: "sold by all of them". */
const PICKED_BY = String.raw`(?:captained|owned|bought|sold|backed|avoided|trusted|tipped|shunned|ignored|dropped|kept|picked|benched)`;
const CAPTAINED = String.raw`(?:captain(?:s|ed)?|(?:handed|gave|put|trusted)\s+(?:\S+\s+){0,3}armband|named\s+\S+\s+(?:as\s+)?captain)`;
/** Who: a share or a number of some group that no tool returns. */
const TOTAL = String.raw`(?:(?<!\bof )all(?: of (?:them|these|those))?|every(?:one|body)(?: else)?|every \S+|each(?: of (?:them|these))?|both(?: of them)?|none(?: of (?:them|these|the others))?|neither(?: of them)?|nobody(?: else)?|no one(?: else)?|(?:the |most of the |all the )?(?:others|rest(?! of))|the other ${NUM}|(?:only |just )?${NUM} (?:of (?:them|these|those|the others)|others))`;
const SHARE = String.raw`(?:most|many|several|some|few|plenty|half|two thirds|(?:a|one) (?:third|quarter|fifth)|the majority|a minority)`;
const BEST = String.raw`(?:top|best|better|elite|leading|biggest|big|famous|well-known|sharp(?:est|er)?|smart(?:est|er)?|savvy|savviest|shrewd(?:est)?|good|proven|expert|serious|high-ranking|highly ranked)`;
const PEOPLE = String.raw`(?:managers?(?!\s+scores?\b)|judges?|names|minds|squads|teams|accounts)`;
/** Up to four words that don't start something new, or make the player the one it was done to ("both were bought"). */
const NEAR = String.raw`(?:\s+(?!(?:and|but|while|as|who|that|when|after|before|is|are|was|were|been|being|got)\b)[\p{L}\p{N}'’-]+){0,4}?\s+`;

const VAGUE = [
  // "Everyone else captained him", "six of them sold him".
  new RegExp(String.raw`\b${TOTAL}${NEAR}${PICKS}`, "iu"),
  // "Avoided by all of them".
  new RegExp(String.raw`\b${PICKED_BY}\s+(?:as captain\s+)?by\s+(?:only\s+|just\s+|nearly\s+|almost\s+)?(?:the\s+)?(?:${TOTAL}|(?:${SHARE}\s+(?:of\s+)?(?:the\s+)?)?(?:fpl\s+)?${BEST}\s+(?:fpl\s+)?${PEOPLE})(?![\p{L}-])`, "iu"),
  // FPL never says how many captained anyone, so no share of managers can be checked.
  new RegExp(String.raw`\b${SHARE}\s+(?:of\s+)?(?:all\s+)?(?:the\s+)?(?:fpl\s+)?(?:managers|squads|teams|owners)${NEAR.replace("{0,4}", "{0,2}")}${CAPTAINED}\b`, "iu"),
  new RegExp(String.raw`\bcaptained\s+by\s+(?:nearly\s+|almost\s+)?${SHARE}\b`, "iu"),
  // "Top managers owned him", "the big names avoided him".
  new RegExp(String.raw`\b${BEST}\s+(?:fpl\s+)?${PEOPLE}${NEAR}${PICKS}`, "iu"),
  // More than half of the game's managers: no result can say so of a move or a captain.
  new RegExp(String.raw`(?<![\p{L}-])most(?:\s+of\s+them)?(?:\s+(?:fpl\s+)?managers)?\s+(?:(?:captained|bought|sold|backed|avoided|trusted|dropped|kept|picked|benched)|went (?:for|with|without))\s+${PLAYER}${ON_THE_PITCH}`, "iu"),
  // "Many captained him": the same, however few.
  new RegExp(String.raw`(?<![\p{L}-])(?:${SHARE}|(?:hardly|scarcely|barely) any(?:one|body)|(?:almost|nearly) (?:nobody|no one|everyone|everybody))\s+(?:captained\s+${PLAYER}|(?:gave|handed)\s+${PLAYER}\s+the\s+armband|(?:gave|handed)\s+the\s+armband\s+to\s+${PLAYER})`, "iu"),
  /\b(?:youtubers?|bloggers?|streamers?|analysts?|insiders?|tipsters?|content (?:makers?|producers?)|tracker of note)\b/iu,
];

/** "Many" is at least this many net transfers: about one manager in a hundred. */
const MANY_FROM = 100_000;
/**
 * "Many sold him": FPL gives net transfers, which back it when enough more
 * went out than in. Returns the net transfers in when they say otherwise.
 * Without a player named, or with nothing on his transfers, there is nothing
 * to hold it against, and it passes as plain talk.
 */
function wrongCrowd(masked: string, players: readonly (PlayerFacts | undefined)[]): number | null {
  const said = new RegExp(String.raw`(?<![\p{L}-])(?:many|plenty|thousands|hundreds of thousands)(?:\s+of)?(?:\s+(?:fpl\s+)?(?:managers|owners))?\s+(bought|sold)\s+${PLAYER}`, "iu").exec(masked);
  if (!said || players.length !== 1 || !players[0]) return null;
  const way = said[1].toLowerCase() === "bought" ? 1 : -1;
  const net = [...players[0].netTransfersIn];
  return net.length > 0 && net.every((n) => n * way < MANY_FROM) ? net[0] : null;
}

/** The sentence with each player's name as "him". */
function maskPlayers(text: string, players: readonly { start: number; end: number }[]): string {
  let masked = text;
  for (const p of [...players].sort((a, b) => b.start - a.start)) masked = `${masked.slice(0, p.start)}him${masked.slice(p.end)}`;
  return masked;
}

/** What a word says a player did, and whether the results contradict it. */
const ADDED: [RegExp, (p: PlayerFacts) => boolean][] = [
  [/\bblank(?:ed)?\b/i, (p) => all(p.points, (n) => n > BLANK_TO)],
  [/\bhauled\b/i, (p) => all(p.points, (n) => n < HAUL_FROM)],
  [/\breturn(?:ed|ing)\b/i, (p) => all(p.outcome, (o) => /blanked|no goal or assist|did not play/.test(o))],
  [/\bplayed\b/i, (p) => all(p.minutes, (n) => n === 0)],
  [/\b(?:a|the)\s+goal\b|\bscored(?=\s*(?:$|[.,;]|and\b|again\b))/i, (p) => all(p.goals, (n) => n === 0)],
  [/\b(?:an|the)\s+assist\b/i, (p) => all(p.assists, (n) => n === 0)],
  [/\bclean sheet\b/i, (p) => all(p.cleanSheets, (n) => n === 0)],
];
function all<T>(values: ReadonlySet<T>, test: (value: T) => boolean): boolean {
  return values.size > 0 && [...values].every(test);
}

/** Every statement in the sentence that is in one of the forms. `player` is the player's name as written there. */
function readClaims(sentence: string, player: string | null, people: readonly string[]): Claim[] {
  const claims: Claim[] = [];
  const object = `(?:${player ? `${escape(player)}|` : ""}him)`;
  const some = people.length ? `(?:${people.map(escape).join("|")})` : null;
  const subjects = (group: PickGroupName) => [
    `(?:(?:only|just)\\s+)?(?<count>${NUM}|none)\\s+of\\s+(?:the\\s+)?(?<of>${NUM})\\s+${NOUN[group]}`,
    `all\\s+(?:of\\s+)?(?:the\\s+)?(?<all>${NUM})\\s+${NOUN[group]}`,
    ...(some ? [`(?<only>(?:only|just)\\s+)?(?<names>${some}(?:(?:,\\s+|,?\\s+and\\s+)${some})*)`] : []),
  ];
  for (const group of PICK_GROUPS) {
    for (const by of subjects(group)) {
      for (const { pattern, action } of VERBS[group](object, by)) {
        for (const match of sentence.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, "giu"))) {
          const g = match.groups ?? {};
          const total = g.of ?? g.all;
          claims.push({
            start: match.index,
            end: match.index + match[0].length,
            group,
            action: action ?? (g.verb.toLowerCase() as PickAction),
            by:
              total !== undefined
                ? { count: g.all ? numberOf(g.all) : g.count.toLowerCase() === "none" ? 0 : numberOf(g.count), of: numberOf(total) }
                : { names: people.filter((name) => new RegExp(escape(name), "iu").test(g.names)), only: Boolean(g.only) },
          });
        }
      }
    }
  }
  return claims.sort((a, b) => a.start - b.start);
}

const PHRASE: Record<PickAction, string> = {
  owned: "owned by",
  captained: "captained by",
  bought: "bought by",
  sold: "sold by",
  captain: "named captain by",
  buy: "named as a buy by",
  sale: "named as a sale by",
};
const countPhrase = (row: PickRow, action: PickAction) => `${PHRASE[action]} ${row.counts[action] || "none"} of the ${row.of} ${row.group}`;

export interface PickSentence {
  text: string;
  /** Where the sentence starts in the whole text; every offset below is in the whole text. */
  start: number;
  /** Players and clubs named in it, players narrowed to who they are. */
  mentions: readonly { mention: NameMention; ids: readonly number[] }[];
  people: readonly PersonMention[];
  /** Gameweeks and other figures named in it. */
  numbers: readonly { start: number; end: number; kind: string; value: number }[];
}

export interface PickVerdict {
  /** Parts of the text that were read as a statement, so its numbers need no other check. */
  spans: { start: number; end: number }[];
  issues: { code: string; message: string }[];
}

/**
 * Checks one sentence. Null when it isn't about either group. `previous` says
 * the sentence before it, in the same text, was.
 */
export function checkPickSentence(
  sentence: PickSentence,
  rows: readonly PickRow[],
  options: { gameweek: number; source: string; previous: boolean; players: ReadonlyMap<number, PlayerFacts> },
): PickVerdict | null {
  const { text, start } = sentence;
  const mentioned = TRIGGER.test(text) || sentence.people.length > 0;
  const named = sentence.mentions.filter((m) => m.mention.kind === "player");
  const masked = maskPlayers(text, named.map((m) => ({ start: m.mention.start - start, end: m.mention.end - start })));
  const vague = !mentioned && VAGUE.some((pattern) => pattern.test(masked));
  const crowd = mentioned ? null : wrongCrowd(masked, named.map((m) => (m.ids.length === 1 ? options.players.get(m.ids[0]) : undefined)));
  if (!mentioned && !vague && crowd === null && !(options.previous && CARRIES_ON.test(text))) return null;

  const spans: PickVerdict["spans"] = [];
  const issues: PickVerdict["issues"] = [];
  const reject = (code: string, message: string) => issues.push({ code, message });
  const shown = `"${text.trim()}"`;

  const players = sentence.mentions.filter((m) => m.mention.kind === "player");
  const ids = new Set(players.flatMap((m) => m.ids));
  const playerId = ids.size === 1 ? [...ids][0] : null;
  const name = players[0]?.mention.text ?? null;
  const theirs = rows.filter((r) => r.playerId === playerId);
  /** What the evidence would let this sentence say. */
  const allowed = theirs.flatMap((row) =>
    GROUP_ACTIONS[row.group].filter((a) => row.counts[a] !== undefined).map((a) => countPhrase(row, a)),
  );
  const suggestion =
    playerId !== null && allowed.length > 0
      ? ` For ${name} the evidence allows: ${allowed.map((a) => `"${a}"`).join(", ")}.`
      : " Give one player, and a count exactly as elite_managers or creator_calls returned it, or leave it out.";

  if (crowd !== null) {
    reject("pick-claim", `${shown}: ${name} had ${Math.abs(crowd).toLocaleString("en-GB")} net transfers ${crowd < 0 ? "out" : "in"}, which doesn't back that many managers did. Give the net transfers, or leave it out.`);
    return { spans, issues };
  }
  if (vague) {
    reject(
      "pick-claim",
      `${shown} says what a group of managers did, and no result can back it: FPL gives how many own a player and the net transfers, never who captained whom or what the best managers did. ` +
        `Give the ownership or net transfers a tool returned, or leave it out.${allowed.length > 0 ? suggestion : ""}`,
    );
    return { spans, issues };
  }
  if (!mentioned) {
    reject("pick-claim", `${shown} carries on about the managers or creators in the sentence before it. Say only what a tool returned about them, in a sentence of its own form.`);
    return { spans, issues };
  }

  const people = [...new Set(sentence.people.flatMap((p) => [p.name, fold(p.name)]))].sort((a, b) => b.length - a.length);
  const claims = readClaims(text, name, people);
  if (claims.length === 0 || playerId === null) {
    reject(
      "pick-claim",
      `${shown} mentions the tracked managers or the creators in a form that can't be verified. Name one player and write it like ` +
        `"Haaland was captained by 12 of the 18 tracked managers" or "Haaland was named captain by 8 of the 9 creators".${suggestion}`,
    );
    return { spans: claims.map((c) => ({ start: start + c.start, end: start + c.end })), issues };
  }

  for (const claim of claims) {
    spans.push({ start: start + claim.start, end: start + claim.end });
    const said = `"${text.slice(claim.start, claim.end)}"`;
    const candidates = theirs.filter((r) => r.group === claim.group && r.counts[claim.action] !== undefined);
    if (candidates.length === 0) {
      reject(
        "pick-not-in-evidence",
        `${said}: ${options.source} ${options.source.startsWith("the results") ? "have" : "has"} nothing on ${name} for the ${claim.group}. ` +
          `Call ${claim.group === "creators" ? "creator_calls" : "elite_managers"} with ${name} and cite it, or leave it out.`,
      );
      continue;
    }
    const by = claim.by;
    if ("count" in by) {
      if (candidates.some((r) => r.counts[claim.action] === by.count && r.of === by.of)) continue;
      reject("pick-mismatch", `${said} is wrong: ${name} was ${countPhrase(candidates[0], claim.action)}.`);
      continue;
    }
    const known = (r: PickRow) => (r.names[claim.action] ?? []).map(fold);
    const named = new Set(by.names.map(fold));
    if (candidates.some((r) => [...named].every((n) => known(r).includes(n)) && (!by.only || r.counts[claim.action] === named.size))) continue;
    const listed = candidates[0].names[claim.action] ?? [];
    reject(
      "pick-mismatch",
      `${said} is not what the evidence says: ${name} was ${countPhrase(candidates[0], claim.action)}` +
        `${listed.length ? `, and the only names given are ${listed.join(", ")}` : ", with no names given"}. Name nobody else for it.`,
    );
  }

  // What is left once the statements, names and figures are taken out may
  // only say how the player did.
  const cut = [
    ...spans,
    ...sentence.mentions.map((m) => m.mention),
    ...sentence.numbers,
  ];
  let rest = "";
  for (let i = 0; i < text.length; i++) rest += cut.some((c) => start + i >= c.start && start + i < c.end) ? " " : text[i];
  // "owned by 79.5%" is the player's own ownership, checked as a figure.
  for (const n of sentence.numbers) {
    if (n.kind !== "percent") continue;
    const at = n.start - start;
    const before = /\bowned\s+by\s+$/i.exec(rest.slice(0, at));
    if (before) rest = rest.slice(0, before.index) + " ".repeat(at - before.index) + rest.slice(at);
  }
  const extra = [...new Set((rest.match(/[\p{L}][\p{L}'’-]*/gu) ?? []).filter((w) => !/^['’]?s$/i.test(w) && !PLAIN_WORDS.has(w.toLowerCase())))];
  if (extra.length > 0) {
    reject(
      "pick-claim",
      `${shown} says more about the tracked managers or the creators than the data does (${extra.map((w) => `"${w}"`).join(", ")}). ` +
        `Keep the sentence to the statement itself and the player's own points, goals or assists.${suggestion}`,
    );
  }
  // "12 of the 18 tracked managers captained Haaland and scored 4 points": who scored?
  for (const claim of claims) {
    const active = !/\bby\b/i.test(text.slice(claim.start, claim.end));
    if (active && /^[\s,]*(?:and|but|then)\s+(?!(?:he|who|was)\b)\p{L}/iu.test(text.slice(claim.end))) {
      reject("pick-claim", `${shown} reads as if the managers or creators did what follows. Write "and he ...", or give it a sentence of its own.`);
    }
  }
  // True counts don't make the rest of the sentence true.
  const facts = options.players.get(playerId);
  for (const [pattern, wrong] of ADDED) {
    const word = pattern.exec(rest);
    // A figure beside the word ("scored 2 goals") is checked as a figure.
    if (!word || !facts || !wrong(facts)) continue;
    reject("wrong-outcome", `"${word[0].trim()}" in ${shown} is not what the results say of ${name}: ${[...facts.points].join(" or ")} points this gameweek. Say what a tool returned, or end the sentence at the count.`);
  }
  const other = sentence.numbers.find((n) => n.kind === "gameweek" && n.value !== options.gameweek);
  if (other) reject("pick-claim", `${shown} is about another gameweek: what the tools say about these managers and creators is for Gameweek ${options.gameweek} only.`);
  return { spans, issues };
}

/** One of the titles above, on a card that cites that group's data. Nothing else gets out of the check. */
export const isNeutralPickTitle = (text: string, rows: readonly PickRow[]) =>
  PICK_GROUPS.some((group) => text.trim() === NEUTRAL_PICK_TITLES[group] && rows.some((r) => r.group === group));
