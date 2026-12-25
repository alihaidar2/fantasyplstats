// A card's own fields against the same fields of the tool results it cites:
// the points a player scored (not his doubled captain score), which side
// scored what, whether the net transfers were in or out, what a run was a run
// of, who was most captained. checker.ts also reads every figure as a
// sentence; that finds a made-up number, and this finds a true one in the
// wrong place. Each problem names the right figure when the results have it.

import { formatCount, formatPercent, runPhrase, type RecapCard, type RunKind } from "./cards";
import { BLANK_TO, HAUL_FROM } from "./claims";
import type { GameweekFacts, PlayerFacts, RunMeaning } from "./gameweek-facts";
import type { NameIndex } from "./names";
import { extractNumbers } from "./numbers";

export interface FieldIssue {
  /** As in cardStatements: "player 1", "match 2", "move 1 run". */
  at: string;
  message: string;
}

const RUN_MEANING: Record<RunKind, RunMeaning> = { scoring: "scoring", returns: "returns", blanks: "blanks", "no-minutes": "no-minutes" };

const idOf = (ref: string | undefined) => (ref ? Number(ref.slice(1)) : null);
const or = (values: Iterable<number>, format: (n: number) => string = formatCount) => [...values].map(format).join(" or ");
const pointsOf = (n: number) => `${formatCount(n)} ${Math.abs(n) === 1 ? "point" : "points"}`;

/** The gameweek figures a label on the numbers card can mean: which results it has to match, and what to call it. Null: not one of these. */
function labelled(label: string, facts: GameweekFacts, share: boolean): { values: Iterable<number>; what: string } | null {
  const chips = [...facts.chips.keys()].filter((name) => new RegExp(`\\b${name}s?\\b`, "i").test(label));
  if (/\bchips?\b/i.test(label) && chips.length === 0) return null;
  if (chips.length > 0) {
    const chip = facts.chips.get(chips[0])!;
    return { values: share ? chip.share : chip.played, what: `${chips[0]} ${share ? "share of managers" : "plays"}` };
  }
  if (share) return null;
  if (/\baverage\b/i.test(label)) return { values: facts.averageScore, what: "average score" };
  if (/\bplayers?\b.*\bscore\b/i.test(label)) return { values: facts.topScorerPoints, what: "top player's score" };
  if (/\b(?:highest|best)\b.*\bscore\b/i.test(label)) return { values: facts.highestScore, what: "highest manager score" };
  if (/\btop\b.*\bscore\b/i.test(label)) {
    return { values: /\bmanager/i.test(label) ? facts.highestScore : new Set([...facts.topScorerPoints, ...facts.highestScore]), what: "top score" };
  }
  if (/\bhauls?\b/i.test(label)) return { values: facts.hauls, what: "number of double-figure hauls" };
  if (/\bdefensive contributions?\b/i.test(label)) return { values: facts.defensiveContributions, what: "number of defensive contributions" };
  if (/^(?:total )?transfers\b/i.test(label)) return { values: facts.transfersMade, what: "number of transfers" };
  if (/^(?:total )?goals\b/i.test(label)) return { values: facts.goals, what: "number of goals" };
  if (/^matches\b/i.test(label)) return { values: facts.matches, what: "number of matches" };
  return null;
}

/**
 * What is wrong with a card's fields. `cited` is what the results it cites say
 * and `all` what every result says. A field the results have nothing on is
 * left to the sentence checks, except a match, a direction and a run, which
 * have to be there.
 */
export function checkCardFields(card: RecapCard, cited: GameweekFacts, all: GameweekFacts, names: NameIndex): FieldIssue[] {
  const issues: FieldIssue[] = [];
  const say = (at: string, message: string) => issues.push({ at, message });
  const player = (ref: string | undefined): PlayerFacts | undefined => {
    const id = idOf(ref);
    return id === null ? undefined : (cited.players.get(id) ?? all.players.get(id));
  };
  const points = (at: string, name: string, ref: string | undefined, given: number) => {
    const own = player(ref)?.points;
    if (!own?.size || own.has(given)) return;
    const times = [2, 3].find((n) => given !== 0 && [...own].some((p) => p * n === given));
    say(
      at,
      `${name} scored ${or(own, pointsOf)} this gameweek, not ${formatCount(given)}. ` +
        (times ? `${formatCount(given)} is the score ${times === 2 ? "doubled for a captain" : "tripled for a Triple Captain"}: points is the player's own score, and the multiplied one goes in a captaincy tile.` : "Give the points a tool returned, with a minus sign if they are below zero."),
    );
  };
  const minutes = (at: string, name: string, ref: string | undefined, given: number) => {
    const own = player(ref)?.minutes;
    if (own?.size && !own.has(given)) say(at, `${name} played ${or(own)} minutes this gameweek, not ${formatCount(given)}.`);
  };
  const ownership = (at: string, name: string, ref: string | undefined, given: number) => {
    const own = player(ref)?.ownership;
    if (own?.size && ![...own].some((o) => Math.abs(o - given) < 0.051)) say(at, `${name} was owned by ${or(own, formatPercent)}, not ${formatPercent(given)}. Give the ownership at this gameweek's deadline.`);
  };

  switch (card.type) {
    case "numbers":
      card.items.forEach((item, i) => {
        const token = extractNumbers(item.value)[0];
        const known = token && labelled(item.label, all, token.kind === "percent");
        if (!known) return;
        const values = [...known.values];
        if (values.length === 0 || values.some((v) => Math.abs(v - token.value) <= (token.unit === 1 ? 1e-9 : token.unit / 2 + 1e-9))) return;
        say(`figure ${i + 1}`, `"${item.value} ${item.label}": the ${known.what} is ${or(values, token.kind === "percent" ? formatPercent : formatCount)}. Match the figure to its label.`);
      });
      break;
    case "captaincy": {
      const captains = cited.mostCaptained.size ? cited.mostCaptained : all.mostCaptained;
      const id = idOf(card.ref)!;
      if (captains.size > 0 && !captains.has(id)) {
        say("player", `The captaincy card is for the most-captained player, and that was not ${card.player}: it was p${[...captains].join(" or p")}. Put ${card.player} on a tile or a players card instead.`);
      } else if (captains.size === 0) {
        say("player", `No result says who was most captained, so there can be no captaincy card. Call captaincy or gameweek_summary and cite it, or leave the card out.`);
      }
      points("player", card.player, card.ref, card.points);
      if (card.ownership !== undefined) ownership("ownership", card.player, card.ref, card.ownership);
      card.tiles?.forEach((tile, i) => {
        const token = extractNumbers(tile.value)[0];
        // A count of managers ("1,787,071 Triple Captains", "12 of 18") is no player's score.
        if (!token || !/^\s*[-−]?\d+\s*$/.test(tile.value) || /manager|creator/i.test(tile.label) || token.kind !== "plain" || token.value >= 1000 || !/captain|armband|doubled|tripled/i.test(tile.label)) return;
        const times = /triple/i.test(tile.label) ? 3 : 2;
        const name = tile.player ?? card.player;
        const own = player(tile.player ? tile.ref : card.ref)?.points;
        const given = /^\s*[-−]/.test(tile.value) ? -token.value : token.value;
        if (!own?.size || [...own].some((p) => p * times === given)) return;
        say(`tile ${i + 1}`, `"${tile.value} ${tile.label}": ${name} scored ${or(own, pointsOf)}, which made ${or([...own].map((p) => p * times))} ${times === 3 ? "as Triple Captain" : "as captain"}.`);
      });
      break;
    }
    case "players":
      card.players.forEach((p, i) => {
        points(`player ${i + 1}`, p.player, p.ref, p.points);
        if (p.ownership !== undefined) ownership(`player ${i + 1} ownership`, p.player, p.ref, p.ownership);
      });
      // "Popular picks that blanked" is said of everyone on the card.
      if (/\bblanked\b/i.test(card.title) || /\bhauled\b/i.test(card.title)) {
        const blanked = /\bblanked\b/i.test(card.title);
        const wrong = card.players.filter((p) => (blanked ? p.points > BLANK_TO : p.points < HAUL_FROM));
        if (wrong.length > 0) {
          say("title", `"${card.title}" is not true of ${wrong.map((p) => `${p.player} (${pointsOf(p.points)})`).join(" or ")}: a blank is ${BLANK_TO} points or fewer, a haul ${HAUL_FROM} or more. Change the title, or move them to another card.`);
        }
      }
      break;
    case "matches":
      card.matches.forEach((m, i) => {
        const [homeId, awayId] = [names.lookupTeam(m.home), names.lookupTeam(m.away)];
        const [home, away] = m.score.split("-").map(Number);
        if (cited.results.some((r) => r.homeId === homeId && r.awayId === awayId && r.home === home && r.away === away)) return;
        const real = all.results.find((r) => (r.homeId === homeId && r.awayId === awayId) || (r.homeId === awayId && r.awayId === homeId));
        say(
          `match ${i + 1}`,
          real
            ? `${m.home} ${m.score} ${m.away}: the result was ${real.text}, home side first. Copy the home club, the away club and the score as the tool gave them, and cite that result.`
            : `${m.home} ${m.score} ${m.away}: no result has these two clubs playing each other this gameweek.`,
        );
      });
      break;
    case "transfers":
      card.moves.forEach((m, i) => {
        const at = `move ${i + 1}`;
        const facts = player(m.ref);
        const net = facts?.netTransfersIn ?? new Set<number>();
        const signed = m.direction === "in" ? m.netTransfers : -m.netTransfers;
        if (!net.has(signed)) {
          say(
            at,
            net.size
              ? `${m.player} had ${or(net, (n) => `${formatCount(Math.abs(n))} net transfers ${n < 0 ? "out" : "in"}`)}, not ${formatCount(m.netTransfers)} ${m.direction}.`
              : `No result gives ${m.player}'s net transfers this gameweek. Call transfer_story or player_story and cite it.`,
          );
        }
        if (m.points !== undefined) points(`${at} points`, m.player, m.ref, m.points);
        if (m.minutes !== undefined) minutes(`${at} minutes`, m.player, m.ref, m.minutes);
        if (m.run) {
          const known = facts?.runs.get(RUN_MEANING[m.run.kind]);
          if (!known?.has(m.run.gameweeks)) {
            say(
              `${at} run`,
              known?.size
                ? `"${m.player} ${runPhrase(m.run.kind, m.run.gameweeks)}": that run is ${or(known)}${known.has(0) ? " (it is not live)" : ""}. Give the run player_story returned for that kind, or leave it out.`
                : `"${m.player} ${runPhrase(m.run.kind, m.run.gameweeks)}": no result gives a run of that kind for ${m.player}. Call player_story and cite it, or leave the run out.`,
            );
          }
        }
      });
      break;
    case "notes":
      card.items.forEach((n, i) => {
        if (n.player && n.points !== undefined) points(`note ${i + 1} points`, n.player, n.ref, n.points);
      });
      break;
  }
  return issues;
}
