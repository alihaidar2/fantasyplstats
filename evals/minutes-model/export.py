"""Turns fitted LightGBM models into a compact table, and evaluates the table without LightGBM.

The table is the shipped model: thresholds are replaced by the shortest decimal that splits the training
rows exactly as LightGBM's threshold does, and leaf values are rounded, so the TypeScript and this file's
`predict` compute the same sums on the same numbers.

A tree is two lists in depth-first order (a node, then its left subtree, then its right subtree):
  s: the input's index for a split, -1 for a leaf
  v: the threshold for a split (go left when input <= threshold), the leaf's value x SCALE for a leaf
"""
import json
import numpy as np


def parse(booster):
    trees = []
    cur = None
    for line in booster.model_to_string().split("\n"):
        if line.startswith("Tree="):
            cur = {}; trees.append(cur)
        elif cur is not None and "=" in line:
            k, v = line.split("=", 1)
            if k in ("split_feature", "left_child", "right_child", "decision_type"):
                cur[k] = [int(x) for x in v.split()]
            elif k in ("threshold", "leaf_value"):
                cur[k] = [float(x) for x in v.split()]
            elif k == "num_leaves":
                cur[k] = int(v)
        elif line.startswith("end of trees"):
            break
    return trees


def short_threshold(t, values):
    """the shortest decimal d with (x <= d) == (x <= t) for every training value x, kept clear of both neighbours"""
    i = np.searchsorted(values, t, side="right")
    lo = values[i - 1] if i > 0 else None
    hi = values[i] if i < len(values) else None
    if lo is None and hi is None: return float(t)
    if lo is None: lo = hi - 2 * max(abs(hi), 1.0)
    if hi is None: hi = lo + 2 * max(abs(lo), 1.0)
    mid = (lo + hi) / 2.0; gap = hi - lo
    for digits in range(0, 16):
        d = round(mid, digits)
        if lo + 0.05 * gap < d < hi - 0.05 * gap:
            return int(d) if digits == 0 else d
    return float(t)


def table(booster, X, scale):
    """X: the training inputs (for the thresholds); scale: leaf values are stored as round(value * scale)"""
    distinct = [np.unique(X[:, j]) for j in range(X.shape[1])]
    out = []
    for tr in parse(booster):
        s, v = [], []
        if tr["num_leaves"] == 1:
            out.append([[-1], [int(round(tr["leaf_value"][0] * scale))]]); continue
        assert all(d in (2, 0) for d in tr["decision_type"]), tr["decision_type"]   # numerical "<=", no missing values
        def walk(node):
            if node < 0:
                s.append(-1); v.append(int(round(tr["leaf_value"][~node] * scale)))
            else:
                f = tr["split_feature"][node]
                s.append(f); v.append(short_threshold(tr["threshold"][node], distinct[f]))
                walk(tr["left_child"][node]); walk(tr["right_child"][node])
        walk(0)
        out.append([s, v])
    return out


def predict(trees, X, scale):
    """the raw sum of the trees for every row of X"""
    total = np.zeros(len(X))
    for s, v in trees:
        # subtree sizes, to jump over a left subtree
        size = [0] * len(s)
        def sz(i):
            if s[i] < 0: size[i] = 1
            else:
                l = sz(i + 1); r = sz(i + 1 + l); size[i] = 1 + l + r
            return size[i]
        sz(0)
        def go(i, rows):
            if len(rows) == 0: return
            if s[i] < 0:
                total[rows] += v[i]; return
            left = X[rows, s[i]] <= v[i]
            go(i + 1, rows[left]); go(i + 1 + size[i + 1], rows[~left])
        go(0, np.arange(len(X)))
    return total / scale


def dumps(obj):
    return json.dumps(obj, separators=(",", ":"))
