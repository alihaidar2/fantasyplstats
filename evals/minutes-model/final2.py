"""Final test, part 2, for the record only (decides nothing): the full boosted model, each group alone,
and the ship candidate's figures over all 130 gameweeks in the backtest's own scoring."""
import sys, pickle, time, json
sys.path.insert(0, "/home/claude/research/minutes")
from wf import *
f = load("career")
M, preds = pickle.load(open("/home/claude/research/minutes/final1.pkl", "rb"))
T0 = time.time(); out = {}
def go(name, feats, family):
    pr = walk(f, f, feats, family, FINAL); preds[name] = pr; M[name] = score(f, pr, FINAL)
    out[name + "_vs_base"] = compare(M[name], M["base"]); print(f"[{time.time()-T0:5.0f}s] {name:14s} vs current: " + fmt(out[name + "_vs_base"]), flush=True)
    if "gbmwide" in M and name != "gbmwide":
        out[name + "_vs_gbmwide"] = compare(M[name], M["gbmwide"]); print(f"        {name:14s} vs gbmwide: " + fmt(out[name + "_vs_gbmwide"], ("brier", "rho")), flush=True)
go("gbmwide", WIDE, "gbm")
go("gbmwide+ABCD", WIDE + GA + GB + GC + GD, "gbm")
for k, g in {"A": GA, "B": GB, "C": GC, "D": GD}.items(): go("gbmwide+" + k, WIDE + g, "gbm")
json.dump(out, open("/home/claude/research/minutes/final2.json", "w"), indent=1, default=float)
# ---- all 130 gameweeks, the backtest's scoring (evaluate.py), for the published figures
dev = walk(f, f, Z, "t60x15", DEV)
allp = {k: np.where(np.isnan(preds["cand"][k]), dev[k], preds["cand"][k]) for k in dev}
p = pd.read_pickle(f"{BT}/preds.pkl")
key = ["season", "fixture", "element"]
new = f[key].copy(); new["c_new"] = points(f, allp); new["ps_new"] = allp["start"]
p = p.merge(new, on=key, how="left")
models = ["c_new", "c_rules_logitmin_crowd", "b_ewm"]
G = BTE.aggregate(p, models); Mx = BTE.gw_metrics(G, {m: m for m in models})
S = BTE.summarise(Mx, models, ref="b_ewm", best="c_rules_logitmin_crowd")
lab = p[(p.season_idx >= 1) & p.total_points.notna()]
ys = (lab.starts > 0).astype(float)
S["starts"] = dict(rows=int(len(lab)), new=float(((lab.ps_new - ys) ** 2).mean()), old=float(((lab.m_start_lgc - ys) ** 2).mean()),
                   last3=float(((lab.start_l3.fillna(0) - ys) ** 2).mean()), base=float(((ys.mean() - ys) ** 2).mean()))
S["n_rel"] = int(G.relevant.sum())
json.dump(S, open("/home/claude/research/minutes/all130.json", "w"), indent=1, default=float)
for m in models + ["_template"]:
    print(m, {k: [round(x, 4) for x in v] for k, v in S[m]["metrics"].items() if k in ("spearman_rel", "mae_rel", "rmse_rel", "r2_rel", "top15_in_top30", "xi_pts")})
for tag in ("vs_ref", "vs_best", "vs_template"):
    print("c_new", tag, {k: [round(x, 4) for x in v] for k, v in S["c_new"].get(tag, {}).items() if k in ("spearman_rel", "mae_rel", "xi_pts")})
print(S["starts"], S["n_rel"])
