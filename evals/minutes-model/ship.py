"""Fits the shipped table (season-only inputs, every labelled row to 2026/27 gameweek 16), writes it into the
repository and writes the reference the TypeScript is checked against (scripts/minutes-port-check.ts)."""
import sys, json
sys.path.insert(0, "/home/claude/research/minutes")
from wf import *
import export as EX
REPO = "/home/claude/work/a"
TS_NAMES = ["minutesLast", "minutesLast3", "minutesLast5", "minutesLast10", "minutesRecent", "minutesLong", "startedLast", "startShare3",
            "startShare5", "startShare10", "startRateRecent", "startRateLong", "playedShare3", "playedShare5", "playedRateRecent",
            "sixtyShare3", "sixtyShare5", "sixtyRateRecent", "sinceStart", "sincePlayed", "clubMatches", "seasonMinutes", "seasonStarts",
            "seasonAppearances", "matchesInGame", "position", "gameweek", "fixtures", "ownership", "netTransfers", "netTransfers3", "price",
            "priceChange", "priceChange3", "priceChangeSeason"]
assert len(TS_NAMES) == len(Z)
fs = load("season")
tr = fs[fs.y_min.notna() & (fs.season_idx < 4)]; X = tr[Z].values   # nothing from 2026/27: the site's own test of this season stays out of sample
kw = dict(LGBM, n_estimators=60, num_leaves=15, learning_rate=0.1)
SCALE = {"start": 10000, "play": 10000, "p60": 10000, "emin": 100}
KEY = {"start": "start", "play": "play", "p60": "sixty", "emin": "minutes"}
tab = {"model": "rules-2", "fitted": f"{len(tr)} player-matches, 2022/23 to 2025/26", "inputs": TS_NAMES}
raw = {}
Xall = fs[Z].values
for k, y in TARGETS:
    m = (lgb.LGBMRegressor(**kw).fit(X, tr[y].values) if k == "emin" else lgb.LGBMClassifier(**kw).fit(X, (tr[y].values > 0).astype(int)))
    t = EX.table(m.booster_, X, SCALE[k]); tab[KEY[k]] = {"scale": SCALE[k], "trees": t}
    raw[k] = EX.predict(t, Xall, SCALE[k])
    lg = m.booster_.predict(Xall, raw_score=True)
    new = (fs.season_idx.values == 4)
    print(f"{k}: {len(EX.dumps(t))} bytes; gap from LightGBM, raw score: fitted rows largest {np.abs(lg - raw[k])[~new].max():.2e}; 2026/27 rows largest {np.abs(lg - raw[k])[new].max():.2e}, mean {np.abs(lg - raw[k])[new].mean():.2e}")
    if k == "start":
        lab4 = new & fs.y_min.notna().values; y4 = fs.y_start.values[lab4]; sg = lambda v: 1 / (1 + np.exp(-v))
        print(f"   2026/27 start Brier: table {((sg(raw[k][lab4]) - y4) ** 2).mean():.5f}, LightGBM {((sg(lg[lab4]) - y4) ** 2).mean():.5f}")
txt = EX.dumps(tab)
open(f"{REPO}/src/lib/stats/projections/minutes-table.json", "w").write(txt + "\n")
print("table bytes", len(txt))
sig = lambda v: 1 / (1 + np.exp(-v))
play = sig(raw["play"])
outp = np.c_[sig(raw["start"]), play, np.minimum(play, sig(raw["p60"])), np.clip(raw["emin"], 0, 90)]
# the largest change the short thresholds and rounded leaves make to a start chance
# reference: every 2026/27 row, with each player's earlier rows this season
cur = fs[fs.season_idx == 4].sort_values(["code", "t", "kickoff", "fixture"])
ref = {"inputs": TS_NAMES, "players": []}
for code, g in cur.groupby("code", sort=False):
    idx = g.index.values
    rows = [[None if np.isnan(a) else float(a), None if np.isnan(b) else float(b), int(c), float(d)] for a, b, c, d in zip(g.minutes, g.starts, g.value, g.tb_pct)]
    targets = []
    first = {}
    for j, (t_, i) in enumerate(zip(g.t.values, idx)):
        first.setdefault(t_, j)
        targets.append([first[t_], int(g.gw.values[j]), int(g.n_fix.values[j]), int(g.pos_id.values[j]), float(g.own_pct.values[j]), float(g.tb_pct.values[j]),
                        int(g.value.values[j]), [float(v) for v in Xall[i]], [float(v) for v in outp[i]]])
    ref["players"].append({"code": int(code), "rows": rows, "targets": targets})
json.dump(ref, open("/home/claude/research/minutes/port-reference.json", "w"), separators=(",", ":"))
print("reference rows", sum(len(p["targets"]) for p in ref["players"]))
