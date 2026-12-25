"""The walk-forward projections of model rules-2, for backtest.py: one row per player and gameweek.

The minutes study (evals/minutes-model/) saved its walk-forward minutes forecasts: every gameweek's
trees were fitted on earlier matches only, six fits a season. This puts them through the backtest's
unchanged points model and adds up each gameweek's matches. It fits nothing.

    python3 evals/differentials/rules2.py <minutes study's folder> <out.pkl>

`rules2` has the inputs of the 130-gameweek figures in docs/projections.md (history carried over
seasons); `rules2_site` the site's (each season on its own, from Gameweek 5; empty before it).
It prints the study's published figures again, as a check that these are the same projections.
"""

import json
import os
import pickle
import sys

import numpy as np

folder, out = sys.argv[1:3]
sys.path.insert(0, folder)
from wf import load, points  # noqa: E402  (the study's own code)

dev = pickle.load(open(os.path.join(folder, "dev3.pkl"), "rb"))[1]  # 2023/24, 2024/25
final = pickle.load(open(os.path.join(folder, "final1.pkl"), "rb"))[1]  # 2025/26, 2026/27


def both(a, b):
    return {k: np.where(np.isnan(b[k]), a[k], b[k]) for k in ("start", "play", "p60", "emin")}


f, fs = load("career"), load("season")
carried, site = both(dev["t60x15_Z"], final["cand"]), both(dev["site_t60x15_seasonfit"], final["site_cand"])
rows = f[["season", "t", "gw", "element", "total_points", "own_pct", "bt_start_l3", "y_start"]].copy()
rows["rules2"] = points(f, carried)
rows["rules2_site"] = np.where(fs.gw >= 5, points(fs, site), np.nan)
rows["start"] = carried["start"]
assert (f.element.values == fs.element.values).all() and (f.t.values == fs.t.values).all()
rows = rows[(f.season_idx >= 1) & rows.total_points.notna()]
assert rows.start.notna().all()

g = rows.groupby(["t", "element"], as_index=False).agg(
    season=("season", "first"), rules2=("rules2", "sum"), rules2_site=("rules2_site", lambda x: x.sum(min_count=1)),
    points=("total_points", "sum"), own=("own_pct", "first"), l3=("bt_start_l3", "first"),
)
r = g[(g.own >= 1) | (g.l3.fillna(0) > 0)]
rho = np.mean([w.rules2.corr(w.points, method="spearman") for _, w in r.groupby("t")])
published = json.load(open(os.path.join(folder, "all130.json")))
print(f"{g.t.nunique()} gameweeks; rank correlation {rho:.4f} (published {published['c_new']['metrics']['spearman_rel'][0]:.4f}),",
      f"average miss {(r.rules2 - r.points).abs().mean():.4f} (published {published['c_new']['metrics']['mae_rel'][0]:.4f}),",
      f"start Brier {((rows.start - rows.y_start) ** 2).mean():.4f} (published {published['starts']['new']:.4f})")
g[["t", "element", "rules2", "rules2_site"]].to_pickle(out)
