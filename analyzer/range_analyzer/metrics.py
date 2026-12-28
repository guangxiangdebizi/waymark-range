"""Metrics whose uncertainty is computed over independent groups."""

from __future__ import annotations

import numpy as np
from scipy.stats import mannwhitneyu, rankdata


def auc(y: np.ndarray, score: np.ndarray) -> float | None:
    """Rank formula with ties counted as one half."""
    positive = int((y == 1).sum())
    negative = len(y) - positive
    if positive == 0 or negative == 0:
        return None
    ranks = rankdata(score)
    return float((ranks[y == 1].sum() - positive * (positive + 1) / 2)
                 / (positive * negative))


def tpr_at_fpr(y: np.ndarray, score: np.ndarray, fpr: float) -> float:
    """Detection rate at the lowest threshold whose human FPR is at most `fpr`.

    Ties with a human count as false positives, so a detector that gives
    everyone the same score gets 0 instead of a lucky 1.
    """
    human = np.sort(score[y == 0])[::-1]
    allowed = int(np.floor(fpr * len(human) + 1e-9))
    if allowed >= len(human):
        return 1.0
    return float(np.mean(score[y == 1] > human[allowed]))


def estimable(n_human: int, fpr: float) -> bool:
    """At least one false positive must be expected at this rate."""
    return n_human * fpr >= 1 - 1e-9


def bootstrap(y: np.ndarray, groups: np.ndarray, statistic, n: int = 500,
              seed: int = 0) -> list[float] | None:
    """95% interval, resampling whole groups within each class."""
    rng = np.random.default_rng(seed)
    pools = []
    for label in (0, 1):
        members = [np.flatnonzero((groups == g) & (y == label))
                   for g in sorted(set(groups[y == label]))]
        if not members:
            return None
        pools.append(members)
    values = []
    for _ in range(n):
        index = np.concatenate([
            pool[i] for pool in pools for i in rng.integers(0, len(pool), len(pool))])
        value = statistic(index)
        if value is not None and np.isfinite(value):
            values.append(value)
    if len(values) < n / 2:
        return None
    return [float(v) for v in np.percentile(values, [2.5, 97.5])]


def zero_events_upper(n_groups: int) -> float:
    """95% upper bound of a rate when no independent group showed an event.

    The bootstrap returns [0, 0] in that case, which would look like certainty.
    """
    return 1 - 0.05 ** (1 / n_groups)


def group_medians(values: np.ndarray, groups: np.ndarray) -> np.ndarray:
    keep = np.isfinite(values)
    return np.array([np.median(values[keep & (groups == g)])
                     for g in sorted(set(groups[keep]))])


def group_level_p(a: np.ndarray, groups_a: np.ndarray, b: np.ndarray,
                  groups_b: np.ndarray) -> float | None:
    """Mann-Whitney on one median per group, so repeats do not inflate n."""
    left, right = group_medians(a, groups_a), group_medians(b, groups_b)
    if len(left) < 3 or len(right) < 3:
        return None
    if len(set(left) | set(right)) == 1:
        return 1.0
    return float(mannwhitneyu(left, right).pvalue)


def benjamini_hochberg(p_values: list[float | None]) -> list[float | None]:
    known = [(p, i) for i, p in enumerate(p_values) if p is not None]
    result: list[float | None] = [None] * len(p_values)
    smallest = 1.0
    for rank, (p, i) in reversed(list(enumerate(sorted(known), 1))):
        smallest = min(smallest, p * len(known) / rank)
        result[i] = smallest
    return result


def nogueira_stability(selected: np.ndarray) -> float | None:
    """Chance-corrected stability of feature selection (Nogueira et al., 2018).

    `selected` is a runs x features 0/1 matrix. 1 means the same features every
    time, about 0 means no better than picking at random.
    """
    runs, features = selected.shape
    size = selected.sum(axis=1).mean()
    if runs < 2 or size in (0, features):
        return None
    freq = selected.mean(axis=0)
    variance = runs / (runs - 1) * freq * (1 - freq)
    return float(1 - variance.mean() / (size / features * (1 - size / features)))
