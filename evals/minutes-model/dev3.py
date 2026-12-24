"""Development, step 3: an exportable boosted model, calibration, and site mode (season-only inputs, gameweek 5 on)."""
import sys, pickle, time
sys.path.insert(0, "/home/claude/research/minutes")
from wf import *
f = load("career"); fs = load("season")
res, preds = pickle.load(open("/home/claude/research/minutes/dev2.pkl", "rb"))
T0 = time.time()
def run(name, feats, family):
    pr = walk(f, f, feats, family, DEV); preds[name] = pr
    res[name] = score(f, pr, DEV)
    c = compare(res[name], res["base"])
    print(f"[{time.time()-T0:5.0f}s] {name:16s} ece {reliability(pr['start'], f.y_start.values)[1]:.4f} | " + fmt(c), flush=True)
run("gbmwideZ", Z, "gbm")
run("t60x15_Z", Z, "t60x15")
print("t60x15_Z keeps of gbmwide+ABCD's gain: brier", round((stats(res["t60x15_Z"])["brier"] - stats(res["base"])["brier"]) / (stats(res["gbmwide+ABCD"])["brier"] - stats(res["base"])["brier"]), 3),
      "rho", round((stats(res["t60x15_Z"])["rho"] - stats(res["base"])["rho"]) / (stats(res["gbmwide+ABCD"])["rho"] - stats(res["base"])["rho"]), 3), flush=True)
for nm in ["base", "t60x15_Z", "gbmwide+ABCD"]:
    s = stats(score(f, preds[nm], DEV)); print(f"  slices {nm}: double {s['brier|double']:.4f} second match {s['brier|leg2']:.4f} gw1-4 {s['brier|early']:.4f}", flush=True)
pickle.dump((res, preds), open("/home/claude/research/minutes/dev3.pkl", "wb"))
print("site mode (inputs from the same season only; gameweeks 5 on):", flush=True)
site = {}
def srun(name, train, feats, family):
    pr = walk(train, fs, feats, family, DEV); preds["site_" + name] = pr
    site[name] = score(fs, pr, DEV, min_gw=5)
    c = compare(site[name], site["base_careerfit"]) if "base_careerfit" in site else None
    s = stats(site[name])
    print(f"[{time.time()-T0:5.0f}s] {name:20s} brier {s['brier']:.5f} rho {s['rho']:.4f}" + (" | " + fmt(c) if c else ""), flush=True)
srun("base_careerfit", f, BASE13, "lin")       # what the site does today
srun("base_seasonfit", fs, BASE13, "lin")
srun("t60x15_careerfit", f, Z, "t60x15")
srun("t60x15_seasonfit", fs, Z, "t60x15")
srun("gbm_seasonfit", fs, Z, "gbm")
res["site"] = site
pickle.dump((res, preds), open("/home/claude/research/minutes/dev3.pkl", "wb"))

# how big is the exported table? (models fitted on the rows before 2025/26 only)
import export as EX, lightgbm as lgb
kw = dict(LGBM, n_estimators=60, num_leaves=15, learning_rate=0.1)
for nm, fr in (("career", f), ("season", fs)):
    tr = fr[fr.y_min.notna() & (fr.season_idx < 3)]; X = tr[Z].values; tot = 0
    for k, y in TARGETS:
        m = (lgb.LGBMRegressor(**kw).fit(X, tr[y].values) if k == "emin" else lgb.LGBMClassifier(**kw).fit(X, (tr[y].values > 0).astype(int)))
        sc = 1000 if k == "emin" else 100000
        tb = EX.table(m.booster_, X, sc); tot += len(EX.dumps(tb))
        raw = m.booster_.predict(X, raw_score=True); mine = EX.predict(tb, X, sc)
        print(f"  table {nm} {k}: {len(EX.dumps(tb))} bytes, largest gap from LightGBM (raw score) {np.abs(raw - mine).max():.2e}", flush=True)
    print(f"  table {nm} total {tot} bytes")
