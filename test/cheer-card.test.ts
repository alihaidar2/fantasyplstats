import { describe, expect, it } from "vitest";
import type { GameweekFacts, PlayerState } from "../src/lib/stats/auto-subs";
import { cheerCard, cheerCardAlt, cheerCardHasFigures, cheerCardOptions, stoodAt, tableRoom, tableWindow, type CheerCardInput, type CheerPartId, type CheerPhase } from "../src/lib/stats/cheer-card";
import { layoutCheerCard } from "../src/lib/stats/cheer-card-layout";
import { decodeHistories, type TeamHistoryFile } from "../src/lib/stats/league-history";
import { cheerFor, liveLeague, type LeagueSeasons } from "../src/lib/stats/league-live";
import type { RivalPick, RivalTeam } from "../src/lib/stats/rivals";
import { CARD_COLOURS } from "../src/lib/stats/season-card-layout";
import type { PositionId } from "../src/lib/stats/tools";
import { checkOps, measure, type Text } from "./picture-check";

// A made-up league. Ids say the position (hundreds) and the club (the rest).
const position = (id: number) => Math.floor(id / 100) as PositionId;
const club = (id: number) => id % 100;
const GW = 18;
const LONG = "Muharemović-Papastathopoulos";
const NAMES = ["Expected Toulouse", "نجوم الملعب", "A very long team name that goes on and on and on FC United", "東京ユナイテッド ⚽️🔥", "Line\nBreak\tUnited", "Ctrl\u0007Alt\u202eDefeat", "מכבי השכונה", "W".repeat(60), "👨‍👩‍👧‍👦".repeat(20), " \u200f "];

const pool = { 1: [101, 102, 103], 2: [201, 202, 203, 204, 205, 206, 207], 3: [301, 302, 303, 304, 305, 306, 307], 4: [401, 402, 403, 404, 405] };
function league(size: number, mine = 0) {
  const teams = Array.from({ length: size }, (_, i): RivalTeam => {
    const take = (pos: 1 | 2 | 3 | 4, n: number) => Array.from({ length: n }, (_, k) => pool[pos][(i * (pos + 1) + k) % pool[pos].length]);
    const [g, d, m, f] = [take(1, 2), take(2, 5), take(3, 5), take(4, 3)];
    const eleven = [g[0], ...d.slice(0, 4), ...m.slice(0, 4), ...f.slice(0, 2)];
    const captain = eleven[5 + (i % 6)];
    return {
      entry: i + 1,
      team: NAMES[i % NAMES.length] + (i >= NAMES.length ? ` ${i}` : ""),
      rank: i + 1,
      total: 0,
      chip: i === 1 ? "3xc" : null,
      vice: eleven[1],
      picks: [...eleven.map((id): RivalPick => [id, id === captain ? (i === 1 ? 3 : 2) : 1]), ...[g[1], d[4], m[4], f[2]].map((id): RivalPick => [id, 0])],
    };
  });
  const files = teams.map((t): TeamHistoryFile => ({ entry: t.entry, weeks: [[GW - 1, 0, 0, 1000 - t.entry * 3, 0, 0, null]], chips: [] }));
  const seasons: LeagueSeasons = { teams: [...decodeHistories({ teams: files }).values()].map((history) => ({ history })), from: 1 };
  return { answer: { gameweek: GW, you: teams[mine], rivals: teams.filter((_, i) => i !== mine) }, seasons };
}

const everyone = Object.values(pool).flat();
const factsAt = (phase: CheerPhase): GameweekFacts => {
  const open = phase === "over" ? [] : phase === "before" ? everyone : everyone.filter((id) => club(id) > 2);
  return {
    state: (id): PlayerState => (open.includes(id) ? "pending" : "played"),
    left: (id) => open.includes(id),
    playing: (id) => phase === "playing" && club(id) === 3,
    cleanSheet: (id) => open.includes(id),
    canKeep: (id) => open.includes(id),
    inPlay: phase === "playing",
    over: phase === "over",
  };
};

function input(size: number, phase: CheerPhase, { mine = 0, against = null as number | null, seasons = true, at = Date.UTC(2026, 11, 27, 15, 42) as number | null } = {}): CheerCardInput {
  const { answer, seasons: read } = league(size, mine);
  const facts = factsAt(phase);
  const points = new Map(phase === "before" ? [] : everyone.filter((id) => !facts.left(id)).map((id) => [id, (id * 7) % 11]));
  const table = liveLeague(answer, points, facts, position, seasons ? read : null);
  return {
    cheer: cheerFor(answer, facts, position, club, { league: table, against }),
    league: table,
    gameweek: GW,
    phase,
    at,
    name: (id) => (id === 301 ? LONG : `Player ${id}`),
    club: (id) => `C${String(club(id)).padStart(2, "0")}`,
  };
}
const card = (given: CheerCardInput, without: CheerPartId[] = [], example = false) => cheerCard({ ...given, example, without: new Set(without) });
const check = (c: ReturnType<typeof card>, name = "") => checkOps(layoutCheerCard(c, measure), name);

describe("what the hub's picture says", () => {
  it("has the box's own lines and the table's own rows, read and not worked out", () => {
    const given = input(14, "playing", { mine: 2 });
    const c = card(given);
    expect(c.title).toBe("Who I'm cheering for");
    expect(c.team).toBe("A very long team name that goes on and on and on FC United");
    expect(c.counted).toBe("Gameweek 18, matches still to play");
    expect(c.cheer.map((l) => l.value)).toEqual(given.cheer.cheer.map((l) => `+${l.total}`));
    expect(c.fear.map((l) => l.value)).toEqual(given.cheer.fear.map((l) => `−${-l.total}`));
    expect(c.cheer).toHaveLength(3);
    expect(c.measure).toBe("gap to all 13 rivals, added up");
    const mine = given.league.rows.find((r) => r.yours)!;
    expect(c.table.find((r) => r?.yours)).toEqual({ place: String(mine.place), team: c.team, yours: true, gameweek: String(mine.points), total: mine.total!.toLocaleString("en-GB") });
    expect(c.columns).toEqual(["GW", "Total"]);
  });

  it("says when it was true, by the UK's clock, and that nothing on it is a forecast", () => {
    expect(stoodAt(Date.UTC(2026, 11, 27, 15, 42))).toBe("Sun 27 Dec, 15:42 UK time");
    // British Summer Time: an hour ahead of UTC.
    expect(stoodAt(Date.UTC(2027, 3, 3, 23, 30))).toBe("Sun 4 Apr, 00:30 UK time");
    expect(card(input(14, "playing")).note).toBe("As it stood Sun 27 Dec, 15:42 UK time. Live points with provisional bonus. Each line is one goal or clean sheet, not a forecast.");
    expect(card(input(14, "before")).note).toBe("As it stood Sun 27 Dec, 15:42 UK time. Teams as locked at the deadline. Each line is one goal or clean sheet, not a forecast.");
    expect(card(input(14, "over")).note).toBe("As it stood Sun 27 Dec, 15:42 UK time. Live points with provisional bonus.");
    for (const phase of ["before", "playing", "over"] as const) expect(cheerCardAlt(card(input(14, phase)))).not.toMatch(/chance|likely|probab|will win|predict|%/i);
  });

  it("is the table alone once every match is played", () => {
    const c = card(input(14, "over"));
    expect([c.title, c.counted]).toEqual(["My mini-league", "Gameweek 18, every match played"]);
    expect([c.cheer, c.fear]).toEqual([[], []]);
    expect(c.table).toHaveLength(14);
    expect(cheerCardOptions(c).map((o) => o.id)).toEqual(["team", "table"]);
  });

  it("names the one rival looked at, and a player's armband", () => {
    const given = input(14, "before", { against: 2 });
    const c = card(given);
    expect(c.measure).toBe("gap to \u2068نجوم الملعب\u2069");
    for (const line of [...c.cheer, ...c.fear]) expect(line.details[0]).toMatch(/^[+−]\d+ on \u2068نجوم الملعب\u2069/);
    const lines = [...card(input(5, "before")).cheer, ...card(input(5, "before", { mine: 1 })).cheer].map((l) => l.title);
    expect(lines.some((t) => t.endsWith("goal (my captain)"))).toBe(true);
    expect(lines.some((t) => t.endsWith("goal (my Triple Captain)"))).toBe(true);
  });

  it("gives each line's effect from the fullest wording to the shortest, all of them true to its swings", () => {
    const given = input(3, "before");
    const c = card(given);
    const line = given.cheer.cheer[0];
    const said = c.cheer[0].details;
    expect(said.length).toBeGreaterThan(0);
    const moved = line.swings.filter((s) => s.points !== 0);
    for (const detail of said) {
      const total = [...detail.matchAll(/([+−])(\d+) on (?:(\d+) rivals?|([^,]+?))(?=,|$)/g)].reduce((sum, [, sign, size, count, names]) => sum + (sign === "+" ? 1 : -1) * Number(size) * (count ? Number(count) : names.split("\u2068").length - 1), 0);
      expect(total, detail).toBe(line.total);
    }
    expect(moved.length).toBeGreaterThan(0);
  });

  it("keeps rivals' names to one line and to themselves: no line breaks, control characters or direction marks", () => {
    const c = card(input(10, "playing"));
    // Once the matches are over the whole table is on it.
    const names = card(input(10, "over")).table.flatMap((r) => (r ? [r.team] : []));
    expect(names).toContain("Line Break United");
    // A control character becomes a space, and a mark that turns the text round is dropped.
    expect(names).toContain("Ctrl AltDefeat");
    // A name with nothing in it that can be drawn still has a row.
    expect(names).toContain("A team");
    for (const text of [...names, ...[...c.cheer, ...c.fear].flatMap((l) => l.details)]) expect(text).not.toMatch(/[\n\t\u0000-\u001f\u202a-\u202e\u200e\u200f]/);
    expect(card({ ...input(10, "playing", { mine: 9 }) }).team).toBeNull();
  });

  it("leaves out what is unticked, and lists what can be", () => {
    const given = input(14, "playing", { mine: 2 });
    expect(cheerCardOptions(card(given)).map((o) => [o.id, o.label])).toEqual([
      ["team", "My team's name"],
      ["cheer", "Cheering for"],
      ["fear", "Hoping against"],
      ["table", "The table around me"],
    ]);
    const c = card(given, ["team", "fear", "table"]);
    expect([c.team, c.fear, c.table]).toEqual([null, [], []]);
    expect(c.cheer).toHaveLength(3);
    expect(cheerCardHasFigures(c)).toBe(true);
    expect(cheerCardHasFigures(card(given, ["cheer", "fear", "table"]))).toBe(false);
  });

  it("has no table before kick-off when no season could be read: it would be names alone", () => {
    const c = card(input(14, "before", { seasons: false }));
    expect(c.table).toEqual([]);
    expect(c.cheer.length).toBeGreaterThan(0);
    // During the gameweek it is this gameweek's points, without a total.
    const live = card(input(14, "playing", { seasons: false }));
    expect(live.columns).toEqual(["GW", ""]);
    expect(live.table.find((r) => r?.yours)?.total).toBe("");
  });

  it("says it is an example, and then gives no time", () => {
    const c = card(input(7, "playing", { at: null }), [], true);
    expect(c.example).toBe(true);
    expect(c.note).toMatch(/^Made-up points, for show\./);
    expect(cheerCardAlt(c)).toMatch(/^An example with a made-up league\./);
  });
});

describe("how much of the table it shows", () => {
  const rows = (n: number, mine: number) => Array.from({ length: n }, (_, i) => ({ place: i + 1, yours: i === mine }));
  const shown = (n: number, mine: number, room: number) => tableWindow(rows(n, mine), room).map((r) => (r ? r.place : "…"));

  it("is all of it when it fits", () => {
    expect(shown(5, 2, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(shown(2, 1, 5)).toEqual([1, 2]);
  });

  it("is the top, or the leader and those around the visitor, with a mark where teams are left out", () => {
    expect(shown(14, 0, 5)).toEqual([1, 2, 3, 4, "…"]);
    expect(shown(14, 3, 5)).toEqual([1, 2, 3, 4, "…"]);
    expect(shown(14, 6, 5)).toEqual([1, "…", 7, 8, "…"]);
    expect(shown(14, 6, 7)).toEqual([1, "…", 6, 7, 8, 9, "…"]);
    expect(shown(14, 13, 5)).toEqual([1, "…", 12, 13, 14]);
    expect(shown(14, 12, 5)).toEqual([1, "…", 12, 13, 14]);
    expect(shown(20, 10, 3)).toEqual([1, "…", 20]);
  });

  it("always has the visitor, and never more rows than there is room for", () => {
    for (let n = 2; n <= 20; n++) {
      for (let mine = 0; mine < n; mine++) {
        for (let room = 4; room <= 18; room++) {
          const window = tableWindow(rows(n, mine), room);
          expect(window.length, `${n} teams, ${mine}, room ${room}`).toBeLessThanOrEqual(room);
          expect(window.filter((r) => r?.yours), `${n} teams, ${mine}, room ${room}`).toHaveLength(1);
          const places = window.flatMap((r) => (r ? [r.place] : []));
          expect(places).toEqual([...places].sort((a, b) => a - b));
        }
      }
    }
  });

  it("has room for five rows under two full lists, and for the whole of most leagues under none", () => {
    expect(tableRoom([[1, 2, 3], [1, 2, 3]])).toBe(5);
    expect(tableRoom([[], []])).toBeGreaterThanOrEqual(18);
  });
});

describe("where it goes", () => {
  it("fits every state, size of league and place in it", () => {
    for (const phase of ["before", "playing", "over"] as const) {
      for (const size of [2, 3, 5, 14, 20]) {
        for (const mine of [0, Math.floor(size / 2), size - 1]) {
          for (const against of [null, mine === 0 ? 2 : 1]) check(card(input(size, phase, { mine, against })), `${phase}, ${size} teams, ${mine}, against ${against}`);
        }
        check(card(input(size, phase, { seasons: false })), `${phase}, ${size} teams, no seasons`);
      }
    }
  });

  it("fits whatever is left when parts are unticked", () => {
    for (const [given, example] of [[input(14, "playing", { mine: 2 }), false], [input(20, "before", { mine: 19 }), true]] as const) {
      const full = cheerCardOptions(card(given)).map((o) => o.id);
      for (let mask = 0; mask < 2 ** full.length; mask++) {
        const c = card(given, full.filter((_, i) => mask & (1 << i)), example);
        if (cheerCardHasFigures(c)) check(c, `mask ${mask}`);
      }
    }
  });

  it("cuts a long name short and never a figure, and reads a right-to-left name from the right", () => {
    const c = card(input(10, "playing", { mine: 2 }));
    const whole = card(input(10, "over", { mine: 2 }));
    const texts = [c, whole].flatMap((each) => check(each).ops.filter((op): op is Text => op.kind === "text"));
    for (const row of c.table) {
      if (!row) continue;
      for (const figure of [row.place, row.gameweek, row.total].filter(Boolean)) expect(texts.some((t) => t.text === figure), figure).toBe(true);
    }
    for (const line of [...c.cheer, ...c.fear]) expect(texts.some((t) => t.text === line.value)).toBe(true);
    expect(texts.find((t) => t.text.startsWith("نجوم"))?.rtl).toBe(true);
    expect(texts.find((t) => t.text.startsWith("מכבי"))?.rtl).toBe(true);
    expect(texts.some((t) => t.text.endsWith("…"))).toBe(true);
    // A line's effect is never cut: one of its wordings is drawn whole.
    for (const line of [...c.cheer, ...c.fear]) expect(texts.some((t) => line.details.includes(t.text)), line.title).toBe(true);
  });

  it("is drawn in the light theme's colours, like the season card", () => {
    const fills = new Set(layoutCheerCard(card(input(14, "playing")), measure).flatMap((op) => ("fill" in op ? [op.fill] : [])));
    for (const fill of fills) expect([...Object.values(CARD_COLOURS), "#ffffff", "rgb(255 255 255 / 0.9)"], fill).toContain(fill);
  });
});
