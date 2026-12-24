# League simulator test data

`npm run league-sim:eval` fits the league simulator (`src/lib/stats/league-sim/`) on half of the teams in `recorded.json` and tests it on the other half. The plan, the ship rule and the results are in `docs/league-simulator.md`.

- `recorded.json`: 2,519 teams of 2026/27, Gameweeks 1 to 16. Each has `set` (`tune` or `test`, split at random with a fixed seed), `net` (points after transfer costs, Gameweek 1 first), `chips` (`[name, gameweek]`), `last` (last season's total, when there was one) and, for 167 of them, `squads` (the 15 players owned in each gameweek). `tracked` marks the 19 tracked managers of `/creators/teams/` who aren't among the others; they are all `test`. **No team ids, team names or manager names are in the file, and none may be added.** The order is shuffled, so a row can't be traced back to an entry id.
- `report.txt`: the full run of 24 December 2026 that `docs/league-simulator.md` quotes.

```sh
npm run league-sim:eval                 # the whole test, about 6 minutes on one core
npm run league-sim:eval -- --quick      # a plumbing check, about 30 seconds
npm run league-sim:eval -- --parts      # also score the model with each part switched off
npm run league-sim:eval -- --report evals/results/league-sim/report.json --chart docs/league-sim-calibration.svg
```

Reports go to `evals/results/league-sim/` (gitignored).

## Testing again on new gameweeks

The honest next test needs gameweeks the model has never seen. Record the same kind of file once more gameweeks are played (points by gameweek and chips from `entry/{id}/history/`, squads from `entry/{id}/event/{gw}/picks/`, throttled, ids dropped before saving), keep `LEAGUE_SIM_PARAMS` as they are, and score forecasts made after Gameweek 16 against the new gameweeks. Every team is then a test team.
