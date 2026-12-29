"""The detector that the challenge range carries itself: taught here, read by challenges/src/learned.mjs.

    python gate.py teach --people P [--waymark <checkout>] --out ../../challenges/src/learned.json
    python gate.py weigh --traces <run>/traces.jsonl                what it says to every hand of a run

A site knows how people move and knows the scripts that everybody uses. So it is taught on the people who also taught the
generators, against movements that nobody learned: a jump, straight lines, the textbook curve, the built-in hands of the range,
and Waymark's planner. It has never seen a generator, nor the people of the detectors, nor the sealed ones: what it says about
those can be measured. The limits let one in a hundred visits of people through as a script, on people it was not taught on.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier

import rules
from detect import NAMES, folds, table
from movement import as_seen, place
from people import People
from study import MOST, challenged

HERE = Path(__file__).resolve().parent
AFTER = (1, 2, 3, 6)  # movements of a visit; a limit for each, as one movement says less than six
WRONG = 0.01


def scripts(way, seed: int, waymark: Path | None) -> dict[str, tuple[np.ndarray, np.ndarray]]:
    rng = lambda k: np.random.default_rng([seed, 40 + k])
    arms = {"jump": rules.jump(way, rng(0)), "straight": rules.straight(way, rng(1)), "minimum jerk": rules.minimum_jerk(way, rng(2))}
    for k, name in enumerate(("straight", "curve")):
        arms[f"the range's {name}"] = rules.external(["node", str(HERE / "range.mjs"), name])(way, rng(3 + k))
    if waymark:
        arms["waymark"] = rules.external(["node", "--import", "tsx", str(HERE / "waymark.mts")], cwd=waymark)(way, rng(9))
    return arms


def model(seed: int) -> HistGradientBoostingClassifier:
    return HistGradientBoostingClassifier(max_iter=120, max_leaf_nodes=8, learning_rate=0.1, min_samples_leaf=40, l2_regularization=1.0, early_stopping=False, random_state=seed)


def fit(people: np.ndarray, others: np.ndarray, seed: int) -> HistGradientBoostingClassifier:
    x, y = np.concatenate([people, others]), np.r_[np.zeros(len(people)), np.ones(len(others))]
    return model(seed).fit(x, y, sample_weight=np.where(y == 1, len(people) / len(others), 1.0))


def written(net: HistGradientBoostingClassifier) -> dict:
    """The trees as lists: [feature, limit, 1 if what is missing goes left, left, right] or [value]. A limit is often a value that
    movements have, so it is kept to the last digit."""
    trees = []
    for (tree,) in net._predictors:
        trees.append([[float(f"{n['value']:.7g}")] if n["is_leaf"] else [int(n["feature_idx"]), float(n['num_threshold']), int(n["missing_go_to_left"]), int(n["left"]), int(n["right"])] for n in tree.nodes])
    return {"base": float(np.ravel(net._baseline_prediction)[0]), "trees": trees}


def of_visits(scores: np.ndarray, visit: np.ndarray, most: int) -> np.ndarray:
    """Mean of the first `most` movements of every visit that has as many."""
    return np.array([scores[v][:most].mean() for v in (np.flatnonzero(visit == i) for i in np.unique(visit)) if len(v) >= most])


def teach(o) -> None:
    people = People(o.people, "generator")
    rows = people.few(MOST, o.seed)
    way, person, visit = people.way[rows], people.person[rows], people.visit[rows]
    arms = {"people": (place(people.course[rows], way), people.ms[rows]), **scripts(way, o.seed, o.waymark)}
    seen = {name: table(as_seen(xy, ms, way.frame, np.random.default_rng([o.seed, 78, k]))) for k, (name, (xy, ms)) in enumerate(arms.items())}
    human, names = seen.pop("people"), list(seen)
    # On people it does not know: this is what the limits are taken from.
    scores, found, part = np.empty(len(rows)), {n: np.empty(len(rows)) for n in names}, folds(person, 5, o.seed)
    for k in range(5):
        known, new = part != k, part == k
        net = fit(human[known], np.concatenate([seen[n][known] for n in names]), o.seed)
        scores[new] = net.decision_function(human[new])
        for n in names:
            found[n][new] = net.decision_function(seen[n][new])
    limits = {str(k): float(f"{np.quantile(of_visits(scores, visit, k), 1 - WRONG):.5g}") for k in AFTER}
    held = {n: {str(k): round(float((of_visits(found[n], visit, k) > limits[str(k)]).mean()), 4) for k in AFTER} for n in names}
    net = fit(human, np.concatenate([seen[n] for n in names]), o.seed)
    about = {"taught by": "paper/generation/gate.py", "people": int(len(np.unique(person))), "movements": len(rows), "against": names, "people found wrongly": WRONG, "found in cross-validation": held,
             "data": "Movements before a click, Zenodo 6559329, CC BY 4.0; only these trees are kept of them", "seed": o.seed}
    o.out.write_text(json.dumps({"about": about, "features": NAMES, "limits": limits, **written(net)}, separators=(",", ":")) + "\n", encoding="utf8", newline="\n")
    print(json.dumps(about, indent=1))
    if o.examples:
        # For the test that the page's side computes the same: scripts only, no recorded person.
        rng, some = np.random.default_rng(o.seed), []
        for k, (name, (xy, ms)) in enumerate(list(arms.items())[1:]):
            for i in rng.choice(len(rows), 4, replace=False):
                events = as_seen(xy[i:i + 1], ms[i:i + 1], way.frame[i:i + 1], np.random.default_rng([o.seed, 80, k, int(i)]))
                x = table(events)
                some.append({"arm": name, "events": events[0].astype(int).tolist(), "numbers": [None if np.isnan(v) else float(v) for v in x[0]], "score": float(net.decision_function(x)[0])})
        o.examples.write_text(json.dumps(some, separators=(",", ":")) + "\n", encoding="utf8", newline="\n")


def read(file: Path) -> dict:
    return json.loads(file.read_text(encoding="utf8"))


def score(kept: dict, x: np.ndarray) -> np.ndarray:
    """What the page's side does, in Python."""
    out = np.full(len(x), kept["base"])
    for tree in kept["trees"]:
        for i, row in enumerate(x):
            at = tree[0]
            while len(at) > 1:
                value = row[at[0]]
                at = tree[at[3] if (at[2] if np.isnan(value) else value <= at[1]) else at[4]]
            out[i] += at[0]
    return out


def weigh(o) -> None:
    kept = read(o.out)
    _, question, _, hands = challenged(o.traces)
    print(f"{'hand':22s} {'visits':>6s}  found")
    for name, moves in hands.items():
        scores = score(kept, table(moves))
        verdict = []
        for q in np.unique(question):
            mine = scores[question == q]
            limit = kept["limits"][str(max(k for k in AFTER if k <= len(mine)))]
            verdict.append(mine.mean() > limit)
        print(f"{name:22s} {len(verdict):6d}  {np.mean(verdict):.1%}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("step", choices=["teach", "weigh"])
    parser.add_argument("--people", type=Path)
    parser.add_argument("--waymark", type=Path)
    parser.add_argument("--traces", type=Path)
    parser.add_argument("--examples", type=Path, help="also write movements of scripts with what they come to, for the test of the other side")
    parser.add_argument("--out", type=Path, default=HERE.parents[1] / "challenges/src/learned.json")
    parser.add_argument("--seed", type=int, default=20261229)
    o = parser.parse_args()
    {"teach": teach, "weigh": weigh}[o.step](o)


if __name__ == "__main__":
    main()
