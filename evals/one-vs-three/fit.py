"""Out-of-season minutes trees and priors for the replay of past seasons (scripts/eval-horizon.ts).

The site's minutes table and priors were fitted on 2022/23 to 2025/26, so for those seasons they have seen the
answers. For each season replayed this fits both again without that season: the trees as ship.py does (same inputs,
settings and compact table), the priors as the averages by position and price band that BAND_PRIORS are.

    python3 fit.py <study folder> <backtest work folder> <output folder>

The study folder has export.py, wf.py and feat_season.pkl (evals/minutes-model/README.md); neither folder nor the
public archive behind them is in this repository.
"""
import os
os.environ["OMP_NUM_THREADS"] = "1"
import sys, json
study, work, out = sys.argv[1:4]
sys.path.insert(0, study)
import numpy as np, pandas as pd
from wf import *          # load, Z, LGBM, TARGETS, lgb
import export as EX

SEASONS = {1: "2023-24", 2: "2024-25", 3: "2025-26"}
SCALE = {"start": 10000, "play": 10000, "p60": 10000, "emin": 100}
KEY = {"start": "start", "play": "play", "p60": "sixty", "emin": "minutes"}
TS_NAMES = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../src/lib/stats/projections/minutes-table.json")))["inputs"]
kw = dict(LGBM, n_estimators=60, num_leaves=15, learning_rate=0.1)

p = pd.read_pickle(f"{work}/preds.pkl")
RATES = [("goalShare", "g_num", "txg_on"), ("assistShare", "a_num", "txg_on"), ("bonus", "bonus", "minutes"),
         ("yellow", "yellow", "minutes"), ("saves", "saves", "minutes"), ("defensive", "dc_hit", "dc_min")]
EDGES = [4.4, 4.9, 5.4, 6.4, 7.9, 9.9]
p = p[p.minutes.notna()].copy()
p["band"] = np.searchsorted(EDGES, (p.value / 10).values, side="left")


def priors(rows, defensive):
    """[position][band] and [position], each the six rates; a band nobody played in is null"""
    def rates(own, dc):
        if own.minutes.sum() <= 0: return None
        r = []
        for name, num, den in RATES:
            src = dc if name == "defensive" else own
            d = src[den].fillna(0).sum()
            r.append(None if d <= 0 else round(float(src[num].fillna(0).sum() / d), 5))
        return r
    pos, band = {}, {}
    for i in (1, 2, 3, 4):
        a, dc = rows[rows.pos_id == i - 1], defensive[defensive.pos_id == i - 1]
        pos[i] = rates(a, dc)
        if i == 1: pos[i][4] = pos[i][4] or 0
        band[i] = []
        for b in range(7):
            r = rates(a[a.band == b], dc[dc.band == b])
            if r is not None: r = [q if v is None else v for v, q in zip(r, pos[i])]
            band[i].append(r)
    return {"position": pos, "band": band}


# the published priors again, to show the sums are the same ones
print("check, every season:", json.dumps(priors(p[p.season_idx < 4], p[p.season_idx == 3]))[:700])
fs = load("season")
for held, season in SEASONS.items():
    tr = fs[fs.y_min.notna() & (fs.season_idx < 4) & (fs.season_idx != held)]
    X = tr[Z].values
    tab = {"model": f"rules-2 without {season}", "inputs": TS_NAMES}
    for k, y in TARGETS:
        m = lgb.LGBMRegressor(**kw).fit(X, tr[y].values) if k == "emin" else lgb.LGBMClassifier(**kw).fit(X, (tr[y].values > 0).astype(int))
        tab[KEY[k]] = {"scale": SCALE[k], "trees": EX.table(m.booster_, X, SCALE[k])}
    # defensive contributions were first counted in 2025/26: its own priors for them come from 2026/27
    dc = p[p.season_idx == (4 if held == 3 else 3)]
    pr = priors(p[(p.season_idx < 4) & (p.season_idx != held)], dc)
    open(f"{out}/fit-{season}.json", "w").write(json.dumps({"season": season, "rows": len(tr), "table": tab, "priors": pr}, separators=(",", ":")))
    print(season, "fitted on", len(tr), "player-matches")
