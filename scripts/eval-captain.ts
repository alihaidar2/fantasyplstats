// The captain page's test (docs/captain-picker.md, where the rule was written
// before the first run): does captaining the squad's highest expected points
// beat its most-owned or most-captained player? No network.
//
//   npx tsx scripts/eval-captain.ts                                       this season, the tracked managers' squads
//   npx tsx scripts/eval-captain.ts --past <season.json> [...] [--linear]   earlier seasons, drawn squads
//   ... --json <file>
//
// The earlier seasons' files are the public vaastav archive in the snapshot's
// shape; neither they nor the script that makes them is in the repository.

import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { loadManagerTeams } from "../src/lib/manager-teams";
import { DEFAULT_MANAGER_TEAMS_FILE } from "../src/lib/creators/teams";
import { DEFAULT_SNAPSHOT_FILE, parseSnapshot, type Snapshot } from "../src/lib/fpl";
import { asOfInput, MINUTES_MODEL, project, type Interval } from "../src/lib/stats/projections";
import { armbandPoints, attackerArmband, average, compare, crowdArmband, drawSquad, expectedArmband, ownedArmband, seededRandom, type Armband, type Choice, type Policy, type Result } from "./captain-eval";

const FROM = 5;
const SQUADS = 200;

function choices(snapshot: Snapshot, gameweek: number, linear: boolean): Choice[] {
  const asOf = asOfInput(snapshot, gameweek);
  if (!asOf) return [];
  const expected = new Map(project(asOf.input, linear ? { minutesModel: MINUTES_MODEL } : {}).players.map((p) => [p.id, p.next.points]));
  return asOf.outcomes.map((o) => ({ id: o.id, position: o.position, team: o.team, price: o.price, ownership: o.ownership, expected: expected.get(o.id) ?? 0, points: o.points, minutes: o.minutes }));
}

const result = (armband: Armband, squad: readonly Choice[]) => ({ captain: armband[0], points: armbandPoints(armband, squad) });
const base = (squad: readonly Choice[]): Result => ({
  expected: result(expectedArmband(squad), squad),
  owned: result(ownedArmband(squad), squad),
  attacker: result(attackerArmband(squad), squad),
});

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      snapshot: { type: "string", default: DEFAULT_SNAPSHOT_FILE },
      managers: { type: "string", default: DEFAULT_MANAGER_TEAMS_FILE },
      to: { type: "string", default: "16" },
      past: { type: "boolean", default: false },
      linear: { type: "boolean", default: false },
      json: { type: "string" },
    },
  });
  const weeks: Result[][] = [];
  const labels: string[] = [];
  if (values.past) {
    for (const [i, file] of positionals.entries()) {
      const snapshot = JSON.parse(readFileSync(file, "utf8")) as Snapshot;
      for (let gw = FROM; gw <= 38; gw++) {
        const players = choices(snapshot, gw, values.linear);
        if (!players.length) continue;
        const random = seededRandom(1000 * (i + 1) + gw);
        weeks.push(Array.from({ length: SQUADS }, () => base(drawSquad(players, random))));
        labels.push(`${snapshot.generatedAt} GW${gw}`);
      }
    }
  } else {
    const snapshot = parseSnapshot(JSON.parse(readFileSync(values.snapshot!, "utf8")));
    const teams = loadManagerTeams(values.managers!);
    if (!teams) throw new Error(`No manager teams at ${values.managers}`);
    let left = 0;
    for (let gw = FROM; gw <= Number(values.to); gw++) {
      const players = new Map(choices(snapshot, gw, values.linear).map((p) => [p.id, p]));
      const mostCaptained = snapshot.bootstrap.events.find((e) => e.id === gw)?.most_captained ?? null;
      weeks.push(
        teams.managers.flatMap((manager): Result[] => {
          const team = manager.gameweeks[String(gw)];
          if (!team) return [];
          const squad = team.picks.flatMap((p) => players.get(p.element) ?? []);
          left += team.picks.length - squad.length;
          const named: Armband = [team.picks.find((p) => p.captain)?.element ?? null, team.picks.find((p) => p.vice)?.element ?? null];
          return [{ ...base(squad), crowd: result(crowdArmband(squad, mostCaptained), squad), manager: result(named, squad) }];
        }),
      );
      labels.push(`GW${gw}`);
    }
    if (left) console.log(`${left} squad places held by a player with no match that gameweek: they can't be captained here.`);
  }

  const text = (i: Interval, sign = false) => [i.value, i.low, i.high].map((n) => `${sign && n >= 0 ? "+" : ""}${n.toFixed(2)}`).join(" / ");
  const percent = (n: number) => `${(100 * n).toFixed(0)}%`;
  const policies: Policy[] = values.past ? ["expected", "owned", "attacker"] : ["expected", "owned", "attacker", "crowd", "manager"];
  const averages = Object.fromEntries(policies.map((p) => [p, average(weeks, p)]));
  const comparisons = Object.fromEntries(policies.slice(1).map((p) => [p, compare(weeks, p)]));
  console.log(`${weeks.flat().length} squads over ${weeks.length} gameweeks${values.linear ? ", linear minutes model" : ""}.\n`);
  console.log("| Captain | Points a gameweek (low / high) | Expected minus it | Differs | Then better | Worse | Same |");
  console.log("| --- | --- | --- | --- | --- | --- | --- |");
  for (const p of policies) {
    const c = comparisons[p];
    console.log(`| ${p} | ${text(averages[p])} | ${c ? [text(c.difference, true), percent(c.differ), percent(c.better), percent(c.worse), percent(c.same)].join(" | ") : " | | | | "} |`);
  }
  if (values.past && positionals.length > 1) {
    for (const season of new Set(labels.map((l) => l.split(" ")[0]))) {
      const own = weeks.filter((_, i) => labels[i].startsWith(season));
      console.log(`${season}: minus owned ${text(compare(own, "owned").difference, true)}, minus attacker ${text(compare(own, "attacker").difference, true)}`);
    }
  }
  if (values.json) writeFileSync(values.json, JSON.stringify({ squads: weeks.flat().length, gameweeks: weeks.length, linear: values.linear, averages, comparisons }, null, 1) + "\n");
}

main();
