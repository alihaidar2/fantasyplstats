"""Do low-owned players with high expected points score as well as popular players at the same price?

Reads the expected-points backtest's walk-forward projections (one row per
player and gameweek, each projected from earlier gameweeks only) and its match
rows, and writes results.json beside this file. No network. The question, the
definitions and the comparisons were fixed before the first run; docs/differentials.md
has them and the results.

    python3 evals/differentials/backtest.py <folder with gw_panel.pkl and panel.pkl>

The pickles are the backtest's own output (docs/projections.md): read only ones you made.
"""

import json
import os
import sys

import numpy as np
import pandas as pd

MODEL = "c_rules_logitmin_crowd"  # the site's model as the backtest named it
FORM = "b_ewm"  # weighted form
LIMITS = (5, 10, 15)
PICKS = 10  # differentials a gameweek
POPULAR = 15  # owned by more than this: above every limit the page offers
PRICE_GAP = 0.5  # a similar price, in £m
RESAMPLES = 5000


def load(folder):
    g = pd.read_pickle(os.path.join(folder, "gw_panel.pkl"))
    m = pd.read_pickle(os.path.join(folder, "panel.pkl"))
    m = m[m.minutes.notna()].copy()
    # A return: a goal, an assist, or a clean sheet for a goalkeeper or defender (FPL gives it from 60 minutes).
    m["ret"] = (m.goals > 0) | (m.assists > 0) | ((m.cs > 0) & (m.minutes >= 60) & m.pos.isin(["GK", "DEF"]))
    r = m.groupby(["t", "element"], as_index=False).ret.max()
    g = g.merge(r, on=["t", "element"], how="left")
    g["ret"] = g.ret.fillna(False).astype(float)
    g["haul"] = (g.points >= 10).astype(float)
    g["blank"] = (g.points <= 2).astype(float)
    g["zero_minutes"] = (g.minutes == 0).astype(float)
    return g[g.points.notna()]


FIGURES = ("points", "expected", "ret", "haul", "blank", "zero_minutes", "square")


def top(week, by, n=PICKS):
    return week.sort_values([by, "element"], ascending=[False, True]).head(n)


def compare(g, limit, by=MODEL, popular_filter=None, played_only=False, best=False):
    """A row per pick: his figures, and the average of the popular players he is matched with."""
    detail = []
    for t, week in g.groupby("t"):
        week = week.assign(expected=week[MODEL], square=week.points**2)
        picks = top(week[week.own <= limit], by)
        popular = week[week.own > POPULAR]
        if popular_filter is not None:
            popular = popular[popular_filter(popular)]
        if played_only:
            popular = popular[popular.minutes > 0]
        for p in picks.itertuples():
            if played_only and p.minutes == 0:
                continue
            near = popular[(popular.pos == p.pos) & ((popular.price - p.price).abs() <= PRICE_GAP + 1e-9)]
            if best:
                near = top(near, MODEL, 1)
            row = {"t": t, "season": p.season, "matched": len(near) > 0, "n_popular": len(near)}
            for f in FIGURES:
                row[f"pick_{f}"] = getattr(p, f)
                row[f"pop_{f}"] = near[f].mean() if len(near) else np.nan
            detail.append(row)
    return pd.DataFrame(detail)


def interval(d, stat, rng):
    """A statistic of the rows with a 95% interval from resampling whole gameweeks."""
    weeks = [x for _, x in d.groupby("t")]
    # Every statistic here is a function of column means, so sums per gameweek are enough.
    sums = np.array([x.sum(numeric_only=True).values for x in weeks], float)
    names = list(weeks[0].sum(numeric_only=True).index)
    counts = np.array([len(x) for x in weeks], float)

    def value(index):
        n = counts[index].sum()
        return stat(dict(zip(names, sums[index].sum(0) / n)))

    everything = np.arange(len(weeks))
    draws = [value(rng.integers(0, len(weeks), len(weeks))) for _ in range(RESAMPLES)]
    return [round(float(x), 4) for x in (value(everything), *np.percentile(draws, [2.5, 97.5]))]


def sd(m, side):
    return np.sqrt(max(0.0, m[f"{side}_square"] - m[f"{side}_points"] ** 2))


def summary(d, rng):
    out = {"gameweeks": int(d.t.nunique()), "picks": int(len(d)), "matched": int(d.matched.sum()), "all_picks_points": interval(d, lambda m: m["pick_points"], rng)}
    d = d[d.matched]
    for f in FIGURES[:-1]:
        out[f] = {
            "picks": interval(d, lambda m: m[f"pick_{f}"], rng),
            "popular": interval(d, lambda m: m[f"pop_{f}"], rng),
            "difference": interval(d, lambda m: m[f"pick_{f}"] - m[f"pop_{f}"], rng),
        }
    # The spread of one player's score in one gameweek. The popular side averages each match's mean square, so it is one player's spread, not an average's.
    out["sd"] = {
        "picks": interval(d, lambda m: sd(m, "pick"), rng),
        "popular": interval(d, lambda m: sd(m, "pop"), rng),
        "difference": interval(d, lambda m: sd(m, "pick") - sd(m, "pop"), rng),
        "ratio": interval(d, lambda m: sd(m, "pick") / sd(m, "pop"), rng),
    }
    return out


def main(folder):
    g = load(folder)
    rng = np.random.default_rng(20261224)
    out = {"model": MODEL, "picks_a_gameweek": PICKS, "popular_over_percent": POPULAR, "price_gap": PRICE_GAP, "gameweeks": int(g.t.nunique())}
    # The main comparison at each limit.
    out["limits"] = {str(limit): summary(compare(g, limit), rng) for limit in LIMITS}
    # The same at 10%, asked in other ways.
    out["checks_at_10"] = {
        "popular_who_started_all_of_last_3": summary(compare(g, 10, popular_filter=lambda p: p.start_l3 >= 0.999), rng),
        "both_played": summary(compare(g, 10, played_only=True), rng),
        "the_models_first_choice_among_the_popular": summary(compare(g, 10, best=True), rng),
        "from_gameweek_5": summary(compare(g[g.gw >= 5], 10), rng),
    }
    out["by_season_at_10"] = {s: summary(compare(x, 10), rng) for s, x in g.groupby("season")}
    # Is expected points the right way to choose among them? The ten highest by expected points against the ten highest by weighted form.
    out["model_against_form"] = {}
    for limit in LIMITS:
        a, b = compare(g, limit), compare(g, limit, by=FORM)
        both = pd.DataFrame({"t": sorted(g.t.unique())})
        both["model"] = a.groupby("t").pick_points.mean().reindex(both.t).values
        both["form"] = b.groupby("t").pick_points.mean().reindex(both.t).values
        out["model_against_form"][str(limit)] = {k: interval(both, f, rng) for k, f in (("model", lambda m: m["model"]), ("form", lambda m: m["form"]), ("difference", lambda m: m["model"] - m["form"]))}
    # Added after seeing the first results: how far each side fell short of what the model expected of it.
    rng = np.random.default_rng(20261225)
    out["added_later_at_10"] = {}
    d = compare(g, 10)
    out["added_later_at_10"]["all_picks_expected"] = interval(d, lambda m: m["pick_expected"], rng)
    d = d[d.matched]
    out["added_later_at_10"]["points_minus_expected"] = {
        "picks": interval(d, lambda m: m["pick_points"] - m["pick_expected"], rng),
        "popular": interval(d, lambda m: m["pop_points"] - m["pop_expected"], rng),
        "difference": interval(d, lambda m: m["pick_points"] - m["pick_expected"] - m["pop_points"] + m["pop_expected"], rng),
    }
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "results.json")
    with open(path, "w") as file:
        json.dump(out, file, indent=1)
        file.write("\n")
    return out


if __name__ == "__main__":
    print(json.dumps(main(sys.argv[1]), indent=1))
