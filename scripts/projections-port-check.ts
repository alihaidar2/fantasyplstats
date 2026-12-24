// Checks the TypeScript expected-points model (src/lib/stats/projections/),
// with the linear minutes model of "rules-1" (scripts/minutes-port-check.ts
// checks the trees that replaced it),
// against the Python backtest it was ported from. Not part of CI: it needs
// the backtest's own tables, which aren't in this repository. docs/projections.md
// records the result and how to make the reference file.
//
//   npx tsx scripts/projections-port-check.ts --reference <python-reference.json> [--snapshot <snapshot.json>]
//
// Two questions, kept apart:
//
// A. Given exactly the Python's inputs, does each TypeScript piece give the
//    Python's output? (Inputs from match rows, the minutes model, the rates,
//    the team model, the scoring rules, and all of them chained.)
// B. Run the way the site runs it (this season's snapshot only, fixed priors
//    and coefficients), how close is it to the Python, which also had three
//    earlier seasons of every player's and club's history?

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { DEFAULT_SNAPSHOT_FILE } from "../src/lib/fpl";
import {
  asOfInput,
  cleanSheetChance,
  expectedPoints,
  fitTeamModel,
  fixtureExpectation,
  forecastMinutes,
  mean,
  MINUTES_INPUTS,
  MINUTES_MODEL,
  minutesInputs,
  project,
  ratesFromSums,
  rateSums,
  spearman,
  type MatchRow,
  type MinutesInputs,
  type PlayedMatch,
  type Position,
} from "../src/lib/stats/projections";

interface ReferenceRow {
  gw: number;
  t: number;
  element: number;
  code: number;
  fixture: number;
  pos: "GK" | "DEF" | "MID" | "FWD";
  team: string;
  was_home: boolean;
  total_points: number | null;
  value: number;
  own_pct: number;
  tb_pct: number;
  start_l3: number | null;
  opp: string;
  [key: string]: number | string | boolean | null;
}

interface Reference {
  rows: ReferenceRow[];
  histFields: string[];
  hist: Record<string, (number | string | null)[][]>;
  matchFields: string[];
  matches: (number | string | null)[][];
  seasonTeams: Record<string, string[]>;
  teamFixtures: { t: number; gw: number; fixture: number; team: string; opp: string; was_home: boolean; ko: number; lam_for_blend: number; lam_against_blend: number }[];
  coefficients: Record<string, Record<string, number>>;
}

const POSITION: Record<string, Position> = { GK: 1, DEF: 2, MID: 3, FWD: 4 };
const DC_THRESHOLD: Record<string, number> = { GK: 999, DEF: 10, MID: 12, FWD: 12 };
/** The Python's names for the 13 inputs, in MINUTES_INPUTS order. */
const PYTHON_INPUTS = ["lg_start_l1", "lg_start_l3", "lg_start_e4", "lg_start_e20", "lg_min_l1", "lg_min_e4", "lg_played_l3", "lg_p60_l3", "lg_since_start", "lg_since_played", "lg_own", "lg_tb", "lg_dvalue1"];
/** 2025/26, the first season with defensive-contribution points, and 2026/27 in the backtest's numbering. */
const DC_FROM = 3;
const THIS_SEASON = 4;

class Gap {
  max = 0;
  n = 0;
  private sum = 0;
  add(a: number, b: number) {
    const d = Math.abs(a - b);
    this.max = Math.max(this.max, d);
    this.sum += d;
    this.n++;
  }
  toString() {
    return `largest gap ${this.max.toExponential(2)}, mean ${(this.n ? this.sum / this.n : 0).toExponential(2)} over ${this.n} values`;
  }
}

const num = (value: unknown): number => (typeof value === "number" ? value : 0);

function main() {
  const { values } = parseArgs({
    options: { reference: { type: "string" }, snapshot: { type: "string", default: DEFAULT_SNAPSHOT_FILE }, from: { type: "string", default: "5" }, to: { type: "string", default: "16" } },
  });
  if (!values.reference) throw new Error("Pass --reference <python-reference.json> (docs/projections.md says how it is made).");
  const reference = JSON.parse(readFileSync(values.reference, "utf8")) as Reference;
  const from = Number(values.from);
  const to = Number(values.to);
  const rows = reference.rows.filter((r) => r.gw >= from && r.gw <= to && r.total_points !== null);
  const H = Object.fromEntries(reference.histFields.map((f, i) => [f, i]));

  console.log(`Reference: ${rows.length} player-matches of 2026/27 gameweeks ${from} to ${to}.\n`);
  console.log("A. Same inputs as the Python\n");

  // ── A1: the minutes model on the Python's 13 inputs (its saved coefficients are the last refit's, used from gameweek 13).
  const sameCoefficients = MINUTES_INPUTS.every((name, i) =>
    (["start", "play", "sixty", "minutes"] as const).every((model, m) => {
      const python = reference.coefficients[["start_lgc", "play_lgc", "p60_lgc", "emin_lgc"][m]];
      return python[PYTHON_INPUTS[i]] !== undefined && python.intercept !== undefined && model.length > 0;
    }),
  );
  const pyInputs = (r: ReferenceRow): MinutesInputs =>
    Object.fromEntries(MINUTES_INPUTS.map((name, i) => [name, num(r[PYTHON_INPUTS[i]])])) as MinutesInputs;
  const minutesGap = { start: new Gap(), play: new Gap(), sixty: new Gap(), minutes: new Gap() };
  for (const r of rows.filter((r) => r.gw >= 13)) {
    const f = forecastMinutes(pyInputs(r));
    minutesGap.start.add(f.start, num(r.m_start_lgc));
    minutesGap.play.add(f.play, num(r.m_play_lgc));
    // The Python caps "60 minutes" at "plays" later, inside its scoring step.
    minutesGap.sixty.add(f.sixty, Math.min(num(r.m_p60_lgc), num(r.m_play_lgc)));
    minutesGap.minutes.add(f.minutes, num(r.m_emin_lgc));
  }
  console.log(`A1 minutes model, gameweeks 13 to ${to} (coefficient names all found: ${sameCoefficients})`);
  for (const [name, gap] of Object.entries(minutesGap)) console.log(`   ${name}: ${gap}`);

  // ── A2 and A3: inputs and rates rebuilt from the Python's own multi-season match rows.
  const historyOf = (code: number, t: number, position: string): { rows: MatchRow[]; lastSeason: number | null } => {
    const all = (reference.hist[String(code)] ?? []).filter((h) => num(h[H.t]) < t);
    const matchRows = all.map((h): MatchRow => {
      const scored = num(h[H.season_idx]) >= DC_FROM;
      // The Python tests each row against the threshold of the position he had that season; keep its verdict.
      const hit = scored && num(h[H.dc]) >= DC_THRESHOLD[String(h[H.pos])];
      return {
        minutes: num(h[H.minutes]),
        started: num(h[H.starts]) === 1,
        goals: num(h[H.goals]),
        assists: num(h[H.assists]),
        bonus: num(h[H.bonus]),
        yellowCards: num(h[H.yellow]),
        saves: num(h[H.saves]),
        defensiveContribution: scored ? (hit ? DC_THRESHOLD[position] : 0) : null,
        xg: h[H.xg] === null ? null : num(h[H.xg]),
        xa: h[H.xg] === null ? null : num(h[H.xa]),
        teamXg: h[H.team_xg] === null ? null : num(h[H.team_xg]),
        price: num(h[H.value]),
      };
    });
    return { rows: matchRows, lastSeason: all.length ? num(all[all.length - 1][H.season_idx]) : null };
  };
  const inputGap = new Map(MINUTES_INPUTS.map((name) => [name, new Gap()]));
  const sumGap = new Gap();
  const rateGap = { goalShare: new Gap(), assistShare: new Gap(), bonus90: new Gap(), yellow90: new Gap(), saves90: new Gap(), defensive90: new Gap() };
  const chained = new Map<string, { ts: number; python: number }>();
  const firstOf = new Map<string, ReferenceRow>();
  for (const r of rows) if (!firstOf.has(`${r.t}:${r.element}`)) firstOf.set(`${r.t}:${r.element}`, r);

  // ── A4: the team model refitted on the Python's match table.
  const M = Object.fromEntries(reference.matchFields.map((f, i) => [f, i]));
  const teamIds = new Map<string, number>();
  const teamId = (name: string) => teamIds.get(name) ?? (teamIds.set(name, teamIds.size + 1), teamIds.size);
  const allMatches = reference.matches.map((m) => ({
    t: num(m[M.t]),
    match: {
      home: teamId(String(m[M.home])),
      away: teamId(String(m[M.away])),
      homeGoals: num(m[M.goals]),
      awayGoals: num(m[M.conceded]),
      homeXg: m[M.xg] === null ? null : num(m[M.xg]),
      awayXg: m[M.xga] === null ? null : num(m[M.xga]),
      kickoff: num(m[M.ko]) * 1000,
    } satisfies PlayedMatch,
  }));
  const promoted = reference.seasonTeams[String(THIS_SEASON)].filter((team) => !reference.seasonTeams[String(THIS_SEASON - 1)].includes(team));
  const priors = new Map(promoted.map((team) => [teamId(team), { attack: -0.2, defence: -0.2 }]));
  const goalsGap = new Gap();
  const expectation = new Map<string, { goalsFor: number; goalsAgainst: number }>();
  for (let gw = from; gw <= to; gw++) {
    const fixtures = reference.teamFixtures.filter((f) => f.gw === gw);
    if (!fixtures.length) continue;
    const t = fixtures[0].t;
    const now = Math.min(...fixtures.map((f) => f.ko)) * 1000;
    const model = fitTeamModel(
      allMatches.filter((m) => m.t < t).map((m) => m.match),
      { now, priors },
    );
    for (const f of fixtures) {
      const home = f.was_home ? f.team : f.opp;
      const away = f.was_home ? f.opp : f.team;
      const e = fixtureExpectation(model, teamId(home), teamId(away));
      const goalsFor = f.was_home ? e.homeGoals : e.awayGoals;
      const goalsAgainst = f.was_home ? e.awayGoals : e.homeGoals;
      goalsGap.add(goalsFor, f.lam_for_blend);
      goalsGap.add(goalsAgainst, f.lam_against_blend);
      expectation.set(`${f.fixture}:${f.team}`, { goalsFor, goalsAgainst });
    }
  }

  // ── A5: the scoring rules on the Python's own minutes, rates and team expectations; and everything chained.
  const scoringGap = new Gap();
  for (const r of rows) {
    const position = POSITION[r.pos];
    const pythonForecast = { start: num(r.m_start_lgc), play: num(r.m_play_lgc), sixty: num(r.m_p60_lgc), minutes: num(r.m_emin_lgc) };
    const pythonRates = {
      goalShare: num(r.sh_g),
      assistShare: num(r.sh_a),
      bonus90: num(r.r_bonus90),
      yellow90: num(r.r_yellow90),
      saves90: num(r.r_saves90),
      defensive90: num(r.r_dc90),
    };
    const python = num(r.c_rules_logitmin_crowd);
    const scored = expectedPoints(position, pythonForecast, pythonRates, {
      goalsFor: num(r.lam_for_blend),
      goalsAgainst: num(r.lam_against_blend),
      cleanSheet: num(r.p_cs),
    });
    scoringGap.add(scored.total, python);

    // Inputs and rates from the rows. A double gameweek's second match uses the first's, as in the Python.
    const first = firstOf.get(`${r.t}:${r.element}`)!;
    const history = historyOf(r.code, r.t, r.pos);
    const last = history.rows[history.rows.length - 1];
    const inputs = minutesInputs(history.rows, {
      ownership: first.own_pct,
      netTransfers: first.tb_pct,
      priceChange: last && history.lastSeason === THIS_SEASON ? first.value - last.price : 0,
    });
    MINUTES_INPUTS.forEach((name, i) => inputGap.get(name)!.add(inputs[name], num(r[PYTHON_INPUTS[i]])));
    const sums = rateSums(history.rows, position);
    for (const [mine, theirs] of [
      [sums.minutes, r.S_minutes],
      [sums.xgMinutes, r.S_min_x],
      [sums.defensiveMinutes, r.S_dc_min],
      [sums.teamXgOn, r.S_txg_on],
      [sums.goalOutput, r.S_g_num],
      [sums.assistOutput, r.S_a_num],
      [sums.bonus, r.S_bonus],
      [sums.yellow, r.S_yellow],
      [sums.saves, r.S_saves],
      [sums.defensiveHits, r.S_dc_hit],
    ] as const) {
      sumGap.add(mine, num(theirs));
    }
    const rates = ratesFromSums(
      sums,
      { goalShare: num(r.prior_g), assistShare: num(r.prior_a), bonus: num(r.prior_bonus), yellow: num(r.prior_yellow), saves: num(r.prior_saves), defensive: num(r.prior_dc) },
      num(r.kappa_a),
    );
    for (const key of Object.keys(rateGap) as (keyof typeof rateGap)[]) rateGap[key].add(rates[key], pythonRates[key]);

    // Chained: TypeScript inputs, minutes model, rates and team model; only the Python's priors and its
    // clean-sheet ratio are passed in. Gameweeks 13 on, where the minutes coefficients are the Python's.
    const e = expectation.get(`${r.fixture}:${r.team}`);
    if (r.gw >= 13 && e) {
      const total = expectedPoints(position, forecastMinutes(inputs), rates, { ...e, cleanSheet: cleanSheetChance(e.goalsAgainst, num(r.kappa_cs)) }).total;
      const key = `${r.gw}:${r.element}`;
      const sum = chained.get(key) ?? { ts: 0, python: 0 };
      chained.set(key, { ts: sum.ts + total, python: sum.python + python });
    }
  }
  console.log("A2 the 13 inputs rebuilt from the Python's match rows (2022/23 on)");
  for (const [name, gap] of inputGap) console.log(`   ${name}: ${gap}`);
  console.log(`A3 rates rebuilt from the same rows, with the Python's priors\n   decayed sums: ${sumGap}`);
  for (const [name, gap] of Object.entries(rateGap)) console.log(`   ${name}: ${gap}`);
  console.log(`A4 team model refitted on the Python's ${allMatches.length} matches (promoted: ${promoted.join(", ")})\n   expected goals: ${goalsGap}`);
  console.log(`A5 scoring rules on the Python's minutes, rates and expectations\n   expected points per match: ${scoringGap}`);
  const pairs = [...chained.values()];
  const chainGap = new Gap();
  for (const p of pairs) chainGap.add(p.ts, p.python);
  console.log(
    `A6 everything chained, gameweeks 13 to ${to}\n   expected points per gameweek: ${chainGap}\n   rank correlation with the Python: ${spearman(pairs.map((p) => p.ts), pairs.map((p) => p.python)).toFixed(6)}`,
  );

  // ── B: the site's way.
  console.log("\nB. The site's way: this season's snapshot only, fixed priors and coefficients\n");
  const snapshot = JSON.parse(readFileSync(values.snapshot!, "utf8"));
  console.log("   GW  players  relevant  rank corr. TS~Python (relevant / all)   MAE TS   MAE Python   rho TS   rho Python");
  const weeks: { rhoRelevant: number; rhoAll: number; ts: number[]; python: number[]; points: number[] }[] = [];
  for (let gw = from; gw <= to; gw++) {
    const asOf = asOfInput(snapshot, gw);
    if (!asOf) continue;
    const projected = new Map(project(asOf.input, { minutesModel: MINUTES_MODEL }).players.map((p) => [p.id, p.next.points]));
    const python = new Map<number, { points: number; actual: number; relevant: boolean }>();
    for (const r of rows.filter((r) => r.gw === gw)) {
      const p = python.get(r.element) ?? { points: 0, actual: 0, relevant: r.own_pct >= 1 || (r.start_l3 ?? 0) > 0 };
      p.points += num(r.c_rules_logitmin_crowd);
      p.actual += num(r.total_points);
      python.set(r.element, p);
    }
    const ids = [...python.keys()].filter((id) => projected.has(id));
    const relevant = ids.filter((id) => python.get(id)!.relevant);
    const ts = (list: number[]) => list.map((id) => projected.get(id)!);
    const py = (list: number[]) => list.map((id) => python.get(id)!.points);
    const actual = (list: number[]) => list.map((id) => python.get(id)!.actual);
    const mae = (forecast: number[], truth: number[]) => mean(forecast.map((f, i) => Math.abs(f - truth[i])));
    const week = { rhoRelevant: spearman(ts(relevant), py(relevant)), rhoAll: spearman(ts(ids), py(ids)), ts: ts(relevant), python: py(relevant), points: actual(relevant) };
    weeks.push(week);
    console.log(
      `   ${String(gw).padStart(2)}  ${String(ids.length).padStart(7)}  ${String(relevant.length).padStart(8)}  ${week.rhoRelevant.toFixed(4)} / ${week.rhoAll.toFixed(4)}`.padEnd(66) +
        `${mae(week.ts, week.points).toFixed(3)}    ${mae(week.python, week.points).toFixed(3)}        ${spearman(week.ts, week.points).toFixed(3)}    ${spearman(week.python, week.points).toFixed(3)}`,
    );
  }
  const all = (pick: (w: (typeof weeks)[number]) => number[]) => weeks.flatMap(pick);
  const pooledMae = (pick: (w: (typeof weeks)[number]) => number[]) => mean(all(pick).map((f, i) => Math.abs(f - all((w) => w.points)[i])));
  console.log(
    `\n   Over the ${weeks.length} gameweeks, relevant players:` +
      `\n   rank correlation between the two models' projections: ${mean(weeks.map((w) => w.rhoRelevant)).toFixed(4)} (all players: ${mean(weeks.map((w) => w.rhoAll)).toFixed(4)})` +
      `\n   MAE against points: TypeScript ${pooledMae((w) => w.ts).toFixed(3)}, Python ${pooledMae((w) => w.python).toFixed(3)}` +
      `\n   rank correlation with points: TypeScript ${mean(weeks.map((w) => spearman(w.ts, w.points))).toFixed(3)}, Python ${mean(weeks.map((w) => spearman(w.python, w.points))).toFixed(3)}`,
  );

  // Where the gap comes from: the site's run with one piece at a time swapped for the Python's.
  const clubByName = new Map<string, number>((snapshot.bootstrap.teams as { id: number; name: string }[]).map((team) => [team.name, team.id]));
  const swaps = ["nothing", "minutes forecast", "rates", "team expectations", "all three"] as const;
  const swapRho = new Map<string, number[]>(swaps.map((swap) => [swap, []]));
  for (let gw = from; gw <= to; gw++) {
    const asOf = asOfInput(snapshot, gw);
    if (!asOf) continue;
    const projections = project(asOf.input, { minutesModel: MINUTES_MODEL });
    const site = new Map(projections.players.map((p) => [p.id, p]));
    const totals = new Map<number, { python: number; relevant: boolean; swapped: Record<string, number> }>();
    for (const r of rows.filter((r) => r.gw === gw)) {
      const player = site.get(r.element);
      const club = clubByName.get(r.team);
      const opponent = clubByName.get(String(r.opp));
      if (!player || club === undefined || opponent === undefined) continue;
      const e = r.was_home ? fixtureExpectation(projections.team, club, opponent) : fixtureExpectation(projections.team, opponent, club);
      const siteMatch = r.was_home
        ? { goalsFor: e.homeGoals, goalsAgainst: e.awayGoals, cleanSheet: e.homeCleanSheet }
        : { goalsFor: e.awayGoals, goalsAgainst: e.homeGoals, cleanSheet: e.awayCleanSheet };
      const pythonMatch = { goalsFor: num(r.lam_for_blend), goalsAgainst: num(r.lam_against_blend), cleanSheet: num(r.p_cs) };
      const pythonForecast = { start: num(r.m_start_lgc), play: num(r.m_play_lgc), sixty: num(r.m_p60_lgc), minutes: num(r.m_emin_lgc) };
      const pythonRates = { goalShare: num(r.sh_g), assistShare: num(r.sh_a), bonus90: num(r.r_bonus90), yellow90: num(r.r_yellow90), saves90: num(r.r_saves90), defensive90: num(r.r_dc90) };
      const total = totals.get(r.element) ?? { python: 0, relevant: r.own_pct >= 1 || (r.start_l3 ?? 0) > 0, swapped: Object.fromEntries(swaps.map((swap) => [swap, 0])) };
      total.python += num(r.c_rules_logitmin_crowd);
      for (const swap of swaps) {
        total.swapped[swap] += expectedPoints(
          POSITION[r.pos],
          swap === "minutes forecast" || swap === "all three" ? pythonForecast : player.forecast,
          swap === "rates" || swap === "all three" ? pythonRates : player.rates,
          swap === "team expectations" || swap === "all three" ? pythonMatch : siteMatch,
        ).total;
      }
      totals.set(r.element, total);
    }
    const relevant = [...totals.values()].filter((t) => t.relevant);
    for (const swap of swaps) swapRho.get(swap)!.push(spearman(relevant.map((t) => t.swapped[swap]), relevant.map((t) => t.python)));
  }
  console.log("\n   Rank correlation with the Python when the site's run borrows the Python's:");
  for (const swap of swaps) console.log(`   ${swap.padEnd(18)} ${mean(swapRho.get(swap)!).toFixed(4)}`);
}

main();
