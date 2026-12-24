"""Walk-forward engine and scoring for the minutes study (see docs/minutes-model-plan.md in the repo)."""
import os, sys, json, time, warnings
import numpy as np, pandas as pd
warnings.filterwarnings("ignore")
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(0, "/home/claude/research/backtest")
import lightgbm as lgb
from sklearn.linear_model import LogisticRegression, Ridge
from scipy.stats import spearmanr
from features import BASE13, WIDE, GA, GB, GC, GD, GE
import model as BTM            # the backtest's rules model (component), unchanged
import evaluate as BTE         # its best-XI solver

BT = "/home/claude/research/backtest/work"
BLOCK_STARTS = [1, 7, 13, 19, 25, 32]
DEV = (1, 2); FINAL = (3, 4)
LGBM = dict(n_estimators=100, learning_rate=0.07, num_leaves=15, min_child_samples=80, subsample=0.8, subsample_freq=1,
            colsample_bytree=0.8, reg_lambda=5.0, n_jobs=1, verbose=-1, random_state=7)
SMALL = lambda n: dict(n_estimators=n, learning_rate=0.1, max_depth=3, num_leaves=8, min_child_samples=80, subsample=0.8,
                       subsample_freq=1, colsample_bytree=0.8, reg_lambda=5.0, n_jobs=1, verbose=-1, random_state=7)
TARGETS = [("start", "y_start"), ("play", "y_play"), ("p60", "y_p60"), ("emin", "y_min")]
_cache = {}


def load(scope):
    if scope not in _cache:
        f = pd.read_pickle(f"{HERE}/feat_{scope}.pkl")
        p = pd.read_pickle(f"{BT}/preds.pkl")
        keep = ["season", "fixture", "element", "sh_g", "sh_a", "r_saves90", "r_bonus90", "r_yellow90", "r_dc90", "lam_for_blend",
                "lam_against_blend", "p_cs", "m_start_lgc", "m_play_lgc", "m_p60_lgc", "m_emin_lgc", "m_start_c", "m_play_c",
                "m_p60_c", "m_emin_c", "c_rules_logitmin_crowd", "c_rules_crowdmin", "start_l3"]
        f = f.merge(p[keep].rename(columns={"start_l3": "bt_start_l3"}), on=["season", "fixture", "element"], how="left")
        assert f.t.is_monotonic_increasing
        for c in WIDE:
            f["z_" + c] = f[c].fillna(0.0)
        _cache[scope] = f
    return _cache[scope]


def blocks(f, seasons):
    out = []
    for s in seasons:
        mx = f[(f.season_idx == s) & f.y_min.notna()].gw.max()
        st = [b for b in BLOCK_STARTS if b <= mx]
        for a, b in zip(st, st[1:] + [mx + 1]):
            out.append((s, a, b - 1))
    return out


def make(family):
    if family == "lin":
        return (lambda: LogisticRegression(C=1.0, max_iter=3000)), (lambda: Ridge(alpha=1.0))
    if family == "gbm":
        return (lambda: lgb.LGBMClassifier(**LGBM)), (lambda: lgb.LGBMRegressor(**LGBM))
    if family.startswith("t"):                      # t<trees>x<leaves>: the backtest's settings with fewer trees, learning rate 0.1
        n, l = map(int, family[1:].split("x"))
        kw = dict(LGBM, n_estimators=n, num_leaves=l, learning_rate=0.1)
        return (lambda: lgb.LGBMClassifier(**kw)), (lambda: lgb.LGBMRegressor(**kw))
    if family.startswith("small"):
        n = int(family[5:])
        return (lambda: lgb.LGBMClassifier(**SMALL(n))), (lambda: lgb.LGBMRegressor(**SMALL(n)))
    raise ValueError(family)


def walk(train, test, feats, family, seasons, keep_models=False):
    """Predictions for the test frame's rows in `seasons`; models fitted on the train frame's earlier rows.
    train and test have the same rows in the same order (they differ only in how the inputs were built)."""
    assert len(train) == len(test)
    lab = train.y_min.notna().values
    out = {k: np.full(len(test), np.nan) for k, _ in TARGETS}
    models = []
    mc, mr = make(family)
    for (s, a, b) in blocks(train, seasons):
        tr = np.where(lab & (train.t.values < s * 100 + a))[0]
        te = np.where((test.season_idx.values == s) & (test.gw.values >= a) & (test.gw.values <= b))[0]
        X = train[feats].values[tr]; Xt = test[feats].values[te]
        fitted = {}
        for k, y in TARGETS:
            yv = train[y].values[tr]
            if k == "emin":
                m = mr().fit(X, yv); out[k][te] = np.clip(m.predict(Xt), 0, 90)
            else:
                m = mc().fit(X, (yv > 0).astype(int)); out[k][te] = m.predict_proba(Xt)[:, 1]
            fitted[k] = m
        if keep_models:
            models.append(((s, a, b), fitted))
    return (out, models) if keep_models else out


def points(f, pr):
    """the backtest's rules model fed these four minutes outputs"""
    e = np.nan_to_num(pr["emin"]); pp = np.nan_to_num(pr["play"]); p6 = np.nan_to_num(pr["p60"])
    return BTM.component(f, e, pp, p6, f.lam_for_blend.values, f.lam_against_blend.values, f.p_cs.values)


PRICE_BINS = [0, 4.95, 6.45, 8.95, 99]; PRICE_LAB = ["to 4.9", "5.0-6.4", "6.5-8.9", "9.0+"]


def score(f, pr, seasons, min_gw=1, xi=False):
    """per-gameweek sums for every measure; rows = gameweeks"""
    d = f[["t", "season_idx", "gw", "element", "pos", "team", "price", "own_pct", "bt_start_l3", "n_fix", "a_leg2", "y_start",
           "y_min", "total_points"]].copy()
    d["ps"] = pr["start"]; d["em"] = pr["emin"]; d["xp"] = points(f, pr)
    d = d[d.season_idx.isin(seasons) & d.y_min.notna() & (d.gw >= min_gw) & ~np.isnan(d.ps)]
    d["pb"] = pd.cut(d.price, PRICE_BINS, labels=PRICE_LAB).astype(str)
    d["e2"] = (d.ps - d.y_start) ** 2
    eps = 1e-6; pc = d.ps.clip(eps, 1 - eps)
    d["ll"] = -(d.y_start * np.log(pc) + (1 - d.y_start) * np.log(1 - pc))
    d["mae"] = (d.em - d.y_min).abs(); d["mse"] = (d.em - d.y_min) ** 2
    rows = []
    for t, g in d.groupby("t"):
        r = dict(t=t, season_idx=int(g.season_idx.iloc[0]), gw=int(g.gw.iloc[0]), n=len(g), sse=g.e2.sum(), ll=g.ll.sum(),
                 m_sae=g.mae.sum(), m_sse=g.mse.sum())
        for k, col in (("pos", "pos"), ("pb", "pb")):
            for v, gg in g.groupby(col):
                r[f"n|{v}"] = len(gg); r[f"sse|{v}"] = gg.e2.sum()
        dd = g[g.n_fix > 1]; r["n|double"] = len(dd); r["sse|double"] = dd.e2.sum()
        l2 = g[g.a_leg2 > 0]; r["n|leg2"] = len(l2); r["sse|leg2"] = l2.e2.sum()
        ea = g[g.gw <= 4]; r["n|early"] = len(ea); r["sse|early"] = ea.e2.sum()
        G = g.groupby("element").agg(xp=("xp", "sum"), y=("total_points", "sum"), own=("own_pct", "first"), l3=("bt_start_l3", "first"),
                                     pos=("pos", "first"), pb=("pb", "first"), team=("team", "first"), price=("price", "first"))
        rel = ((G.own >= 1.0) | (G.l3.fillna(0) > 0)).values
        y = G.y.values.astype(float); s = G.xp.values
        r.update(n_rel=int(rel.sum()), rho=spearmanr(s[rel], y[rel]).statistic, p_sae=np.abs(s - y)[rel].sum(),
                 p_sse=((s - y) ** 2)[rel].sum(), sst=((y[rel] - y[rel].mean()) ** 2).sum())
        for col in ("pos", "pb"):
            for v in np.unique(G[col].values):
                k = rel & (G[col].values == v)
                r[f"nrel|{v}"] = int(k.sum()); r[f"psae|{v}"] = np.abs(s - y)[k].sum()
        if xi:
            sel = BTE.best_xi(s, G.pos.values, G.team.values, G.price.values)
            r["xi"] = float(y[sel].sum())
        rows.append(r)
    return pd.DataFrame(rows).fillna(0.0).set_index("t")


def stats(M):
    o = dict(brier=M.sse.sum() / M.n.sum(), logloss=M.ll.sum() / M.n.sum(), min_mae=M.m_sae.sum() / M.n.sum(),
             min_rmse=np.sqrt(M.m_sse.sum() / M.n.sum()), rho=M.rho.mean(), pts_mae=M.p_sae.sum() / M.n_rel.sum(),
             pts_rmse=np.sqrt(M.p_sse.sum() / M.n_rel.sum()), r2=1 - M.p_sse.sum() / M.sst.sum())
    if "xi" in M: o["xi"] = M.xi.mean()
    for c in M.columns:
        if c.startswith("sse|"):
            v = c[4:]; n = M[f"n|{v}"].sum()
            o[f"brier|{v}"] = M[c].sum() / n if n else np.nan
        if c.startswith("psae|"):
            v = c[5:]; n = M[f"nrel|{v}"].sum()
            o[f"pts_mae|{v}"] = M[c].sum() / n if n else np.nan
    return o


def compare(Mc, Mb, B=2000, seed=11, levels=(95,)):
    """candidate minus baseline: point estimates and paired bootstrap intervals over gameweeks"""
    ts = Mc.index.intersection(Mb.index); Mc = Mc.loc[ts]; Mb = Mb.loc[ts]
    rng = np.random.default_rng(seed); n = len(ts)
    sc, sb = stats(Mc), stats(Mb)
    keys = [k for k in sc if k in sb]
    draws = {k: np.empty(B) for k in keys}
    for b in range(B):
        i = rng.integers(0, n, n)
        a, c = stats(Mc.iloc[i]), stats(Mb.iloc[i])
        for k in keys: draws[k][b] = a[k] - c[k]
    out = {}
    for k in keys:
        out[k] = dict(cand=sc[k], base=sb[k], diff=sc[k] - sb[k])
        for L in levels:
            lo = (100 - L) / 2
            out[k][f"lo{L}"] = float(np.nanpercentile(draws[k], lo)); out[k][f"hi{L}"] = float(np.nanpercentile(draws[k], 100 - lo))
    return out


def reliability(prob, y, bins=10):
    ok = ~np.isnan(prob) & ~np.isnan(y); prob = prob[ok]; y = y[ok]
    idx = np.clip((prob * bins).astype(int), 0, bins - 1); tab = []
    for b in range(bins):
        k = idx == b
        if k.sum(): tab.append([round(float(prob[k].mean()), 4), round(float(y[k].mean()), 4), int(k.sum())])
    return tab, float(sum(abs(a - o) * n for a, o, n in tab) / len(y))


def fmt(c, keys=("brier", "rho", "min_mae", "pts_mae")):
    return "  ".join(f"{k} {c[k]['cand']:.4f} ({c[k]['diff']:+.4f} [{c[k]['lo95']:+.4f},{c[k]['hi95']:+.4f}])" for k in keys)

Z = ["z_" + c for c in WIDE]


def calibrate(f, pr, seasons, kind):
    """start chance recalibrated walk-forward: each refit block uses a map fitted on the predictions of earlier blocks only"""
    from sklearn.isotonic import IsotonicRegression
    p = pr["start"]; y = f.y_start.values; out = p.copy()
    lg = lambda v: np.log(np.clip(v, 1e-5, 1 - 1e-5) / (1 - np.clip(v, 1e-5, 1 - 1e-5)))
    bl = blocks(f, seasons)
    for (s, a, b) in bl[1:]:
        past = np.where(~np.isnan(p) & ~np.isnan(y) & (f.t.values < s * 100 + a) & f.season_idx.isin(seasons).values)[0]
        te = np.where((f.season_idx.values == s) & (f.gw.values >= a) & (f.gw.values <= b))[0]
        if kind == "platt":
            m = LogisticRegression(C=1e6, max_iter=1000).fit(lg(p[past])[:, None], y[past].astype(int))
            out[te] = m.predict_proba(lg(p[te])[:, None])[:, 1]
        else:
            m = IsotonicRegression(y_min=0, y_max=1, out_of_bounds="clip").fit(p[past], y[past])
            out[te] = m.predict(p[te])
    return dict(pr, start=out)
