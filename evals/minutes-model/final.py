"""The final test (2025/26 and 2026/27 gameweeks 1-16), run once. Part 1: the ship candidate against the ship rule."""
import sys, pickle, time, json
sys.path.insert(0, "/home/claude/research/minutes")
from wf import *
f = load("career"); fs = load("season")
T0 = time.time(); out = {}; preds = {}
def go(name, train, test, feats, family, min_gw=1):
    pr = walk(train, test, feats, family, FINAL); preds[name] = pr
    M = score(test, pr, FINAL, min_gw=min_gw, xi=True)
    print(f"[{time.time()-T0:5.0f}s] {name} done", flush=True)
    return M
M = {}
M["base"] = go("base", f, f, BASE13, "lin")
M["cand"] = go("cand", f, f, Z, "t60x15")
M["site_base"] = go("site_base", f, fs, BASE13, "lin", 5)
M["site_cand"] = go("site_cand", fs, fs, Z, "t60x15", 5)
pickle.dump((M, preds), open("/home/claude/research/minutes/final1.pkl", "wb"))
for a, b in (("cand", "base"), ("site_cand", "site_base")):
    c = compare(M[a], M[b], levels=(95, 99.4)); out[f"{a}_vs_{b}"] = c
    print(f"\n{a} minus {b}")
    for k, v in c.items():
        print(f"  {k:18s} cand {v['cand']:.4f} base {v['base']:.4f} diff {v['diff']:+.4f} 95% [{v['lo95']:+.4f},{v['hi95']:+.4f}] 99.4% [{v['lo99.4']:+.4f},{v['hi99.4']:+.4f}]", flush=True)
    for s in FINAL:
        cs = compare(M[a][M[a].season_idx == s], M[b][M[b].season_idx == s]); out[f"{a}_vs_{b}_season{s}"] = cs
        print(f"  season {s}: " + fmt(cs))
for nm, fr in (("base", f), ("cand", f), ("site_base", fs), ("site_cand", fs)):
    k = fr.season_idx.isin(FINAL).values & (fr.gw.values >= (5 if nm.startswith("site") else 1))
    tab, ece = reliability(np.where(k, preds[nm]["start"], np.nan), fr.y_start.values)
    out[f"calibration_{nm}"] = dict(ece=ece, bins=tab); print(nm, "ece", round(ece, 4), tab)
json.dump(out, open("/home/claude/research/minutes/final1.json", "w"), indent=1, default=float)
