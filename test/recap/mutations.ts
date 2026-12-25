// Every way of making a published recap's cards say something false by
// changing one field: the sides of a score, a sign, a direction, another
// player, a neighbour's figure. mutations.test.ts requires the checker to
// refuse each. A change that happens to stay true is left out, by looking the
// new value up in the evidence itself, without the checker's code.

import type { RecapCard, RunKind } from "../../src/lib/recap/cards";
import { extractNumbers } from "../../src/lib/recap/numbers";
import type { RecapDraft } from "../../src/lib/recap/recap";
import { draftOf, type Published } from "./published";

export interface Mutation {
  /** "card 3 (matches) match 1: sides swapped" */
  what: string;
  group: string;
  edit: (draft: RecapDraft) => void;
}

type Row = Record<string, unknown>;

/** Every object in the evidence, with the player it is about. This gameweek's only. */
function rowsOf({ recap }: Published): { ref: string | null; key: string; row: Row }[] {
  const rows: { ref: string | null; key: string; row: Row }[] = [];
  const walk = (value: unknown, ref: string | null, key: string): void => {
    if (Array.isArray(value)) return value.forEach((v) => walk(v, ref, key));
    if (typeof value !== "object" || value === null) return;
    const row = value as Row;
    if ("stat" in row || (typeof row.gameweek === "number" && row.gameweek !== recap.gameweek)) return;
    const own = typeof row.ref === "string" ? row.ref : ref;
    rows.push({ ref: own, key, row });
    for (const [k, v] of Object.entries(row)) if (!/^season|^previousHigh$|^trend$|^table$/.test(k)) walk(v, own, k);
  };
  for (const e of recap.evidence) if (e.ok && e.tool !== "submit_recap") walk(e.result, null, "");
  return rows;
}

const RUN_FIELD: Record<RunKind, string> = {
  scoring: "gameweeksInARowWithAGoal", returns: "gameweeksInARowWithAGoalOrAssist", blanks: "gameweeksInARowBlanking", "no-minutes": "gameweeksInARowWithoutMinutes",
};

/** Mutations of the typed fields. */
export function fieldMutations(published: Published): Mutation[] {
  const { recap } = published;
  const rows = rowsOf(published);
  const valueOf = (ref: string, field: string) => new Set(rows.filter((r) => r.ref === ref && field in r.row).map((r) => r.row[field]));
  const valueOfRuns = (ref: string) => new Set(rows.filter((r) => r.ref === ref).flatMap(({ row }) => Object.entries(row).flatMap(([k, v]) => (k.includes("InARow") ? [v] : []))));
  const others = new Map(rows.flatMap((r) => (typeof r.row.player === "string" && typeof r.row.ref === "string" ? [[r.row.ref, r.row.player] as const] : [])));
  const points = (ref: string) => [...valueOf(ref, "points")][0] as number | undefined;
  const share = (ref: string) => parseFloat(String([...valueOf(ref, "ownership")][0]));
  const list: Mutation[] = [];

  recap.cards.forEach((card, c) => {
    const add = <T extends RecapCard["type"]>(type: T, at: string, how: string, edit: (card: Extract<RecapCard, { type: T }>) => void) =>
      list.push({ what: `card ${c + 1} (${type}) ${at}: ${how}`, group: `${type}: ${how}`, edit: (d) => edit(d.cards[c] as Extract<RecapCard, { type: T }>) });

    /** Points, on whatever holds them. */
    const forPoints = <T extends RecapCard["type"]>(type: T, at: string, given: number, neighbours: number[], set: (card: Extract<RecapCard, { type: T }>, n: number) => void) => {
      const tries: [string, number][] = [["points doubled", given * 2], ["points tripled", given * 3], ["points sign changed", -given], ["points one more", given + 1], ["points one fewer", given - 1], ...neighbours.map((n): [string, number] => ["a neighbour's points", n])];
      for (const [how, n] of tries) if (n !== given && !Object.is(n, -0)) add(type, at, how, (x) => set(x, n));
    };

    switch (card.type) {
      case "numbers":
        card.items.forEach((item, i) => {
          const value = extractNumbers(item.value)[0].value;
          add("numbers", `figure ${i + 1}`, "one more", (x) => void (x.items[i].value = String(value + 1)));
          card.items.forEach((other, j) => {
            // "Top score" is said of the top manager as well as the top player.
            const stillTrue = /^top score/i.test(item.label) && /score/i.test(other.label) && !/average/i.test(other.label);
            if (j !== i && other.value !== item.value && !stillTrue) add("numbers", `figure ${i + 1}`, "a neighbour's figure", (x) => void (x.items[i].value = other.value));
          });
        });
        break;
      case "captaincy": {
        forPoints("captaincy", "player", card.points, [], (x, n) => void (x.points = n));
        for (const [ref, name] of others) {
          if (ref === card.ref || points(ref) === undefined || Number.isNaN(share(ref))) continue;
          // Another player with everything else right about them.
          add("captaincy", `player ${name}`, "another player", (x) => void Object.assign(x, { player: name, ref, points: points(ref), ownership: share(ref), tiles: undefined, badge: undefined, text: undefined }));
        }
        if (card.ownership !== undefined) add("captaincy", "ownership", "ownership changed", (x) => void (x.ownership = Math.round((card.ownership! - 1.1) * 10) / 10));
        card.tiles?.forEach((tile, i) => {
          const value = extractNumbers(tile.value)[0].value;
          add("captaincy", `tile ${i + 1}`, "tile one more", (x) => void (x.tiles![i].value = String(value + 1)));
          add("captaincy", `tile ${i + 1}`, "tile sign changed", (x) => void (x.tiles![i].value = `-${value}`));
          add("captaincy", `tile ${i + 1}`, "captain for Triple Captain", (x) => void (x.tiles![i].label = /triple/i.test(tile.label) ? "as captain" : "as Triple Captain"));
          card.tiles!.forEach((other, j) => {
            if (j !== i && other.value !== tile.value) add("captaincy", `tile ${i + 1}`, "a neighbour's tile", (x) => void (x.tiles![i].value = other.value));
          });
          if (tile.player && points(tile.ref!) !== points(card.ref)) add("captaincy", `tile ${i + 1}`, "given to the captain", (x) => void Object.assign(x.tiles![i], { player: undefined, ref: undefined }));
        });
        break;
      }
      case "players":
        card.players.forEach((p, i) => {
          const near = card.players.filter((o) => o !== p);
          forPoints("players", `player ${i + 1}`, p.points, near.map((o) => o.points), (x, n) => void (x.players[i].points = n));
          for (const o of near) {
            add("players", `player ${i + 1}`, "a neighbour's ref", (x) => void (x.players[i].ref = o.ref));
            if (o.points !== p.points) add("players", `player ${i + 1}`, "a neighbour's name and ref", (x) => void Object.assign(x.players[i], { player: o.player, ref: o.ref }));
            if (o.ownership !== undefined && o.ownership !== p.ownership) add("players", `player ${i + 1}`, "a neighbour's ownership", (x) => void (x.players[i].ownership = o.ownership));
          }
          if (p.ownership !== undefined) {
            add("players", `player ${i + 1}`, "ownership changed", (x) => void (x.players[i].ownership = Math.round((p.ownership! + 0.1) * 10) / 10));
            for (const before of valueOf(p.ref, "ownershipBefore")) {
              const n = parseFloat(String(before));
              if (n !== p.ownership) add("players", `player ${i + 1}`, "ownership from before the transfers", (x) => void (x.players[i].ownership = n));
            }
          }
        });
        break;
      case "matches":
        card.matches.forEach((m, i) => {
          const [home, away] = m.score.split("-").map(Number);
          if (home !== away) add("matches", `match ${i + 1}`, "score reversed", (x) => void (x.matches[i].score = `${away}-${home}`));
          add("matches", `match ${i + 1}`, "sides swapped", (x) => void Object.assign(x.matches[i], { home: m.away, away: m.home }));
          add("matches", `match ${i + 1}`, "sides and score swapped", (x) => void (x.matches[i] = { home: m.away, away: m.home, score: `${away}-${home}` }));
          add("matches", `match ${i + 1}`, "a goal more", (x) => void (x.matches[i].score = `${home + 1}-${away}`));
          for (const { row } of rows) {
            if (typeof row.score !== "string" || row.home === m.home) continue;
            if (row.score !== m.score) add("matches", `match ${i + 1}`, "another match's score", (x) => void (x.matches[i].score = row.score as string));
            add("matches", `match ${i + 1}`, "another match's away side", (x) => void (x.matches[i].away = row.away as string));
          }
        });
        break;
      case "transfers":
        card.moves.forEach((m, i) => {
          const at = `move ${i + 1}`;
          add("transfers", at, "direction flipped", (x) => void (x.moves[i].direction = m.direction === "in" ? "out" : "in"));
          add("transfers", at, "net transfers one more", (x) => void (x.moves[i].netTransfers = m.netTransfers + 1));
          for (const o of card.moves) {
            if (o === m) continue;
            add("transfers", at, "a neighbour's net transfers", (x) => void Object.assign(x.moves[i], { netTransfers: o.netTransfers, direction: o.direction }));
            if (o.minutes !== undefined && m.minutes !== undefined && o.minutes !== m.minutes) add("transfers", at, "a neighbour's minutes", (x) => void (x.moves[i].minutes = o.minutes));
          }
          if (m.points !== undefined) forPoints("transfers", at, m.points, card.moves.flatMap((o) => (o !== m && o.points !== undefined ? [o.points] : [])), (x, n) => void (x.moves[i].points = n));
          if (m.minutes !== undefined) add("transfers", at, "minutes changed", (x) => void (x.moves[i].minutes = m.minutes === 0 ? 90 : m.minutes! - 1));
          // Any kind of run at any length the player doesn't have.
          for (const kind of Object.keys(RUN_FIELD) as RunKind[]) {
            const real = valueOf(m.ref, RUN_FIELD[kind]);
            // The lengths of the player's other runs, which are the ones a mix-up would give, and a few more.
            const lengths = new Set([2, 3, ...[...valueOfRuns(m.ref)].map(Number)].filter((n) => n >= 2));
            for (const gameweeks of lengths) {
              if (!real.has(gameweeks)) add("transfers", at, `a run of ${kind} they didn't have`, (x) => void (x.moves[i].run = { kind, gameweeks }));
            }
          }
        });
        break;
      case "notes":
        card.items.forEach((n, i) => {
          if (n.points === undefined || !n.ref) return;
          forPoints("notes", `note ${i + 1}`, n.points, card.items.flatMap((o) => (o.points !== undefined && o !== n ? [o.points] : [])), (x, p) => void (x.items[i].points = p));
          const other = card.items.find((o) => o !== n && o.ref && o.points !== n.points);
          if (other) add("notes", `note ${i + 1}`, "a neighbour's name and ref", (x) => void Object.assign(x.items[i], { player: other.player, ref: other.ref }));
        });
        break;
    }
  });
  return list;
}

/** Where a recap's free text is, and how to change it. */
function textsOf(draft: RecapDraft): { at: string; text: string; set: (d: RecapDraft, text: string) => void }[] {
  const out: { at: string; text: string; set: (d: RecapDraft, text: string) => void }[] = [{ at: "headline", text: draft.headline, set: (d, t) => void (d.headline = t) }];
  draft.cards.forEach((card, c) => {
    const visit = (value: unknown, path: (string | number)[]): void => {
      if (typeof value === "string") {
        if (!["title", "text", "badge", "detail", "label"].includes(String(path.at(-1)))) return;
        out.push({
          at: `card ${c + 1} (${card.type}) ${path.join(" ")}`,
          text: value,
          set: (d, t) => {
            const parent = path.slice(0, -1).reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], d.cards[c]);
            (parent as Record<string, unknown>)[path.at(-1)!] = t;
          },
        });
      } else if (Array.isArray(value)) value.forEach((v, i) => visit(v, [...path, i]));
      else if (typeof value === "object" && value !== null) for (const [k, v] of Object.entries(value)) visit(v, [...path, k]);
    };
    visit({ ...card, evidence: undefined }, []);
  });
  return out;
}

/** Words turned into their opposites. */
const OPPOSITES: [RegExp, string][] = [
  [/\bblanks\b(?! in a row)/, "hauls"],
  [/\bblanked\b/, "hauled"],
  [/\bhauled\b/, "blanked"],
  [/\b(beat|beats)\b/, "lost to"],
  [/\bwin (over|at)\b/, "defeat $1"],
  [/\bdefeat (to|at)\b/, "win $1"],
  [/\b(won)\b/, "lost"],
  [/\bdid not play\b/, "scored twice"],
  [/\bscored twice\b/, "did not play"],
  [/\bmost-captained\b/, "most vice-captained"],
];

/** One change to the free text: each number one more, and each of the words above turned round. */
export function textMutations({ recap }: Published): Mutation[] {
  return textsOf(draftOf(recap)).flatMap(({ at, text, set }): Mutation[] => {
    const numbers = extractNumbers(text).flatMap((t): Mutation[] => {
      if (t.kind === "gameweek" || t.kind === "season" || !/^\d+$/.test(t.text)) return [];
      const changed = `${text.slice(0, t.start)}${t.value + 1}${text.slice(t.end)}`;
      return [{ what: `${at}: "${changed}"`, group: "text: a number one more", edit: (d) => set(d, changed) }];
    });
    const words = OPPOSITES.flatMap(([pattern, to]): Mutation[] => {
      const changed = text.replace(pattern, to);
      return changed === text ? [] : [{ what: `${at}: "${changed}"`, group: "text: the opposite", edit: (d) => set(d, changed) }];
    });
    return [...numbers, ...words];
  });
}
