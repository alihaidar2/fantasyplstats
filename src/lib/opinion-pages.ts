// What the Second opinions page (/players/opinions/) shows: every source the
// build has, reading the same players for the next gameweek, on one scale of
// three levels (src/lib/stats/opinions.ts). Each source is a function here
// that returns an OpinionSource, or null when the build doesn't have it: to
// add one (another group of managers, say), write its function and put it in
// buildSources. The page, the table, the cards and the lists follow the list.
//
// Figures come from the builders the other pages use, so they are the same
// figures. Pure; relative imports, not `@/`, so the Vitest tests can import it.

import type { CreatorCallsFile } from "./creators/calls";
import { tallyPlayers } from "./creators/consensus";
import { CREATORS } from "./creators/sources";
import { teamStats } from "./creators/team-stats";
import type { ManagerTeams } from "./creators/teams";
import { currentGameweek, formatUpdatedAt, type Availability, type DeadlineArchive, type Snapshot } from "./fpl";
import { nextProjections } from "./projection-pages";
import { seasonOf } from "./recap/context";
import { PATHS } from "./site";
import { hubPlayers } from "./stats/players-hub";
import {
  agreedPlayers,
  callView,
  disagree,
  movedView,
  oddOnesOut,
  placesInPosition,
  placeView,
  shareView,
  worthDiscussing,
  type View,
} from "./stats/opinions";
import { BACKTEST, publish } from "./stats/projections";

const DOCS = "https://github.com/alihaidar2/fantasyplstats/blob/master/docs";

/** One source's reading of one player. */
export interface Reading {
  view: View;
  /** For ordering within this source only: bigger is stronger. Null without a reading. */
  strength: number | null;
  /** The figure in the table ("4th", "18/28", "24.7%"). */
  figure: string;
  /** A second line where there is room ("4.3 pts"). */
  detail: string;
  /** The same as a sentence, for the cards. */
  fact: string;
  /** The part of it a player's own page doesn't already show, for the line there. */
  line?: string;
}

export interface OpinionSource {
  id: string;
  /** In a sentence: "elite managers". */
  name: string;
  /** Column heading, and what it says in full. */
  heading: string;
  title: string;
  /** What it is, how it is turned into a level, how fresh it is, and what this site's tests found. */
  about: string;
  rule: string;
  fresh: string;
  tested: string;
  links: { label: string; href: string }[];
  read: (playerId: number) => Reading;
}

/** One table row: [id, name, club, position, FPL's news or null, one tuple per source, code]. Compact: it is a client component's props. */
export type OpinionRow = [id: number, name: string, club: string, position: number, availability: Availability | null, readings: OpinionCell[], code: number];
export type OpinionCell = [view: View, strength: number | null, figure: string, detail: string];

export interface OpinionFigurehead {
  id: number;
  code: number;
  name: string;
  club: string;
  position: number;
  availability: Availability | null;
}

export interface DisagreementCard extends OpinionFigurehead {
  /** "High with the model, low with elite managers and the crowd". */
  title: string;
  facts: { source: string; view: View; text: string }[];
}

export interface OpinionsPage {
  gameweek: number;
  updated: string;
  sources: Omit<OpinionSource, "read">[];
  rows: OpinionRow[];
  /** Players in the table that sources disagree on. */
  split: number;
  /** Players every source with a reading has high. */
  agreed: OpinionFigurehead[];
  apart: DisagreementCard[];
  /** The line on each player's own page, by id: what that page doesn't already say. */
  lines: ReadonlyMap<number, string>;
}

export interface OpinionContent {
  managerTeams?: ManagerTeams | null;
  creatorCalls?: readonly CreatorCallsFile[];
  /** The deadline archive's record of the next gameweek, for FPL's own expected points. */
  deadlineRecord?: DeadlineArchive | null;
}

type Element = Snapshot["bootstrap"]["elements"][number];

interface Context {
  snapshot: Snapshot;
  season: string;
  /** The gameweek the readings are for. */
  gameweek: number;
  /** Every player in the game, as the places on player pages count them. */
  elements: Element[];
  position: ReadonlyMap<number, number>;
  managerTeams: ManagerTeams | null;
  creatorCalls: readonly CreatorCallsFile[];
  deadlineRecord: DeadlineArchive | null;
}

const POSITIONS: Record<number, string> = { 1: "goalkeepers", 2: "defenders", 3: "midfielders", 4: "forwards" };
const NUMBER = new Intl.NumberFormat("en-GB");
const COMPACT = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 0 });
const NONE: Reading = { view: null, strength: null, figure: "–", detail: "", fact: "" };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const signed = (n: number, format: (n: number) => string) => (n === 0 ? "0" : `${n > 0 ? "+" : "−"}${format(Math.abs(n))}`);
const ORDINALS = new Intl.PluralRules("en-GB", { type: "ordinal" });
const ordinal = (n: number) => `${n}${{ zero: "th", one: "st", two: "nd", few: "rd", many: "th", other: "th" }[ORDINALS.select(n)]}`;
const list = (items: readonly string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** A forecast (expected points by player) read by its place in the position. */
function forecastReader(context: Context, values: ReadonlyMap<number, number>, on: string, extra: (id: number) => string = () => "") {
  const places = placesInPosition(
    context.elements.flatMap((e) => (values.has(e.id) ? [{ id: e.id, position: e.element_type, value: values.get(e.id)! }] : [])),
  );
  return (id: number): Reading => {
    const place = places.get(id);
    if (!place) return NONE;
    const position = context.position.get(id)!;
    const value = values.get(id)!;
    return {
      view: placeView(place, position, value),
      strength: -place.place,
      figure: ordinal(place.place),
      detail: `${value.toFixed(1)} pts`,
      fact: `${ordinal(place.place)} of ${place.of} ${POSITIONS[position]} on ${on} (${value.toFixed(1)})${extra(id)}.`,
      line: `${ordinal(place.place)} of ${place.of} ${POSITIONS[position]}`,
    };
  };
}

const FORECAST_RULE = "High: in its top 6 goalkeepers, 15 defenders, 15 midfielders or 9 forwards. Low: outside twice that.";

function modelSource(context: Context): OpinionSource | null {
  const projections = nextProjections(context.snapshot);
  if (!projections || projections.gameweek !== context.gameweek) return null;
  const published = new Map(projections.players.map((p) => [p.id, publish(p)]));
  const read = forecastReader(context, new Map([...published].map(([id, p]) => [id, p.points])), "expected points", (id) => {
    const start = published.get(id)!.startChance;
    return start === null ? "; his club has no match" : `, with a ${Math.round(start * 100)}% start chance`;
  });
  const { model, form } = BACKTEST;
  return {
    id: "model",
    name: "the model",
    heading: "Model",
    title: "This site's expected points for the gameweek: his place in his position",
    about: "This site's own expected points and start chance.",
    rule: FORECAST_RULE,
    fresh: `Worked out from the data of ${formatUpdatedAt(context.snapshot.generatedAt)}. It can't see team news beyond FPL's own flags.`,
    tested: `Over ${BACKTEST.gameweeks} past gameweeks it ranked players better than form did (${model.spearman.value.toFixed(2)} against ${form.spearman.value.toFixed(2)}, where 1 is perfect), and still explained only ${Math.round(model.explained.value * 100)}% of the difference between their scores. Places close together are often a tenth of a point apart.`,
    links: [{ label: "How it has done", href: PATHS.projections }],
    read,
  };
}

/**
 * FPL's own expected points. The snapshot leaves them out on purpose, so they
 * come from the deadline archive's record of the next gameweek, which exists
 * once its first capture is made (up to three days before the deadline) and
 * the build has a checkout of the data branch.
 */
function fplSource(context: Context): OpinionSource | null {
  const { deadlineRecord: record } = context;
  if (!record || record.season !== context.season || record.gameweek !== context.gameweek) return null;
  const values = new Map(record.players.flatMap((p) => (p.epNext === null ? [] : [[p.id, p.epNext] as const])));
  if (![...values.values()].some((v) => v > 0)) return null;
  return {
    id: "fpl",
    name: "FPL's figure",
    heading: "FPL",
    title: "FPL's own expected points for the gameweek: his place in his position",
    about: "The expected points the official game shows for each player.",
    rule: FORECAST_RULE,
    fresh: `As FPL had it at ${formatUpdatedAt(record.generatedAt)}. FPL doesn't say how it is made; it moves closely with form.`,
    tested: "Not judged yet: only one past gameweek could be checked. This site saves it before every deadline and grades it beside its own.",
    links: [{ label: "The graded record", href: `${PATHS.projections}#record` }],
    read: forecastReader(context, values, "FPL's own expected points"),
  };
}

const SHARE_RULE = "High: a quarter or more own him. Low: fewer than one in ten.";

function eliteSource(context: Context): OpinionSource | null {
  const { managerTeams } = context;
  if (!managerTeams || managerTeams.season !== context.season) return null;
  const { gameweek, managers, ownership, bought, sold } = teamStats(managerTeams);
  if (managers === 0) return null;
  const owners = new Map(ownership.map((o) => [o.element, o.owned]));
  const buys = new Map(bought.map((b) => [b.element, b.count]));
  const sales = new Map(sold.map((s) => [s.element, s.count]));
  return {
    id: "elite",
    name: "elite managers",
    heading: "Elite",
    title: `How many of the ${managers} tracked managers own him`,
    about: `The real teams of ${managers} well-known managers with strong records.`,
    rule: SHARE_RULE,
    fresh: `Their teams at the Gameweek ${gameweek} deadline. What they have done since isn't public until the next one, so this column can't show this week's moves. The second line is what they bought and sold for Gameweek ${gameweek}.`,
    tested: "Players at least two of them bought this season did no better in the next gameweek than the crowd's most-bought (4.3 points against 5.3, over 15 gameweeks: a small sample). Counting their ownership did improve this site's transfer ideas.",
    links: [
      { label: "Elite teams", href: PATHS.creatorTeams },
      { label: "The transfer ideas test", href: `${DOCS}/transfer-ideas-evidence.md` },
    ],
    read: (id) => {
      const owned = owners.get(id) ?? 0;
      const moves = [
        buys.has(id) && `${buys.get(id)} bought`,
        sales.has(id) && `${sales.get(id)} sold`,
      ].filter((m): m is string => Boolean(m));
      return {
        view: shareView(owned, managers),
        strength: owned,
        figure: `${owned}/${managers}`,
        detail: moves.join(", "),
        fact: `${owned === 0 ? "None" : owned} of ${managers} elite managers ${owned === 1 ? "owns" : "own"} him${moves.length ? `; ${moves.join(" and ")} him for Gameweek ${gameweek}` : ""}.`,
      };
    },
  };
}

function creatorSource(context: Context): OpinionSource | null {
  // Only calls for the gameweek ahead: last week's say nothing about it.
  const calls = context.creatorCalls.find((f) => f.season === context.season && f.gameweek === context.gameweek)?.calls ?? [];
  if (!calls.length) return null;
  const count = (pick: Parameters<typeof tallyPlayers>[1]) => new Map(tallyPlayers(calls, pick).map((p) => [p.id, p.count]));
  const buying = count((c) => c.transfersIn);
  const selling = count((c) => c.transfersOut);
  const captaining = count((c) => (c.captain ? [c.captain] : []));
  // A creator who buys and captains the same player counts once.
  const backing = count((c) => [...c.transfersIn, ...(c.captain ? [c.captain] : [])]);
  const final = calls.filter((c) => c.status === "final").length;
  const early = calls.length - final;
  const stage = [final && plural(final, "final team"), early && plural(early, "set of early thoughts", "sets of early thoughts")].filter(Boolean).join(" and ");
  return {
    id: "creators",
    name: "creators",
    heading: "Creators",
    title: `How many of ${calls.length} creators are buying or captaining him (+), and selling him (−)`,
    about: "What FPL creators say they are doing this gameweek, from their free podcasts.",
    rule: "High: more are buying or captaining him than selling. Low: more are selling. No reading when nobody named him, which isn't a view against him: they name only their own moves.",
    fresh: `${calls.length} of ${CREATORS.length} tracked creators so far: ${stage}. Early thoughts often change before the deadline.`,
    tested: "Too few of their gameweeks have been graded to judge them. That needs at least a full season.",
    links: [{ label: "Creator calls", href: PATHS.creators }],
    read: (id) => {
      const buys = buying.get(id) ?? 0;
      const captains = captaining.get(id) ?? 0;
      const backs = backing.get(id) ?? 0;
      const sells = selling.get(id) ?? 0;
      const view = callView(backs, sells);
      if (view === null) return { ...NONE, fact: `None of the ${calls.length} creators with a call has named him.` };
      const parts = [buys && `${buys} buying`, captains && `${captains} captaining`, sells && `${sells} selling`].filter((p): p is string => Boolean(p));
      return {
        view,
        strength: backs - sells,
        figure: [backs && `+${backs}`, sells && `−${sells}`].filter(Boolean).join(" "),
        detail: parts.join(", "),
        fact: `Of ${plural(calls.length, "creator")}: ${parts.join(", ")}.`,
        line: `creators: ${parts.join(", ")}`,
      };
    },
  };
}

function crowdSource(context: Context): OpinionSource | null {
  const { events } = context.snapshot.bootstrap;
  const players = new Map(
    context.elements.map((e) => [e.id, { owned: Number(e.selected_by_percent) || 0, net: e.transfers_in_event - e.transfers_out_event }]),
  );
  if (![...players.values()].some((p) => p.owned > 0)) return null;
  const since = currentGameweek(events);
  // Before the first deadline nobody has made a transfer, and FPL ranks nobody.
  const managers = events.find((e) => e.id === since)?.ranked_count ?? 0;
  return {
    id: "crowd",
    name: "the crowd",
    heading: "Crowd",
    title: "Share of all FPL managers who own him, and net transfers since the last deadline",
    about: "Every FPL manager: who owns him, and who is buying and selling.",
    rule: `${SHARE_RULE} One level up or down when a net 1% of all managers have bought or sold him since the last deadline.`,
    fresh: `Ownership and transfers at ${formatUpdatedAt(context.snapshot.generatedAt)}${since ? `, counted since the Gameweek ${since} deadline` : ""}. Ownership includes teams nobody looks after any more.`,
    tested: `The most-owned XI scored ${BACKTEST.templateXi.value.toFixed(1)} points a gameweek over ${BACKTEST.gameweeks} past gameweeks, against ${BACKTEST.model.xiPoints.value.toFixed(1)} for an XI picked fresh each week from the model.`,
    links: [
      { label: "Template team", href: PATHS.template },
      { label: "Price changes", href: PATHS.prices },
    ],
    read: (id) => {
      const p = players.get(id);
      if (!p) return NONE;
      return {
        view: movedView(shareView(p.owned, 100), p.net, managers),
        strength: p.owned,
        figure: `${p.owned.toFixed(1)}%`,
        detail: managers ? signed(p.net, (n) => COMPACT.format(n).toLowerCase()) : "",
        fact: `${p.owned.toFixed(1)}% of all managers own him${managers ? `, and a net ${NUMBER.format(Math.abs(p.net))} have ${p.net < 0 ? "sold" : "bought"} him since the last deadline` : ""}.`,
      };
    },
  };
}

/** Every source this build has, in the page's order. */
function buildSources(context: Context): OpinionSource[] {
  return [modelSource(context), eliteSource(context), creatorSource(context), crowdSource(context), fplSource(context)].filter(
    (s): s is OpinionSource => s !== null,
  );
}

/** How many players the band names on each side. */
export const BAND_LENGTH = 4;

/**
 * The page's data, or null when it has nothing to compare: no next gameweek,
 * or fewer than two sources for it.
 */
export function buildOpinionsPage(snapshot: Snapshot, { managerTeams = null, creatorCalls = [], deadlineRecord = null }: OpinionContent = {}): OpinionsPage | null {
  const { bootstrap } = snapshot;
  const gameweek = bootstrap.events.find((e) => e.is_next)?.id;
  if (gameweek === undefined) return null;
  // Other element types are managers.
  const elements = bootstrap.elements.filter((e) => POSITIONS[e.element_type]);
  const context: Context = {
    snapshot,
    season: seasonOf(snapshot),
    gameweek,
    elements,
    position: new Map(elements.map((e) => [e.id, e.element_type])),
    managerTeams,
    creatorCalls,
    deadlineRecord,
  };
  const sources = buildSources(context);
  if (sources.length < 2) return null;

  const hubPlayer = hubPlayers(bootstrap);
  // Status "u" is a player who has left: he keeps his place in the count and nothing else.
  const players = elements.filter((e) => e.status !== "u").map((e) => {
    const player = hubPlayer(e);
    const readings = sources.map((s) => s.read(e.id));
    return { ...player, readings, owned: player.ownership, views: readings.map((r) => r.view), strengths: readings.map((r) => r.strength) };
  });
  const listed = players.filter(worthDiscussing).sort((a, b) => b.owned - a.owned || a.id - b.id);
  // A player FPL has ruled out isn't a judgement call, so the lists leave him to the table.
  const mayPlay = listed.filter((p) => p.availability?.chance !== 0);

  const figurehead = (p: (typeof players)[number]): OpinionFigurehead => ({ id: p.id, code: p.code, name: p.name, club: p.team, position: p.positionId, availability: p.availability });
  const names = (indexes: readonly number[]) => list(indexes.map((i) => sources[i].name));

  return {
    gameweek,
    updated: snapshot.generatedAt,
    sources: sources.map(({ id, name, heading, title, about, rule, fresh, tested, links }) => ({ id, name, heading, title, about, rule, fresh, tested, links })),
    rows: listed.map((p) => [
      p.id,
      p.name,
      p.team,
      p.positionId,
      p.availability,
      p.readings.map((r): OpinionCell => [r.view, r.strength, r.figure, r.detail]),
      p.code,
    ]),
    split: listed.filter((p) => disagree(p.views)).length,
    agreed: agreedPlayers(mayPlay).slice(0, BAND_LENGTH).map(figurehead),
    apart: oddOnesOut(mayPlay, sources.length).map(({ player, source, view, against }) => ({
      ...figurehead(player),
      title: view === 1 ? `High with ${names([source])}, low with ${names(against)}` : `Low with ${names([source])}, high with ${names(against)}`,
      facts: player.readings.map((r, i) => ({ source: sources[i].heading, view: r.view, text: r.fact })),
    })),
    // Only under the model's figures, which the line is about; FPL's place is left to this page.
    lines: new Map(
      players.flatMap((p) => {
        const text = sources.flatMap((s, i) => (s.id !== "fpl" && p.readings[i].line ? [p.readings[i].line!] : [])).join("; ");
        return sources[0].id === "model" && text ? [[p.id, text] as const] : [];
      }),
    ),
  };
}
