# The team news study

The Python behind `docs/team-news-plan.md` and `docs/team-news-evidence.md`: how much of the gap between the minutes model and the real minutes could be closed by FPL's injury flags, its news text, and cup and European matches in midweek.

It is a record. It does not run from this repository alone: it reads the original backtest's and the minutes study's tables and code (at `/home/claude/research/backtest/` and `/home/claude/research/minutes/` on the machine it ran on) and a clone of the public dataset `olbauday/FPL-Elo-Insights` as it stood on 23 December 2026. Nothing here is part of the build, CI or `npm test`.

| File | What it is |
| --- | --- |
| `run.py` | Every part of the plan: `--part A` (bounds), `B` (flags), `C` (midweek), `D` (described only). |
| `results.json` | Every figure in the evidence file. |
| `results-first-run.json` | The first run, in which Part C read 2025/26's midweek matches only (see the evidence file's departures). |

`OMP_NUM_THREADS=1 python3 evals/team-news/run.py --out <folder>`; about 10 minutes on one core.
