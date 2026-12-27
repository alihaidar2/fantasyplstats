"""Team news: how much of the minutes gap could flags and midweek matches close? The plan is docs/team-news-plan.md.

Reads the backtest's and the minutes study's tables and a clone of olbauday/FPL-Elo-Insights (none are in this
repository). Writes results.json beside --out. One thread.

  python3 evals/team-news/run.py --out /home/claude/research/team-news
"""
import argparse, glob, json, os, pickle, re, sys, warnings
import numpy as np, pandas as pd

warnings.filterwarnings("ignore")
ap = argparse.ArgumentParser()
ap.add_argument("--minutes", default="/home/claude/research/minutes")
ap.add_argument("--core", default="/home/claude/research/landscape/repos/FPL-Elo-Insights/data")
ap.add_argument("--out", default="/home/claude/research/team-news")
ap.add_argument("--part", default="ABCD")
args = ap.parse_args()
sys.path.insert(0, args.minutes)
from wf import load, walk, score, stats, compare, points, Z  # noqa: E402
from sklearn.linear_model import LogisticRegression, LinearRegression  # noqa: E402

B = 2000
SEASONS = {2: ("2024-25", "2024-2025"), 3: ("2025-26", "2025-2026"), 4: ("2026-27", "2026-2027")}
KEYS = ("start", "play", "p60", "emin")
OUT = {}
f = load("career")
labelled = f.y_min.notna().values

# ---------------------------------------------------------------- the base forecast (rules-2, walked forward)
cache = f"{args.out}/base.pkl"
if os.path.exists(cache):
    base = pickle.load(open(cache, "rb"))
else:
    _, preds = pickle.load(open(f"{args.minutes}/final1.pkl", "rb"))
    dev = walk(f, f, Z, "t60x15", (2,))
    base = {k: np.where(np.isnan(preds["cand"][k]), dev[k], preds["cand"][k]) for k in KEYS}
    pickle.dump(base, open(cache, "wb"))
truth = {"start": f.y_start.values.astype(float), "play": f.y_play.values.astype(float), "p60": f.y_p60.values.astype(float),
         "emin": f.y_min.values.astype(float)}

# ---------------------------------------------------------------- flags: the row labelled gw g is the view before deadline g+1
snaps = []
for s, (_, folder) in SEASONS.items():
    path = f"{args.core}/{folder}/playerstats.csv"
    if not os.path.exists(path):
        path = f"{args.core}/{folder}/playerstats/playerstats.csv"
    d = pd.read_csv(path, low_memory=False)
    d = d[["id", "gw", "status", "chance_of_playing_next_round", "now_cost"] + (["news"] if "news" in d else [])].copy()
    d["season_idx"] = s
    snaps.append(d)
snap = pd.concat(snaps).rename(columns={"id": "element", "chance_of_playing_next_round": "chance"})
snap["gw"] += 1
if "news" not in snap:
    snap["news"] = np.nan
f = f.merge(snap, on=["season_idx", "gw", "element"], how="left")
assert len(f) == len(labelled)
pm = f[f.now_cost.notna()].groupby("t").apply(lambda g: float(((g.now_cost - g.price).abs() < 0.01).mean()))
elig_t = sorted(t for t, v in pm.items() if v >= 0.995 and labelled[f.t.values == t].any())
OUT["deadlines"] = {"price_match": {int(t): round(v, 4) for t, v in pm.items()}, "eligible": [int(t) for t in elig_t]}
elig = f.t.isin(elig_t).values & labelled
f["chance"] = f.chance.fillna(100.0)
f["status"] = f.status.fillna("a")
flagged = ((f.status != "a") | (f.chance < 100)).values


def group(r_status, r_chance):
    g = np.full(len(r_status), "none", dtype=object)
    fl = (r_status != "a") | (r_chance < 100)
    g[fl] = "other"
    g[fl & (r_chance == 75)] = "c75"
    g[fl & (r_chance == 50)] = "c50"
    g[fl & (r_chance == 25)] = "c25"
    g[fl & (r_chance == 0) & (r_status == "i")] = "out_injured"
    g[fl & (r_chance == 0) & (r_status == "s")] = "out_suspended"
    g[fl & (r_chance == 0) & np.isin(r_status, ["u", "n"])] = "out_gone"
    return g


f["grp"] = group(f.status.values, f.chance.values)
GROUPS = ["c75", "c50", "c25", "out_injured", "out_suspended", "out_gone", "other"]

MONTHS = {m: i + 1 for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"])}


def text_class(news, kickoff):
    if not isinstance(news, str) or not news.strip():
        return "none"
    t = news.lower()
    m = re.search(r"expected back (\d{1,2}) (\w{3})", t)
    if m and m.group(2) in MONTHS:
        mo, day = MONTHS[m.group(2)], int(m.group(1))
        year = kickoff.year + (1 if mo < kickoff.month - 6 else (-1 if mo > kickoff.month + 6 else 0))
        try:
            back = pd.Timestamp(year=year, month=mo, day=day, tz="UTC")
        except ValueError:
            return "other_text"
        return "back_by" if back <= kickoff.normalize() + pd.Timedelta(days=1) else "back_later"
    if "unknown return" in t:
        return "unknown_return"
    if "suspend" in t:
        return "suspended"
    if "loan" in t or "joined" in t or "transfer" in t or "left the club" in t:
        return "away"
    if "illness" in t or " ill" in t:
        return "illness"
    return "other_text"


f["kick"] = pd.to_datetime(f.kickoff, utc=True)
f["txt"] = [text_class(n, k) for n, k in zip(f.news.values, f.kick)]
TEXTS = ["back_by", "back_later", "unknown_return", "suspended", "away", "illness", "other_text"]


def mask(pr, m):
    return {k: np.where(m, pr[k], np.nan) for k in KEYS}


def mix(m):
    """truth where m, base elsewhere"""
    return {k: np.where(m, truth[k], base[k]) for k in KEYS}


def per_gw(pr, m, xi=False):
    return score(f, mask(pr, m), (2, 3, 4), xi=xi)


def boot_share(Mx, Mb, Mt, seed=5):
    ts = Mb.index
    x, b, t = Mx.rho.reindex(ts).values, Mb.rho.values, Mt.rho.reindex(ts).values
    rng = np.random.default_rng(seed)
    idx = rng.integers(0, len(ts), (B, len(ts)))
    dr = x[idx].mean(1) - b[idx].mean(1)
    sh = dr / (t[idx].mean(1) - b[idx].mean(1))
    q = lambda v: [float(np.percentile(v, 2.5)), float(np.percentile(v, 97.5))]
    return dict(rho=float(x.mean()), gain=float(x.mean() - b.mean()), gain_ci=q(dr),
                share=float((x.mean() - b.mean()) / (t.mean() - b.mean())), share_ci=q(sh))


def brief(c, keys=("brier", "rho", "min_mae", "pts_mae", "xi")):
    return {k: {a: round(float(v), 5) for a, v in c[k].items()} for k in keys if k in c}


# ---------------------------------------------------------------- Part A: bounds
if "A" in args.part:
    Mb = per_gw(base, elig); Mt = per_gw(truth, elig)
    hi, lo = base["start"] >= 0.7, base["start"] < 0.3
    cases = {"truth_everywhere": np.ones(len(f), bool), "truth_flagged": flagged, "truth_unflagged": ~flagged,
             "truth_unflagged_70plus": ~flagged & hi, "truth_unflagged_under30": ~flagged & lo, "truth_unflagged_between": ~flagged & ~hi & ~lo}
    A = {"gameweeks": len(Mb), "rows": int(elig.sum()), "base_rho": float(Mb.rho.mean()), "base_brier": stats(Mb)["brier"]}
    for name, m in cases.items():
        A[name] = boot_share(per_gw(mix(m), elig), Mb, Mt)
    e = f[elig].assign(ps=base["start"][elig], fl=flagged[elig])
    rel = (e.own_pct >= 1.0) | (e.bt_start_l3.fillna(0) > 0)
    A["rows_flagged_share"] = float(e.fl.mean()); A["relevant_rows_flagged_share"] = float(e.fl[rel].mean())
    reg = e[(e.ps >= 0.7)]
    A["regulars"] = dict(rows=len(reg), did_not_start=int((reg.y_start == 0).sum()), of_those_flagged=int(((reg.y_start == 0) & reg.fl).sum()),
                         start_rate_unflagged=float(reg.y_start[~reg.fl].mean()), start_rate_flagged=float(reg.y_start[reg.fl].mean()),
                         base_avg_unflagged=float(reg.ps[~reg.fl].mean()), base_avg_flagged=float(reg.ps[reg.fl].mean()))
    A["by_group"] = {g: dict(rows=int(len(x)), base_start=float(x.ps.mean()), started=float(x.y_start.mean()), played=float(x.y_play.mean()))
                     for g, x in e.groupby("grp")}
    OUT["A"] = A
    print("A", json.dumps(A, indent=1, default=float), flush=True)


# ---------------------------------------------------------------- second stage, refitted before every gameweek
def logit(p):
    p = np.clip(p, 1e-4, 1 - 1e-4)
    return np.log(p / (1 - p))


def second_stage(X, ts_all, burn, interact=None):
    """X: extra columns (n, k). Returns predictions for rows of the gameweeks after the first `burn` of ts_all."""
    out = {k: np.full(len(f), np.nan) for k in KEYS}
    tv = f.t.values
    rows_all = np.isin(tv, ts_all) & labelled
    for t in ts_all[burn:]:
        tr = rows_all & (tv < t); te = rows_all & (tv == t)
        for k in ("start", "play", "p60"):
            lb = logit(base[k])[:, None]
            XX = np.hstack([lb, X] + ([X[:, interact] * lb] if interact is not None else []))
            m = LogisticRegression(C=1.0, max_iter=2000).fit(XX[tr], truth[k][tr].astype(int))
            out[k][te] = m.predict_proba(XX[te])[:, 1]
        eb = base["emin"][:, None]
        XX = np.hstack([eb, X, X * eb])
        m = LinearRegression().fit(XX[tr], truth["emin"][tr])
        out["emin"][te] = np.clip(m.predict(XX[te]), 0, 90)
        out["p60"][te] = np.minimum(out["p60"][te], out["play"][te])
    return out


if "B" in args.part:
    ts = np.array(elig_t); test = np.isin(f.t.values, ts[12:]) & labelled
    mult = {k: base[k] * f.chance.values / 100.0 for k in KEYS}
    G = np.column_stack([(f.grp.values == g).astype(float) for g in GROUPS])
    fit = second_stage(G, ts, 12)
    Mb = per_gw(base, test, xi=True); M1 = per_gw(mult, test, xi=True); M2 = per_gw(fit, test, xi=True); Mt = per_gw(truth, test)
    Bo = {"gameweeks": len(Mb), "rows": int(test.sum()),
          "1_site_rule_vs_base": brief(compare(M1, Mb, B)), "2_fitted_vs_base": brief(compare(M2, Mb, B)), "2_fitted_vs_1": brief(compare(M2, M1, B)),
          "truth_rho": float(Mt.rho.mean()),
          "gap_closed_1": boot_share(M1, Mb, Mt), "gap_closed_2": boot_share(M2, Mb, Mt)}
    # the fitted adjustment as plain multipliers, for reading: actual over base by group on the test rows
    e = f[test].assign(b=base["start"][test], m1=mult["start"][test], m2=fit["start"][test])
    Bo["by_group"] = {g: dict(rows=int(len(x)), base=float(x.b.mean()), site_rule=float(x.m1.mean()), fitted=float(x.m2.mean()), started=float(x.y_start.mean()))
                      for g, x in e.groupby("grp")}
    # text: seasons 3 and 4
    tx = np.array([t for t in elig_t if t >= 300]); ttest = np.isin(f.t.values, tx[12:]) & labelled
    T = np.column_stack([(f.txt.values == c).astype(float) for c in TEXTS])
    fit_g = second_stage(G, tx, 12); fit_t = second_stage(np.hstack([G, T]), tx, 12)
    Mg = per_gw(fit_g, ttest); Mx = per_gw(fit_t, ttest)
    Bo["3_text_vs_2"] = dict(gameweeks=len(Mg), **brief(compare(Mx, Mg, B)))
    e = f[ttest & flagged]
    Bo["text_classes"] = {f"{g}|{c}": dict(rows=int(len(x)), started=float(x.y_start.mean()), played=float(x.y_play.mean()))
                          for (g, c), x in e.groupby(["grp", "txt"]) if len(x) >= 30}
    OUT["B"] = Bo
    print("B", json.dumps(Bo, indent=1, default=float), flush=True)

# ---------------------------------------------------------------- Part C: midweek matches
if "C" in args.part or "D" in args.part:
    ms, ps = [], []
    for s in (3, 4):
        folder = SEASONS[s][1]
        teams = pd.read_csv(f"{args.core}/{folder}/teams.csv")
        for tdir in glob.glob(f"{args.core}/{folder}/By Tournament/*"):
            tour = os.path.basename(tdir)
            if tour in ("Premier League", "Friendlies"):
                continue
            for g in glob.glob(tdir + "/GW*"):
                try:
                    m = pd.read_csv(g + "/matches.csv"); p = pd.read_csv(g + "/playermatchstats.csv", low_memory=False)
                except Exception:
                    continue
                m = m[["match_id", "kickoff_time", "home_team", "away_team", "finished"]].copy(); m["season_idx"] = s; m["tour"] = tour
                ms.append(m); ps.append(p[["player_id", "match_id", "minutes_played"]].assign(season_idx=s))
        teams["season_idx"] = s
        ms.append(teams[["code", "name", "season_idx"]].assign(match_id=None))
    allm = pd.concat([m for m in ms if "kickoff_time" in m]).drop_duplicates("match_id")
    names = pd.concat([m for m in ms if "code" in m])
    allm["ko"] = pd.to_datetime(allm.kickoff_time, utc=True, errors="coerce", format="ISO8601")
    allm = allm[allm.ko.notna()]
    pmin = pd.concat(ps).groupby(["season_idx", "match_id", "player_id"]).minutes_played.sum()
    long = pd.concat([allm[["season_idx", "match_id", "ko", "tour", "finished"]].assign(code=allm[c]) for c in ("home_team", "away_team")]).dropna(subset=["code"])
    long = long.merge(names[["code", "name", "season_idx"]], on=["code", "season_idx"])
    pteams = set(f.team.unique())
    alias = {"Manchester City": "Man City", "Manchester United": "Man Utd", "Tottenham Hotspur": "Spurs", "Tottenham": "Spurs", "Nottingham Forest": "Nott'm Forest",
             "Newcastle United": "Newcastle", "Leeds United": "Leeds", "Brighton & Hove Albion": "Brighton", "Wolverhampton Wanderers": "Wolves",
             "West Ham United": "West Ham", "AFC Bournemouth": "Bournemouth"}
    long["team"] = long.name.map(lambda n: n if n in pteams else alias.get(n, n))
    OUT["midweek_matches"] = dict(club_matches=len(long), unmatched_names=sorted(set(long.team) - pteams), by_tour=long.groupby(["season_idx", "tour"]).size().astype(int).to_dict().__str__())
    cov = ((f.season_idx == 3) & (f.gw <= 21)) | ((f.season_idx == 4) & (f.gw <= 16))
    cov = cov.values & labelled
    n = len(f)
    mid_prev = np.zeros(n); mid_min = np.zeros(n); mid_next = np.zeros(n); rest_all = f.a_rest.fillna(14).clip(upper=14).values.astype(float).copy()
    by_team = {k: g.sort_values("ko") for k, g in long.groupby(["season_idx", "team"])}
    kick = f.kick.values.astype("datetime64[ns]")
    for i in np.where(cov)[0]:
        g = by_team.get((f.season_idx.values[i], f.team.values[i]))
        if g is None:
            continue
        dd = (kick[i] - g.ko.values.astype("datetime64[ns]")) / np.timedelta64(1, "D")
        before = (dd > 0) & (dd <= 4)
        if before.any():
            j = np.where(before)[0][-1]
            mid_prev[i] = 1
            mid_min[i] = pmin.get((f.season_idx.values[i], g.match_id.values[j], f.element.values[i]), 0.0)
        if (dd > 0).any():
            rest_all[i] = min(rest_all[i], dd[dd > 0].min())
        if ((dd < 0) & (dd >= -4)).any():
            mid_next[i] = 1
    f["mid_prev"] = mid_prev; f["mid_min"] = mid_min; f["mid_next"] = mid_next; f["rest_all"] = rest_all

if "C" in args.part:
    C = {"gameweeks": int(f.t[cov].nunique()), "rows": int(cov.sum()), "rows_after_midweek": int((cov & (mid_prev > 0)).sum())}
    e = f[cov].assign(ps=base["start"][cov])
    e["load"] = np.select([e.mid_prev == 0, e.mid_min == 0, e.mid_min < 60], ["club had none", "did not play", "under 60"], "60 or more")
    reg = e[e.ps >= 0.7]

    def ci_rate(x):
        ts_ = x.t.unique(); rng = np.random.default_rng(3); v = []
        gsum = x.groupby("t").agg(a=("y_start", "sum"), p=("ps", "sum"), n=("ps", "size")).reindex(ts_)
        for _ in range(B):
            s_ = gsum.iloc[rng.integers(0, len(ts_), len(ts_))]
            v.append((s_.a.sum() - s_.p.sum()) / s_.n.sum())
        return [float(np.percentile(v, 2.5)), float(np.percentile(v, 97.5))]

    C["regulars_by_load"] = {k: dict(rows=int(len(x)), base=float(x.ps.mean()), started=float(x.y_start.mean()), started_minus_base_ci=ci_rate(x))
                             for k, x in reg.groupby("load")}
    Mb = per_gw(base, cov); Mt = per_gw(truth, cov)
    C["base_rho"] = float(Mb.rho.mean()); C["truth_rho"] = float(Mt.rho.mean())
    C["truth_after_midweek"] = boot_share(per_gw(mix(mid_prev > 0), cov), Mb, Mt)
    C["truth_played60_midweek"] = boot_share(per_gw(mix((mid_prev > 0) & (mid_min >= 60)), cov), Mb, Mt)
    C["truth_played_midweek"] = boot_share(per_gw(mix((mid_prev > 0) & (mid_min > 0)), cov), Mb, Mt)
    ts = np.array(sorted(f.t[cov].unique())); test = np.isin(f.t.values, ts[12:]) & labelled
    X = np.column_stack([mid_prev, mid_min / 90.0, (mid_min >= 60).astype(float), mid_next, rest_all / 14.0])
    fit = second_stage(X, ts, 12, interact=[2])
    Mb2 = per_gw(base, test, xi=True); M3 = per_gw(fit, test, xi=True)
    C["fitted_vs_base"] = dict(gameweeks=len(Mb2), **brief(compare(M3, Mb2, B)))
    OUT["C"] = C
    print("C", json.dumps(C, indent=1, default=float), flush=True)

# ---------------------------------------------------------------- Part D: described only
if "D" in args.part:
    D = {}
    # two gameweeks ahead: the flag seen before deadline g, and whether he played in gameweek g+1
    pg = f[labelled].groupby(["season_idx", "gw", "element"]).agg(played=("y_play", "max"), t=("t", "first")).reset_index()
    one = f[elig].groupby(["season_idx", "gw", "element"]).agg(grp=("grp", "first"), txt=("txt", "first"), usual=("played_l5", "first"),
                                                              chance=("chance", "first"), status=("status", "first"), played1=("y_play", "max")).reset_index()
    nxt = pg.assign(gw=pg.gw - 1).rename(columns={"played": "played2"})[["season_idx", "gw", "element", "played2"]]
    two = one.merge(nxt, on=["season_idx", "gw", "element"])
    two["rule"] = np.where(two.status == "u", two.chance / 100, 1 - (1 - two.chance / 100) / 2)
    two = two[two.usual.notna()]
    D["two_ahead_by_group"] = {g: dict(players=int(len(x)), usual=float(x.usual.mean()), played_next=float(x.played1.mean()), played_after_next=float(x.played2.mean()),
                                      ratio_after_next=float(x.played2.mean() / max(x.usual.mean(), 1e-9)), site_rule=float(x.rule.mean()))
                               for g, x in two.groupby("grp")}
    D["two_ahead_by_text"] = {f"{g}|{c}": dict(players=int(len(x)), usual=float(x.usual.mean()), played_after_next=float(x.played2.mean()),
                                                ratio_after_next=float(x.played2.mean() / max(x.usual.mean(), 1e-9)), site_rule=float(x.rule.mean()))
                              for (g, c), x in two[two.grp != "none"].groupby(["grp", "txt"]) if len(x) >= 30 and c != "none"}
    al = labelled & f.season_idx.isin([1, 2, 3, 4]).values & ~np.isnan(base["start"])
    e = f[al].assign(e2=(base["start"][al] - f.y_start.values[al]) ** 2)
    brk = (e.a_rest >= 12) & (e.gw > 1) & e.kick.dt.month.isin([9, 10, 11, 3])
    D["after_international_break"] = dict(rows=int(brk.sum()), gameweeks=int(e.t[brk].nunique()), brier=float(e.e2[brk].mean()), brier_elsewhere=float(e.e2[~brk].mean()))
    OUT["D"] = D
    print("D", json.dumps(D, indent=1, default=float), flush=True)

path = f"{args.out}/results.json"
old = json.load(open(path)) if os.path.exists(path) else {}
old.update(OUT)
json.dump(old, open(path, "w"), indent=1, default=float)
