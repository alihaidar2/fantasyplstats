"""Development, step 2: do the groups add to the boosted model; simpler forms (segments, small trees, wide linear); calibration."""
import sys, pickle, time
sys.path.insert(0, "/home/claude/research/minutes")
import wf
from wf import *
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
f = load("career")
res, preds = pickle.load(open("/home/claude/research/minutes/dev1.pkl", "rb"))
T0 = time.time()
class Seg:
    """one model per situation after the club's last match: did not play / came on / started"""
    def __init__(self, mk, i_start, i_min): self.mk, self.i_start, self.i_min = mk, i_start, i_min
    def seg(self, X): return np.where(X[:, self.i_min] <= 0, 0, np.where(X[:, self.i_start] > 0, 2, 1))
    def fit(self, X, y):
        s = self.seg(X); self.m = {}
        for k in (0, 1, 2):
            self.m[k] = self.mk().fit(X[s == k], y[s == k])
        return self
    def _ap(self, X, fn):
        s = self.seg(X); out = np.zeros(len(X))
        for k in (0, 1, 2):
            if (s == k).any(): out[s == k] = fn(self.m[k], X[s == k])
        return out
    def predict_proba(self, X):
        p = self._ap(X, lambda m, x: m.predict_proba(x)[:, 1]); return np.c_[1 - p, p]
    def predict(self, X): return self._ap(X, lambda m, x: m.predict(x))

_make = wf.make
def make2(family):
    if family == "linS":
        return (lambda: make_pipeline(StandardScaler(), LogisticRegression(C=1.0, max_iter=3000))), (lambda: make_pipeline(StandardScaler(), Ridge(alpha=1.0)))
    if family.startswith("seg:"):
        i_s, i_m = map(int, family.split(":")[1:])
        return (lambda: Seg(lambda: make_pipeline(StandardScaler(), LogisticRegression(C=1.0, max_iter=3000)), i_s, i_m)), \
               (lambda: Seg(lambda: make_pipeline(StandardScaler(), Ridge(alpha=1.0)), i_s, i_m))
    return _make(family)
wf.make = make2

def run(name, feats, family):
    pr = walk(f, f, feats, family, DEV); preds[name] = pr
    res[name] = score(f, pr, DEV)
    c = compare(res[name], res["base"]); s = stats(res[name])
    tab, ece = reliability(pr["start"], f.y_start.values)
    print(f"[{time.time()-T0:5.0f}s] {name:16s} ece {ece:.4f} | " + fmt(c), flush=True)
Z = []
for c in WIDE:
    f["z_" + c] = f[c].fillna(0.0); Z.append("z_" + c)
segf = lambda feats: f"seg:{feats.index('b_start_l1')}:{feats.index('b_min_l1')}"
run("linS_wide", Z, "linS")
run("seg13", BASE13, segf(BASE13))
H = ["r_min_l2", "r_min_l3", "start_l5", "start_l10", "min_l5", "min_l10", "played_e4", "p60_e4", "e_srows", "e_nfix"]
f[["start_l5", "start_l10", "min_l5", "min_l10", "played_e4", "p60_e4"]] = f[["start_l5", "start_l10", "min_l5", "min_l10", "played_e4", "p60_e4"]].fillna(0)
f["min_l5"] /= 90; f["min_l10"] /= 90
run("lin13+H", BASE13 + H, "linS")
run("seg13+H", BASE13 + H, segf(BASE13 + H))
run("seg13+H+C", BASE13 + H + GC[:6], segf(BASE13 + H + GC[:6]))
for n in (30, 60):
    run(f"small{n}_13", BASE13, f"small{n}")
    run(f"small{n}_wide", WIDE, f"small{n}")
run("small60_13+H", BASE13 + H, "small60")
run("small60_13+H+ABCD", BASE13 + H + GA + GB + GC + GD, "small60")
run("small60_wideZ", Z, "small60")
run("seg_wideZ", Z + ["b_start_l1", "b_min_l1"], segf(Z + ["b_start_l1", "b_min_l1"]))
pickle.dump((res, preds), open("/home/claude/research/minutes/dev2.pkl", "wb"))
