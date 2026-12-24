"""Development, step 1: reproduce the baseline, then each group in the linear and boosted families (seasons 1-2 only)."""
import sys, pickle, time
sys.path.insert(0, "/home/claude/research/minutes")
from wf import *
f = load("career")
T0 = time.time()
res = {}; preds = {}
def run(name, feats, family):
    pr = walk(f, f, feats, family, DEV); preds[name] = pr
    res[name] = score(f, pr, DEV)
    c = compare(res[name], res["base"]) if "base" in res else None
    s = stats(res[name])
    print(f"[{time.time()-T0:5.0f}s] {name:22s} brier {s['brier']:.5f} rho {s['rho']:.4f} minmae {s['min_mae']:.3f} ptsmae {s['pts_mae']:.4f}" + ("  | " + fmt(c, ("brier", "rho")) if c and name != "base" else ""), flush=True)
run("base", BASE13, "lin")
# check against the backtest's own saved predictions for the same seasons
bt = {"start": f.m_start_lgc.values, "play": f.m_play_lgc.values, "p60": f.m_p60_lgc.values, "emin": f.m_emin_lgc.values}
print("backtest saved lgc:", {k: round(v, 5) for k, v in stats(score(f, bt, DEV)).items() if k in ("brier", "rho", "pts_mae")}, "max gap", float(np.nanmax(np.abs(bt["start"] - preds["base"]["start"]))))
allseas = stats(score(f, bt, (1, 2, 3, 4)))
print("backtest saved lgc, 130 gameweeks (published 0.081 / 0.528):", round(allseas["brier"], 4), round(allseas["rho"], 4))
G = {"A": GA, "B": GB, "C": GC, "D": GD, "E": GE}
for k, g in G.items(): run(f"lin+{k}", BASE13 + g, "lin")
run("lin+ABCD", BASE13 + GA + GB + GC + GD, "lin")
run("lin+ABCDE", BASE13 + GA + GB + GC + GD + GE, "lin")
run("gbm13", BASE13, "gbm")
run("gbmwide", WIDE, "gbm")
for k, g in G.items(): run(f"gbmwide+{k}", WIDE + [x for x in g if x not in ("e_srows", "e_nfix")], "gbm")
run("gbmwide+ABCD", WIDE + GA + GB + GC + GD, "gbm")
run("gbm13+ABCDE", BASE13 + GA + GB + GC + GD + GE + ["pos_id"], "gbm")
pickle.dump((res, preds), open("/home/claude/research/minutes/dev1.pkl", "wb"))
