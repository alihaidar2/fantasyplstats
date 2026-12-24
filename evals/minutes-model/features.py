"""Features for the minutes study. Built from the backtest's saved table (work/preds.pkl).

scope = "career": a player's history carries over seasons (the backtest's way)
scope = "season": history restarts every season (what the site sees)

Every feature for a gameweek uses rows of earlier gameweeks only, plus the fixture list
(kickoff times) and the deadline's price, ownership and net transfers.
Output: feat_<scope>.pkl, one row per player-match, aligned by (season, fixture, element).
"""
import sys, os
import numpy as np, pandas as pd

BT = "/home/claude/research/backtest/work"
HERE = os.path.dirname(os.path.abspath(__file__))
HL_S, HL_L = 4, 20
ROT_DEFAULT = 3.0     # club rotation rate when the club has no earlier pair of matches (fixed in advance)

BASE13 = ["b_start_l1", "b_start_l3", "b_start_e4", "b_start_e20", "b_min_l1", "b_min_e4", "b_played_l3", "b_p60_l3",
          "b_since_start", "b_since_played", "b_own", "b_tb", "b_dvalue1"]
WIDE = ["min_l1", "min_l3", "min_l5", "min_l10", "min_e4", "min_e20", "start_l1", "start_l3", "start_l5", "start_l10",
        "start_e4", "start_e20", "played_l3", "played_l5", "played_e4", "p60_l3", "p60_l5", "p60_e4", "since_start",
        "since_played", "s_rows", "s_min", "s_starts", "s_apps", "n_prior", "pos_id", "gw", "n_fix",
        "own_pct", "tb_pct", "tb_l3", "price", "dvalue1", "dvalue3", "dvalue_season"]
GA = ["a_rest", "a_next", "a_prev14", "a_next14", "a_leg2"]
GB = ["c_started_last", "c_e4", "c_e20", "c_share", "c_rank", "c_slots", "c_ahead", "c_room", "c_missing", "c_mates_tb", "c_own_gap"]
GC = ["r_run", "r_current", "r_since_end", "r_pre", "r_pre_cur", "r_pre_ret", "r_min_l2", "r_min_l3"]
GD = ["d_rot_e4", "d_rot_e20", "d_switch10"]
GE = ["e_srows", "e_nfix", "e_leg2"]


def build(scope):
    p = pd.read_pickle(f"{BT}/preds.pkl")
    cols = ["season", "season_idx", "gw", "t", "element", "code", "name", "pos", "pos_id", "team", "fixture", "kickoff",
            "minutes", "starts", "played", "p60", "total_points", "value", "own_pct", "tb_pct", "n_fix", "price"]
    p = p[cols].copy()
    p["pkey"] = p.code.astype(str) if scope == "career" else p.code.astype(str) + "_" + p.season_idx.astype(str)
    p = p.sort_values(["pkey", "t", "kickoff", "fixture"]).reset_index(drop=True)
    g = p.groupby("pkey", sort=False)
    n = g.cumcount()
    p["n_prior"] = n
    sh = lambda c: g[c].shift(1)
    roll = lambda s, k: s.groupby(p.pkey, sort=False).rolling(k, min_periods=1).mean().reset_index(level=0, drop=True)
    ewm = lambda s, h: s.groupby(p.pkey, sort=False).ewm(halflife=h).mean().reset_index(level=0, drop=True)
    F = {}
    for c, nm in [("minutes", "min"), ("starts", "start"), ("played", "played"), ("p60", "p60")]:
        s = sh(c)
        for k in (1, 3, 5, 10):
            if nm in ("played", "p60") and k in (1, 10):
                continue
            F[f"{nm}_l{k}"] = roll(s, k)
        F[f"{nm}_e4"] = ewm(s, HL_S)
        F[f"{nm}_e20"] = ewm(s, HL_L)
    F["tb_l3"] = roll(sh("tb_pct"), 3)
    F["r_min_l2"] = g.minutes.shift(2).fillna(0) / 90.0
    F["r_min_l3"] = g.minutes.shift(3).fillna(0) / 90.0
    p = pd.concat([p, pd.DataFrame(F)], axis=1)
    g = p.groupby("pkey", sort=False)
    g2 = p.groupby(["code", "season"], sort=False)
    p["s_rows"] = g2.cumcount()
    p["s_apps"] = g2.played.cumsum() - p.played
    p["s_min"] = g2.minutes.cumsum() - p.minutes
    p["s_starts"] = g2.starts.cumsum() - p.starts
    for c in ["s_apps", "s_min", "s_starts"]:          # the unlabelled future gameweek has NaN outcomes
        p[c] = p.groupby(["code", "season"], sort=False)[c].ffill()
    p["value_start"] = g2.value.transform("first")
    p["dvalue1"] = p.value - g.value.shift(1)
    p["dvalue3"] = p.value - g.value.shift(3)
    p.loc[g.season_idx.shift(1) != p.season_idx, "dvalue1"] = 0.0
    p.loc[g.season_idx.shift(3) != p.season_idx, "dvalue3"] = np.nan
    p["dvalue_season"] = p.value - p.value_start

    def since(flag):
        pos_ = n.where(flag == 1)
        last = pos_.groupby(p.pkey, sort=False).ffill().groupby(p.pkey, sort=False).shift(1)
        return (n - last - 1).fillna(20).clip(upper=20)
    p["since_start"] = since(p.starts)
    p["since_played"] = since(p.played)

    # ---- C: return from absence, and D: the player's own switching. One pass per player.
    r_run = np.zeros(len(p)); r_cur = np.zeros(len(p)); r_since = np.zeros(len(p)); r_pre = np.zeros(len(p)); sw = np.zeros(len(p))
    played = p.played.fillna(0).values.astype(int); started = (p.starts.fillna(0).values > 0).astype(int)
    for _, idx in g.indices.items():
        pl = played[idx]; st = started[idx]; m = len(idx)
        cst = np.concatenate([[0], np.cumsum(st)])
        run_start = -1; run_len = 0            # latest absence run so far (over rows < i)
        last_run = None                        # (start, length, end) of the latest finished or current run
        for i in range(m):
            # state from rows 0..i-1
            if last_run is not None:
                s0, ln, end = last_run
                cur = end == i - 1 and pl[i - 1] == 0
                since_end = i - 1 - end        # matches played since the run ended (0 when still absent)
                if cur or since_end <= 5:
                    lo = max(0, s0 - 10)
                    r_run[idx[i]] = min(ln, 20) / 20.0
                    r_cur[idx[i]] = 1.0 if cur else 0.0
                    r_since[idx[i]] = 0.0 if cur else since_end / 5.0
                    r_pre[idx[i]] = (cst[s0] - cst[lo]) / (s0 - lo) if s0 > lo else 0.0
            lo = max(0, i - 10)
            if i - lo >= 2:
                sw[idx[i]] = np.abs(np.diff(st[lo:i])).sum() / 9.0
            # add row i
            if pl[i] == 0:
                if run_len == 0:
                    run_start = i
                run_len += 1
                last_run = (run_start, run_len, i)
            else:
                run_len = 0
    p["r_run"] = r_run; p["r_current"] = r_cur; p["r_since_end"] = r_since; p["r_pre"] = r_pre
    p["r_pre_cur"] = r_pre * r_cur; p["r_pre_ret"] = r_pre * (1 - r_cur) * (r_run > 0)
    p["d_switch10"] = sw

    # a double gameweek's second match must not see the first: copy the first match's player features
    hist = list(F) + ["n_prior", "s_rows", "s_apps", "s_min", "s_starts", "dvalue1", "dvalue3", "since_start", "since_played",
                      "r_run", "r_current", "r_since_end", "r_pre", "r_pre_cur", "r_pre_ret", "d_switch10"]
    p[hist] = p.groupby(["pkey", "t"], sort=False)[hist].transform("first")

    # ---- the 13 inputs of rules-1
    z = lambda c: p[c].fillna(0.0)
    p["b_start_l1"] = z("start_l1"); p["b_start_l3"] = z("start_l3"); p["b_start_e4"] = z("start_e4"); p["b_start_e20"] = z("start_e20")
    p["b_min_l1"] = z("min_l1") / 90.0; p["b_min_e4"] = z("min_e4") / 90.0
    p["b_played_l3"] = z("played_l3"); p["b_p60_l3"] = z("p60_l3")
    p["b_since_start"] = p.since_start / 20.0; p["b_since_played"] = p.since_played / 20.0
    p["b_own"] = np.log1p(p.own_pct.fillna(0)); p["b_tb"] = p.tb_pct.fillna(0).clip(-2, 2); p["b_dvalue1"] = p.dvalue1.fillna(0).clip(-2, 2)

    # ---- A: congestion, from the club's league kickoffs (the fixture list)
    tf = p.drop_duplicates(["season", "team", "fixture"])[["season", "season_idx", "team", "fixture", "t", "kickoff"]].sort_values(["season", "team", "kickoff"]).reset_index(drop=True)
    tg = tf.groupby(["season", "team"], sort=False)
    day = tf.kickoff.values.astype("datetime64[s]").astype("int64") / 86400.0
    tf["day"] = day
    tf["a_rest"] = (tf.day - tg.day.shift(1)).clip(upper=14).fillna(14)
    tf["a_next"] = (tg.day.shift(-1) - tf.day).clip(upper=14).fillna(14)
    prev14 = np.zeros(len(tf)); next14 = np.zeros(len(tf))
    for _, idx in tg.indices.items():
        d = day[idx]
        prev14[idx] = np.searchsorted(d, d, "left") - np.searchsorted(d, d - 14, "left")
        next14[idx] = np.searchsorted(d, d + 14, "right") - np.searchsorted(d, d, "right")
    tf["a_prev14"] = prev14; tf["a_next14"] = next14
    tf["a_leg2"] = (tf.groupby(["season", "team", "t"]).cumcount() > 0).astype(float)

    # ---- D: the club's rotation rate: starters in a match who did not start the club's previous league match
    st = p[p.starts > 0].groupby(["season", "team", "fixture"]).code.agg(frozenset).rename("xi").reset_index()
    tf = tf.merge(st, on=["season", "team", "fixture"], how="left")
    ch = np.full(len(tf), np.nan)
    tkey = "team" if scope == "career" else None
    prev = {}
    for i, r in enumerate(tf.itertuples()):
        k = (r.season, r.team)
        if isinstance(r.xi, frozenset):
            if k in prev:
                ch[i] = len(r.xi - prev[k])
            prev[k] = r.xi
    tf["changes"] = ch
    rk = ["team"] if scope == "career" else ["season", "team"]
    tf = tf.sort_values(rk + ["kickoff"]).reset_index(drop=True)
    rg = tf.groupby(rk, sort=False)
    sch = rg.changes.shift(1)
    # the second match of a double must not see the first match's line-up: use the value at the gameweek's first match
    for h, nm in [(HL_S, "d_rot_e4"), (HL_L, "d_rot_e20")]:
        tf[nm] = sch.groupby([tf[c] for c in rk], sort=False).ewm(halflife=h, ignore_na=True).mean().reset_index(level=list(range(len(rk))), drop=True)
        tf[nm] = tf.groupby(rk, sort=False)[nm].ffill().fillna(ROT_DEFAULT)
        tf[nm] = tf.groupby(["season", "team", "t"], sort=False)[nm].transform("first")
    p = p.merge(tf[["season", "team", "fixture", "a_rest", "a_next", "a_prev14", "a_next14", "a_leg2", "d_rot_e4", "d_rot_e20"]],
                on=["season", "team", "fixture"], how="left")

    # ---- B: competition, teammates listed at the same position at that gameweek
    one = p.drop_duplicates(["season", "t", "element"])[["season", "t", "team", "pos", "element", "b_start_l1", "b_start_e4", "b_start_e20", "tb_pct"]].copy()
    one["tbp"] = one.tb_pct.fillna(0).clip(0, 2)
    one["gap"] = (one.b_start_e20 - one.b_start_e4).clip(lower=0)
    k = ["season", "t", "team", "pos"]
    gg = one.groupby(k, sort=False)
    for c in ["b_start_l1", "b_start_e4", "b_start_e20", "tbp", "gap"]:
        one["sum_" + c] = gg[c].transform("sum")
    one["c_started_last"] = one.sum_b_start_l1 - one.b_start_l1
    one["c_e4"] = one.sum_b_start_e4 - one.b_start_e4
    one["c_e20"] = one.sum_b_start_e20 - one.b_start_e20
    one["c_share"] = one.b_start_e4 / (one.sum_b_start_e4 + 0.5)
    one["c_rank"] = gg.b_start_e4.rank(ascending=False, method="min").clip(upper=8)
    one["c_slots"] = one.sum_b_start_e4
    # the long-run start rates of teammates who usually start more than he does
    o2 = one.sort_values(k + ["b_start_e20"], ascending=[True, True, True, True, False])
    cs = o2.groupby(k, sort=False).b_start_e20.cumsum() - o2.b_start_e20
    one["c_ahead"] = cs.reindex(one.index)
    one["c_room"] = one.c_slots - one.c_ahead
    one["c_missing"] = one.sum_gap - one.gap
    one["c_mates_tb"] = one.sum_tbp - one.tbp
    one["c_own_gap"] = one.b_start_e20 - one.b_start_e4
    p = p.merge(one[["season", "t", "element"] + GB], on=["season", "t", "element"], how="left")

    p["e_srows"] = p.s_rows.clip(upper=38) / 38.0; p["e_nfix"] = p.n_fix - 1.0; p["e_leg2"] = p.a_leg2
    p["y_start"] = (p.starts > 0).astype(float).where(p.minutes.notna())
    p["y_play"] = p.played; p["y_p60"] = p.p60; p["y_min"] = p.minutes
    p = p.sort_values(["t", "kickoff", "fixture", "element"]).reset_index(drop=True)
    return p


if __name__ == "__main__":
    for scope in sys.argv[1:] or ["career", "season"]:
        f = build(scope)
        f.to_pickle(f"{HERE}/feat_{scope}.pkl")
        print(scope, f.shape, f[BASE13 + GA + GB + GC + GD].isna().sum().sum())
