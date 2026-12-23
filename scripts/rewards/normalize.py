"""Normalization primitives for the scoring engine.

Every metric is mapped onto [0, 1] before weighting. Methods:
  minmax     - linear (x - min) / (max - min); sensitive to outliers
  percentile - rank / N; outlier-robust, the default for a participation reward
  log1p      - log1p then minmax; tames heavy-tailed counts so whales don't run away
  boolean    - 1.0 if truthy else 0.0

A per-metric `cap_pctile` clips raw values at that percentile BEFORE normalizing,
collapsing the top tail to a ceiling (the core whale-dampening lever).
"""

import math


def _percentile_value(sorted_vals, pct):
    """Linear-interpolated percentile of an already-sorted list."""
    if not sorted_vals:
        return 0.0
    if pct <= 0:
        return sorted_vals[0]
    if pct >= 100:
        return sorted_vals[-1]
    rank = (pct / 100.0) * (len(sorted_vals) - 1)
    lo = int(math.floor(rank))
    hi = int(math.ceil(rank))
    if lo == hi:
        return sorted_vals[lo]
    frac = rank - lo
    return sorted_vals[lo] * (1 - frac) + sorted_vals[hi] * frac


def _apply_cap(values, cap_pctile):
    if cap_pctile is None:
        return list(values)
    ceiling = _percentile_value(sorted(values), cap_pctile)
    return [min(v, ceiling) for v in values]


def minmax(values):
    lo, hi = min(values), max(values)
    if hi == lo:
        return [0.0 for _ in values]
    return [(v - lo) / (hi - lo) for v in values]


def percentile(values):
    """Average-rank percentile in [0, 1] (ties share the mean rank)."""
    n = len(values)
    if n == 1:
        return [1.0]
    order = sorted(range(n), key=lambda i: values[i])
    ranks = [0.0] * n
    i = 0
    while i < n:
        j = i
        while j + 1 < n and values[order[j + 1]] == values[order[i]]:
            j += 1
        avg_rank = (i + j) / 2.0
        for k in range(i, j + 1):
            ranks[order[k]] = avg_rank / (n - 1)
        i = j + 1
    return ranks


def log1p_norm(values):
    logged = [math.log1p(max(0.0, v)) for v in values]
    return minmax(logged)


def boolean(values):
    return [1.0 if v else 0.0 for v in values]


def normalize(values, method, cap_pctile=None):
    capped = _apply_cap(values, cap_pctile) if method != "boolean" else values
    if method == "minmax":
        return minmax(capped)
    if method == "percentile":
        return percentile(capped)
    if method == "log1p":
        return log1p_norm(capped)
    if method == "boolean":
        return boolean(capped)
    raise ValueError(f"unknown normalization method: {method}")
