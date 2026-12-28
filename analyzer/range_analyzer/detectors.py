"""Learned detectors and their grouped evaluation."""

from __future__ import annotations

import warnings
from typing import Callable

import numpy as np
from sklearn.ensemble import (ExtraTreesClassifier, HistGradientBoostingClassifier,
                              IsolationForest)
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from . import metrics
from .splits import folds

warnings.filterwarnings("ignore", message="Skipping features without any observed values")


def _imputer() -> SimpleImputer:
    # Missingness is informative (an agent that never moves a mouse), so keep it.
    return SimpleImputer(strategy="median", add_indicator=True, keep_empty_features=True)


class HumanOnly:
    """Novelty detector fitted on humans only; never sees any agent."""

    def __init__(self, seed: int):
        self.model = make_pipeline(_imputer(), StandardScaler(), IsolationForest(
            n_estimators=200, random_state=seed))

    def fit(self, X, y):
        self.model.fit(X[y == 0])
        return self

    def score(self, X):
        return -self.model.score_samples(X)


class Classifier:
    def __init__(self, estimator):
        self.model = estimator

    def fit(self, X, y):
        self.model.fit(X, y)
        return self

    def score(self, X):
        return self.model.predict_proba(X)[:, 1]


class NativeMissingClassifier(Classifier):
    """For estimators that take NaN as it is, without the imputer in front.

    A feature with no value at all in a training fold (touch features when the fold holds only desktops) carries
    nothing to learn from, and scikit-learn's histogram binning raises on it. Such a column is made constant.
    """

    def fit(self, X, y):
        self.empty = np.isnan(X).all(axis=0)
        return super().fit(self._filled(X), y)

    def score(self, X):
        return super().score(self._filled(X))

    def _filled(self, X):
        return np.where(self.empty, 0.0, X)


DETECTORS: dict[str, Callable[[int], object]] = {
    "logistic": lambda seed: Classifier(make_pipeline(
        _imputer(), StandardScaler(),
        LogisticRegression(max_iter=5000, class_weight="balanced"))),
    "hist_gbdt": lambda seed: NativeMissingClassifier(HistGradientBoostingClassifier(
        max_iter=120, max_depth=3, learning_rate=0.08, min_samples_leaf=5,
        # Without this one perfect feature hides every other one, and the model
        # fails as soon as an unseen agent does not have that feature.
        max_features=0.3,
        l2_regularization=1.0, class_weight="balanced", random_state=seed)),
    "extra_trees": lambda seed: Classifier(make_pipeline(
        _imputer(), ExtraTreesClassifier(
            n_estimators=200, min_samples_leaf=2, class_weight="balanced",
            random_state=seed))),
    "human_only": HumanOnly,
}
MAIN_DETECTOR = "hist_gbdt"
SUPERVISED = ("logistic", "hist_gbdt", "extra_trees")


def out_of_fold(X, y, groups, detector: str, n_splits: int, seed: int) -> np.ndarray:
    """Score every session with a model that never saw its group."""
    scores = np.full(len(y), np.nan)
    for train, test in folds(y, groups, n_splits, seed):
        scores[test] = DETECTORS[detector](seed).fit(X[train], y[train]).score(X[test])
    return scores


def operating_points(X, y, groups, detector: str, n_splits: int, seed: int,
                     fprs: tuple[float, ...]) -> dict[float, np.ndarray]:
    """Flag sessions using a threshold chosen without the test fold.

    The threshold comes from inner out-of-fold scores of training humans, which
    is what a deployed detector could really do. Reading the threshold off the
    test ROC curve instead would be optimistic.
    """
    flagged = {fpr: np.full(len(y), np.nan) for fpr in fprs}
    for train, test in folds(y, groups, n_splits, seed):
        inner_splits = min(n_splits, *(len(set(groups[train][y[train] == c])) for c in (0, 1)))
        if inner_splits < 2:
            continue
        inner = out_of_fold(X[train], y[train], groups[train], detector, inner_splits, seed)
        human = inner[(y[train] == 0) & np.isfinite(inner)]
        usable = [fpr for fpr in fprs if metrics.estimable(len(human), fpr)]
        if not usable:
            continue
        scores = DETECTORS[detector](seed).fit(X[train], y[train]).score(X[test])
        for fpr in usable:
            flagged[fpr][test] = scores > np.quantile(human, 1 - fpr, method="higher")
    return flagged


def evaluate(X, y, groups, detector: str, n_splits: int, seeds: list[int],
             fprs: tuple[float, ...], n_boot: int, deploy: bool = True) -> dict:
    runs = [out_of_fold(X, y, groups, detector, n_splits, s) for s in seeds]
    scores = np.nanmean(runs, axis=0)
    keep = np.isfinite(scores)
    ys, gs, ss = y[keep], groups[keep], scores[keep]
    result = {
        "auc": metrics.auc(ys, ss),
        "auc_ci": metrics.bootstrap(ys, gs, lambda i: metrics.auc(ys[i], ss[i]), n_boot),
        "auc_by_seed": [metrics.auc(y[np.isfinite(r)], r[np.isfinite(r)]) for r in runs],
        "scores": scores,
        "tpr_at_fpr": {},
    }
    n_human = int((ys == 0).sum())
    deployed = operating_points(X, y, groups, detector, n_splits, seeds[0],
                                fprs) if deploy else {}
    for fpr in fprs:
        if not metrics.estimable(n_human, fpr):
            result["tpr_at_fpr"][str(fpr)] = {
                "status": "not_estimable", "human_sessions": n_human,
                "needed": int(np.ceil(1 / fpr))}
            continue
        entry = {
            "status": "ok",
            "tpr": metrics.tpr_at_fpr(ys, ss, fpr),
            "tpr_ci": metrics.bootstrap(
                ys, gs, lambda i: metrics.tpr_at_fpr(ys[i], ss[i], fpr), n_boot),
        }
        flagged = deployed.get(fpr, np.full(len(y), np.nan))
        known = np.isfinite(flagged)
        if known.any() and len(set(y[known])) == 2:
            fy, fg, ff = y[known], groups[known], flagged[known]
            entry["deployed_tpr"] = float(ff[fy == 1].mean())
            entry["deployed_fpr"] = float(ff[fy == 0].mean())
            entry["deployed_fpr_ci"] = metrics.bootstrap(
                fy, fg, lambda i: float(ff[i][fy[i] == 0].mean()), n_boot)
            if entry["deployed_fpr"] == 0:
                entry["deployed_fpr_ci"] = [
                    0.0, metrics.zero_events_upper(len(set(fg[fy == 0])))]
            entry["flagged"] = flagged
        result["tpr_at_fpr"][str(fpr)] = entry
    return result


def score_outside(X, y, groups, X_extra, groups_extra, detector: str, n_splits: int,
                  seed: int) -> np.ndarray:
    """Score sessions that are not part of training or evaluation.

    A person may appear in both sets, so only fold models that never saw that
    person's group are used.
    """
    total, used = np.zeros(len(X_extra)), np.zeros(len(X_extra))
    for train, _ in folds(y, groups, n_splits, seed):
        unseen = ~np.isin(groups_extra, groups[train])
        if unseen.any():
            model = DETECTORS[detector](seed).fit(X[train], y[train])
            total[unseen] += model.score(X_extra[unseen])
            used[unseen] += 1
    return np.divide(total, used, out=np.full(len(total), np.nan), where=used > 0)


def leave_one_out(X, y, groups, labels: np.ndarray, n_splits: int,
                  seed: int) -> dict[str, dict]:
    """Detect a tool or arm that was entirely absent from training.

    Every supervised detector is tried, because an arm that escapes one of them
    has not escaped the others.
    """
    names = sorted(set(labels[y == 1]))
    if len(names) < 2:
        return {}
    result = {}
    for name in names:
        held = (y == 1) & (labels == name)
        related = np.isin(groups, list(set(groups[held]))) & (y == 1)
        target = np.flatnonzero(held)
        aucs: dict[str, list[float]] = {d: [] for d in SUPERVISED}
        for train, test in folds(y, groups, n_splits, seed):
            # Also drop training groups that share a machine or run with it.
            train = train[~related[train]]
            if len(train) == 0 or len(set(y[train])) < 2:
                continue
            humans = test[y[test] == 0]
            index = np.concatenate([humans, target])
            for detector in SUPERVISED:
                model = DETECTORS[detector](seed).fit(X[train], y[train])
                aucs[detector].append(metrics.auc(y[index], model.score(X[index])))
        if aucs[MAIN_DETECTOR]:
            result[str(name)] = {"auc": {d: float(np.mean(v)) for d, v in aucs.items()},
                                 "sessions": int(held.sum())}
    return result
