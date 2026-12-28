"""Which features separate agents from humans, and is that answer stable?"""

from __future__ import annotations

import numpy as np
from scipy.stats import spearmanr

from . import metrics
from .detectors import DETECTORS, MAIN_DETECTOR, SUPERVISED, out_of_fold
from .splits import folds

TOP_K = 10


def family(name: str) -> str:
    return name.split("_", 1)[0]


def univariate(X, y, groups, names: list[str], n_boot: int) -> list[dict]:
    rows = []
    for j, name in enumerate(names):
        values = X[:, j]
        seen = np.isfinite(values)
        human, agent = seen & (y == 0), seen & (y == 1)
        row = {
            "feature": name,
            "coverage_human": float(seen[y == 0].mean()),
            "coverage_agent": float(seen[y == 1].mean()),
            "human_median": float(np.median(values[human])) if human.any() else None,
            "agent_median": float(np.median(values[agent])) if agent.any() else None,
            "auc": None, "auc_ci": None, "separation": None, "p": None,
        }
        if human.sum() >= 3 and agent.sum() >= 3:
            yy, vv, gg = y[seen], values[seen], groups[seen]
            row["auc"] = metrics.auc(yy, vv)
            row["auc_ci"] = metrics.bootstrap(yy, gg, lambda i: metrics.auc(yy[i], vv[i]), n_boot)
            # 0 = no separation, 1 = perfect, in whichever direction.
            row["separation"] = abs(row["auc"] - 0.5) * 2
            row["p"] = metrics.group_level_p(values[human], groups[human],
                                             values[agent], groups[agent])
        rows.append(row)
    for row, q in zip(rows, metrics.benjamini_hochberg([r["p"] for r in rows])):
        row["q"] = q
    return rows


def _gap(y, score) -> float:
    return float(score[y == 1].mean() - score[y == 0].mean())


def permutation(X, y, groups, names: list[str], n_splits: int, seeds: list[int],
                repeats: int = 5) -> dict:
    """Loss of the agent-human score gap when one feature is shuffled.

    The gap (mean agent score minus mean human score) is used instead of AUC:
    once AUC reaches 1, redundant features all show a drop of exactly 0. The
    result is averaged over the three supervised detectors so that it does not
    describe the taste of a single model.
    """
    drops = []
    for seed in seeds:
        rng = np.random.default_rng(seed)
        for train, test in folds(y, groups, n_splits, seed):
            orders = [rng.permutation(len(test)) for _ in range(repeats)]
            # Score all shuffled copies in one batch: far fewer predict calls.
            copies = np.tile(X[test], (len(names) * repeats, 1, 1))
            for j in range(len(names)):
                for r, order in enumerate(orders):
                    copies[j * repeats + r, :, j] = X[test][order, j]
            flat = copies.reshape(-1, X.shape[1])
            run = np.zeros(len(names))
            for detector in SUPERVISED:
                model = DETECTORS[detector](seed).fit(X[train], y[train])
                base = _gap(y[test], model.score(X[test]))
                scores = model.score(flat).reshape(len(names), repeats, len(test))
                run += [base - np.mean([_gap(y[test], s) for s in block]) for block in scores]
            drops.append(run / len(SUPERVISED))
    matrix = np.array(drops)

    k = min(TOP_K, max(1, len(names) // 3))
    selected = np.zeros_like(matrix)
    for run, row in enumerate(matrix):
        # A feature whose shuffling costs nothing was not "selected".
        top = [j for j in np.argsort(-row, kind="stable")[:k] if row[j] > 0]
        selected[run, top] = 1
    correlations = [spearmanr(matrix[a], matrix[b]).statistic
                    for a in range(len(matrix)) for b in range(a + 1, len(matrix))
                    if np.std(matrix[a]) > 0 and np.std(matrix[b]) > 0]
    return {
        "runs": len(matrix), "top_k": k,
        "features": {n: {"mean_drop": float(matrix[:, j].mean()),
                         "sd": float(matrix[:, j].std()),
                         "selected": float(selected[:, j].mean())}
                     for j, n in enumerate(names)},
        "nogueira_stability": metrics.nogueira_stability(selected),
        "mean_rank_correlation": float(np.mean(correlations)) if correlations else None,
    }


def family_ablation(X, y, groups, names: list[str], n_splits: int, seed: int) -> dict:
    """AUC with one family alone, and with everything except that family.

    "Alone" shows whether a family is enough to give an agent away. "Without"
    shows whether fixing it would help, or other families still give it away.
    """
    result = {}
    tags = np.array([family(n) for n in names])
    for name in sorted(set(tags)):
        entry = {}
        for label, columns in (("alone", tags == name), ("without", tags != name)):
            if not columns.any():
                entry[label] = None
                continue
            score = out_of_fold(X[:, columns], y, groups, MAIN_DETECTOR, n_splits, seed)
            keep = np.isfinite(score)
            entry[label] = metrics.auc(y[keep], score[keep])
        result[name] = entry
    return result
