"""Detectors that are taught from nothing for every arm, and what they say about it.

Five kinds, so that a generator cannot be fitted to one of them: a straight line through the numbers, boosted trees, random trees,
a network on the raw events, and one that has only ever seen people and says what is unlike them. People are never on both sides
of a split: a detector is judged on persons it does not know, and the movements made for their ways stay with them.
"""

from __future__ import annotations

import os
import warnings

# More threads than free cores wait for one another: a fit of a second took minutes beside a training run.
os.environ.setdefault("OMP_NUM_THREADS", "4")


import numpy as np
import torch
import torch.nn.functional as F
from sklearn.ensemble import ExtraTreesClassifier, HistGradientBoostingClassifier, IsolationForest
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import RobustScaler
from torch import nn

warnings.filterwarnings("ignore", category=FutureWarning, module="sklearn")
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
NAMES = ["lasts", "events", "path_over_distance", "bow", "bow_side", "backwards", "peak_speed", "mean_speed", "peak_at", "half_way_at", "speed_cv", "speed_peaks",
         "stops", "last_rest", "first_step", "last_step", "largest_step", "median_step", "small_steps", "turn_mean", "turn_std", "sharp_turns", "jerk", "after_peak_share",
         "overshoot", "gap_median", "gap_cv", "gap_max", "axis_steps", "same_steps"]


def numbers(events: np.ndarray, distance: float) -> list[float]:
    """What a site can compute from one movement. Lengths are in parts of the distance, times in ms."""
    t, xy = events[:, 0].astype(float), events[:, 1:3].astype(float)
    nan = float("nan")
    delta, gap = np.diff(xy, axis=0), np.diff(t)
    step = np.hypot(delta[:, 0], delta[:, 1])
    lasts, path = float(t[-1] - t[0]), float(step.sum())
    way = xy[-1] - xy[0]
    chord = float(np.hypot(*way)) or 1.0
    off = xy - xy[0]
    along, across = off @ way / chord**2, (off[:, 1] * way[0] - off[:, 0] * way[1]) / chord**2
    speed = step / np.maximum(gap, 1.0) / distance * 1000
    top = int(np.argmax(speed)) if len(speed) else 0
    moving = delta[step > 0]
    if len(moving) > 2:
        angle = np.arctan2(moving[:, 1], moving[:, 0])
        turn = np.abs((np.diff(angle) + np.pi) % (2 * np.pi) - np.pi)
    else:
        turn = np.array([])
    inner = (speed[1:-1] > speed[:-2]) & (speed[1:-1] >= speed[2:]) if len(speed) > 2 else np.array([])
    accel = np.diff(speed)
    half = np.argmax(along >= 0.5)
    nonzero = step[step > 0]
    return [np.log(max(lasts, 1)), np.log(len(t)), path / chord, float(np.abs(across).max()), float(across[np.argmax(np.abs(across))]), float(np.clip(-np.diff(along), 0, None).sum()),
            float(speed.max(initial=0)), float(speed.mean()) if len(speed) else nan, (t[top + 1] - t[0]) / max(lasts, 1) if len(speed) else nan, (t[half] - t[0]) / max(lasts, 1),
            float(speed.std() / (speed.mean() + 1e-9)) if len(speed) > 2 else nan, float(inner.sum()), float((gap > 60).sum()), float(gap[-1]) if len(gap) else nan,
            float(step[0]) if len(step) else nan, float(step[-1]) if len(step) else nan, float(step.max(initial=0) / chord), float(np.median(nonzero)) if len(nonzero) else nan,
            float((step <= 2).mean()) if len(step) else nan, float(turn.mean()) if len(turn) else nan, float(turn.std()) if len(turn) else nan, float((turn > 0.8).mean()) if len(turn) else nan,
            float(np.abs(np.diff(accel)).mean()) if len(accel) > 1 else nan, float(step[top:].sum() / (path or 1)), float(max(0.0, along.max() - 1)),
            float(np.median(gap)) if len(gap) else nan, float(gap.std() / (gap.mean() + 1e-9)) if len(gap) > 2 else nan, float(gap.max(initial=0)),
            float(((delta == 0).any(1) & (step > 0)).mean()) if len(step) else nan, float((np.diff(nonzero) == 0).mean()) if len(nonzero) > 1 else nan]


def table(arm: list[np.ndarray]) -> np.ndarray:
    return np.array([numbers(e, max(1.0, float(np.hypot(*(e[-1, 1:3] - e[0, 1:3]))))) for e in arm], dtype=np.float64)


def raw(arm: list[np.ndarray], length: int = 96) -> np.ndarray:
    """[N, 6, length]: steps in px and in parts of the distance, time between events, and where there is an event. The last events
    are kept when there are more: how a hand arrives says most."""
    out = np.zeros((len(arm), 6, length), np.float32)
    for i, e in enumerate(arm):
        way = e[-1, 1:3] - e[0, 1:3]
        d = max(1.0, float(np.hypot(*way)))
        step = np.diff(e[:, 1:3], axis=0)[-length:]
        gap = np.diff(e[:, 0])[-length:]
        n = len(step)
        out[i, 0, :n], out[i, 1, :n] = np.arcsinh(step[:, 0]), np.arcsinh(step[:, 1])
        out[i, 2, :n], out[i, 3, :n] = step @ way / d**2 * 10, (step[:, 1] * way[0] - step[:, 0] * way[1]) / d**2 * 10
        out[i, 4, :n], out[i, 5, :n] = np.log1p(gap) / 3, 1
    return out


class Sequence:
    """A small convolutional network on the raw events."""

    def __init__(self, seed: int, epochs: int = 14):
        self.seed, self.epochs = seed, epochs

    def fit(self, x: np.ndarray, y: np.ndarray) -> "Sequence":
        torch.manual_seed(self.seed)
        layers, width = [], x.shape[1]
        for out, stride in ((96, 1), (128, 2), (160, 2), (192, 2)):
            layers += [nn.Conv1d(width, out, 5, stride=stride, padding=2), nn.BatchNorm1d(out), nn.GELU(), nn.Dropout(0.1)]
            width = out
        self.body, self.head = nn.Sequential(*layers).to(DEVICE), nn.Linear(2 * width, 1).to(DEVICE)
        a, b = torch.tensor(x, device=DEVICE), torch.tensor(y, dtype=torch.float32, device=DEVICE)
        params = [*self.body.parameters(), *self.head.parameters()]
        opt = torch.optim.AdamW(params, 2e-3, weight_decay=1e-2)
        batches = max(1, len(a) // 256)
        plan = torch.optim.lr_scheduler.OneCycleLR(opt, 3e-3, total_steps=self.epochs * batches)
        for _ in range(self.epochs):
            order = torch.randperm(len(a), device=DEVICE)
            for i in range(batches):
                j = order[i * 256:(i + 1) * 256]
                loss = F.binary_cross_entropy_with_logits(self._logit(a[j]), b[j])
                opt.zero_grad(set_to_none=True); loss.backward(); opt.step(); plan.step()
        self.body.eval()
        return self

    def _logit(self, x: torch.Tensor) -> torch.Tensor:
        h = self.body(x)
        return self.head(torch.cat([h.mean(-1), h.amax(-1)], 1)).squeeze(-1)

    @torch.no_grad()
    def score(self, x: np.ndarray) -> np.ndarray:
        return np.concatenate([self._logit(torch.tensor(x[i:i + 4096], device=DEVICE)).cpu().numpy() for i in range(0, len(x), 4096)])


def _line(seed):
    return make_pipeline(SimpleImputer(strategy="median"), RobustScaler(quantile_range=(5, 95)), LogisticRegression(C=0.3, max_iter=2000))


KINDS = {
    "line": ("table", _line),
    "boosted trees": ("table", lambda seed: HistGradientBoostingClassifier(max_iter=250, learning_rate=0.06, l2_regularization=1.0, random_state=seed)),
    "random trees": ("table", lambda seed: make_pipeline(SimpleImputer(strategy="median"), ExtraTreesClassifier(300, min_samples_leaf=3, n_jobs=6, random_state=seed))),
    "raw events": ("raw", lambda seed: Sequence(seed)),
    "people only": ("table", lambda seed: make_pipeline(SimpleImputer(strategy="median"), RobustScaler(quantile_range=(5, 95)), IsolationForest(n_estimators=300, random_state=seed, n_jobs=6))),
}


def _score(kind: str, model, x: np.ndarray) -> np.ndarray:
    if kind == "raw events":
        return model.score(x)
    if kind == "people only":
        return -model.score_samples(x)
    return model.predict_proba(x)[:, 1]


class Arm:
    """Pieces of one origin, with both forms of input. Typing brings its own two (keys.py)."""

    def __init__(self, events, numbers_of=table, raw_of=raw):
        self.events, self.table, self.raw = events, numbers_of(events), raw_of(events)

    def of(self, form: str) -> np.ndarray:
        return self.table if form == "table" else self.raw


class Hands:
    """Several pieces taken as one: the mean of every number, and how much it varies from piece to piece. Pieces of one person are
    alike in ways that pieces made one by one are not, however good each of them is. Rows are the groups, in the order of their names."""

    def __init__(self, arm: Arm, group: np.ndarray):
        names, index = np.unique(group, return_inverse=True)
        order = np.argsort(index, kind="stable")
        parts = np.split(arm.table[order], np.cumsum(np.bincount(index))[:-1])
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)  # a number that no piece of a group has
            self.table = np.array([np.concatenate([np.nanmean(p, 0), np.nanstd(p, 0)]) for p in parts])

    def of(self, form: str) -> np.ndarray:
        return self.table


TOGETHER = ("line", "boosted trees", "random trees")  # kinds that are asked about several pieces at once


def folds(person: np.ndarray, count: int, seed: int) -> np.ndarray:
    names = np.random.default_rng(seed).permutation(np.unique(person))
    place = {p: i % count for i, p in enumerate(names)}
    return np.array([place[p] for p in person])


def judge(people: Arm, person: np.ndarray, taught: dict[str, Arm], shown: dict[str, Arm] | None = None, *, count: int = 5, seed: int = 0, kinds=tuple(KINDS)) -> dict:
    """Teach every kind of detector people against each arm of `taught`; let it score unknown people and the same ways in every arm
    of `shown`. Row i of each arm was made for the way of row i of `people`.

    -> {arm taught: {kind: {"people": [N], arm shown: [N], "limit": [N]}}}. `limit` is the score that 5% of people pass, from
    people the detector neither learned from nor is judged on: a site has to choose it beforehand as well."""
    shown = shown or taught
    fold, out = folds(person, count, seed), {}
    for name, arm in taught.items():
        out[name] = {}
        for kind in kinds:
            form, make = KINDS[kind]
            if kind == "people only" and name != next(iter(taught)):
                out[name][kind] = {**first_people_only}
                continue
            result = {k: np.full(len(person), np.nan) for k in ("people", "limit", *shown)}
            for k in range(count):
                test, aside = fold == k, fold == (k + 1) % count
                learn = ~test & ~aside
                model = make(seed * 100 + k)
                if kind == "people only":
                    model.fit(people.of(form)[learn])
                else:
                    model.fit(np.concatenate([people.of(form)[learn], arm.of(form)[learn]]), np.repeat([0, 1], learn.sum()))
                result["people"][test] = _score(kind, model, people.of(form)[test])
                result["limit"][test] = np.quantile(_score(kind, model, people.of(form)[aside]), 0.95)
                for other, a in shown.items():
                    result[other][test] = _score(kind, model, a.of(form)[test])
            if kind == "people only":
                first_people_only = result
            out[name][kind] = result
    return out


def soon(group: np.ndarray, most: int) -> np.ndarray:
    """The first `most` rows of each group, as a mask: what somebody knows who decides that early. Rows are in the order of time."""
    seen: dict = {}
    out = np.zeros(len(group), bool)
    for i, g in enumerate(group.tolist()):
        seen[g] = seen.get(g, 0) + 1
        out[i] = seen[g] <= most
    return out


def by_visit(scores: np.ndarray, visit: np.ndarray) -> np.ndarray:
    """One number for a visit: a site need not decide on one movement. The mean of what the detector said of each."""
    names, index = np.unique(visit, return_inverse=True)
    return np.bincount(index, scores) / np.bincount(index)


def area(people: np.ndarray, others: np.ndarray, times: np.ndarray | None = None) -> np.ndarray:
    """Area under the curve; with `times` [draws, rows] once for each draw, rows counted that often. Ties count half."""
    values, place = np.unique(np.concatenate([people, others]), return_inverse=True)
    a, b, n = place[:len(people)], place[len(people):], len(values)
    out = []
    for w in np.ones((1, len(people))) if times is None else times:
        low, high = np.bincount(a, w, n), np.bincount(b, w, n)
        out.append(float((high * (np.cumsum(low) - low / 2)).sum() / (low.sum() * high.sum())))
    return np.array(out)


def together(people: Arm, others: dict, person: np.ndarray, group: np.ndarray, scores: dict, after: tuple[int, ...], seed: int, part: np.ndarray | None = None) -> list[dict]:
    """How soon an arm is found: after so many pieces of each group, by the mean of what a detector said of each ("mean"), and by
    detectors taught on groups as a whole ("hand"). `scores`: what `judge` gave for the single pieces, {arm: {kind: ...}}.
    Groups that have fewer pieces are left out of that row. `part` keeps rows on one side of a split where persons do not."""
    out, size = [], dict(zip(*np.unique(group, return_counts=True)))
    for most in after:
        use = soon(group, most) & np.array([size[g] >= most for g in group.tolist()])
        if len(np.unique(group[use])) < 50:
            continue
        g, first = group[use], np.unique(group[use], return_index=True)[1]
        who, side = person[use][first], (person if part is None else part)[use][first]
        some = lambda a: Hands(_Rows(a.table[use]), g)
        mine = some(people) if most > 1 else None
        for name in scores:
            found = {("mean", kind): (by_visit(s["people"][use], g), by_visit(s[name][use], g)) for kind, s in scores[name].items()}
            if most > 1:
                for kind, s in judge(mine, side, {name: some(others[name])}, seed=seed, kinds=TOGETHER)[name].items():
                    found["hand", kind] = s["people"], s[name]
            for (how, kind), (a, b) in found.items():
                # The limit is the 95% point of the people in all other folds: they are not the ones it is used on.
                fold = folds(side, 5, seed)
                limit = np.array([np.quantile(a[fold != k], 0.95) for k in range(5)])[fold]
                out.append({"arm": name, "after": most, "how": how, "detector": kind, "groups": len(a), **interval(a, b, limit, who, seed=seed)})
    return out


class _Rows:
    def __init__(self, table: np.ndarray):
        self.table = table


def interval(people: np.ndarray, others: np.ndarray, limit: np.ndarray, person: np.ndarray, draws: int = 1000, seed: int = 0) -> dict:
    """Area under the curve and the share found at the limit, with 95% intervals over persons, not over movements: a hundred
    movements of one hand are one hand."""
    names, index = np.unique(person, return_inverse=True)
    drawn = np.random.default_rng(seed).multinomial(len(names), np.full(len(names), 1 / len(names)), size=draws)
    times, found, wrong = drawn[:, index].astype(float), others > limit, people > limit
    share = times @ found / times.sum(1)
    low, high = np.percentile(area(people, others, times), [2.5, 97.5])
    return {"auc": round(float(area(people, others)[0]), 4), "auc_low": round(float(low), 4), "auc_high": round(float(high), 4),
            "found_at_5": round(float(found.mean()), 4), "found_low": round(float(np.percentile(share, 2.5)), 4), "found_high": round(float(np.percentile(share, 97.5)), 4),
            "people_wrongly_found": round(float(wrong.mean()), 4)}
