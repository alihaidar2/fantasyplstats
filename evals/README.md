# Recap eval

`npm run recap:eval` runs the recap agent over the gameweeks recorded in `test/fixtures/gameweeks/` (GW1–16 of 2026/27) and reports, per gameweek, whether the checker passed, how many reference stories the recap covered, the judge's quality scores, tool calls, tokens, cost and time. The options are at the top of `scripts/eval-recaps.ts`.

- `references/`: the 3–5 biggest stories of each gameweek, which the judge scores coverage against (see its README). They exist for GW1–10 only.
- `results/`: the reports, one folder per run (gitignored).

```sh
npm run recap:eval -- --fake                  # scripted models, no network, free
npm run recap:eval -- --gameweeks 14,15,16    # real models, chosen gameweeks
```

A real run without `--gameweeks` covers every recorded gameweek, so its cost grows with each one added.

**Gameweeks without reference stories are not judged.** The eval still writes the recap and reports the checker's result, but the coverage and quality columns say n/a, and the averages leave the gameweek out. That is GW11–16 today. To compare with a run from when only GW1–10 were recorded, pass `--gameweeks 1,2,3,4,5,6,7,8,9,10`.

## Recording a gameweek

1. Wait until FPL has settled it (`finished` and `data_checked` are both true).
2. Run `npm run recap:record`. It adds every settled gameweek that isn't recorded yet, about 0.4 MB each, and keeps the ones already there. It makes around 490 requests, at most 5 at once.
3. Look at the diff. In `element-history.json`, rows for earlier gameweeks shouldn't change. `test/fixtures/gameweeks/README.md` describes every file and what can move.
4. Run `npm test` and `npm run recap:eval -- --fake`. The recap tests and the scripted eval pick up new gameweeks from `manifest.json`; add the gameweek to `RECORDED` in `test/snapshot-gameweeks.test.ts` to check its raw files too.
5. Write its reference stories in `references/<season>/gwNN.md`, so the judge can score it.
