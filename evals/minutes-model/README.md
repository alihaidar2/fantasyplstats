# The minutes study

The Python behind `docs/minutes-model-plan.md` and `docs/minutes-model-evidence.md`: the test that replaced the linear minutes model with boosted trees (model `rules-2`), and the script that fits the table the site reads (`src/lib/stats/projections/minutes-table.json`).

It is kept here as a record and for next summer's refit. It does not run from this repository alone: it reads the original backtest's tables and code (`work/preds.pkl`, `model.py`, `evaluate.py`), which were at `/home/claude/research/backtest/` on the machine it ran on, and the paths in the scripts say so. Nothing here is part of the build, CI or `npm test`.

| File | What it does |
| --- | --- |
| `features.py` | Every input, built two ways: history carried over seasons, and each season alone (what the site sees). |
| `wf.py` | The walk-forward engine, the scoring and the paired bootstrap over gameweeks. |
| `dev1.py`, `dev2.py`, `dev3.py` | Development on 2023/24 and 2024/25: the groups of inputs, the model forms, calibration, site mode. |
| `final.py` | The final test on 2025/26 and 2026/27, run once. Its output is `final-test.json`. |
| `final2.py` | The runs made for the record (`final-test-record.json`) and the 130-gameweek figures (`all-130-gameweeks.json`). |
| `export.py` | Turns fitted LightGBM models into the compact table, and evaluates the table without LightGBM. |
| `ship.py` | Fits the shipped table and writes the reference for `scripts/minutes-port-check.ts`. |

One CPU thread per fit (`OMP_NUM_THREADS=1`). Python 3.13 with pandas 3.0, scikit-learn 1.9, LightGBM 4.7 and SciPy.
