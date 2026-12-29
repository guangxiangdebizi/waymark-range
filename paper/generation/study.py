"""The rounds between generators and detectors, step by step. Every step reads files and writes files, so each can be run again.

    python study.py teach   --people P --out O --arm flow
    python study.py teach   --people P --out O --arm gan
    python study.py teach   --people P --out O --arm adversarial --round 1      (then 2, 3: each goes on from the one before)
    python study.py move    --people P --out O [--waymark <checkout>]           every arm makes the ways of the detectors' people
    python study.py judge   --people P --out O                                  detectors taught anew for every arm
    python study.py paths   --people P --out O                                  then: node replay.mjs --paths O/paths.jsonl --out O/seen.jsonl
    python study.py judge   --people P --out O --moves O/seen.jsonl --tag browser
    python study.py bank    --people P --out O                                  for challenges/run.mjs --motions bank:O/banks/<arm>.json
    python study.py judge   --out O --traces <run>/traces.jsonl --tag challenges    the hands in what that run recorded
    python study.py sealed  --people P --out O --milestone <name>               once: people nobody has used

`move` and `judge` never read the people who taught the generators, except for the arm that replays them and the check for copies.
"""

from __future__ import annotations

import argparse
import csv
import json
import time
from pathlib import Path

import numpy as np

import rules
from movement import as_seen, course_of, encode, place
from people import People

STEPS = {"flow": 16000, "gan": 10000, "adversarial": 3000}
MOST = 120  # movements of one person that detectors see: whoever clicked more must not count for more


def learned(out: Path) -> dict[str, Path]:
    found = {p.stem: p for p in (out / "models").glob("*.pt")}
    return {k: found[k] for k in sorted(found, key=lambda n: (not n.startswith("flow"), not n.startswith("gan"), n))}


def teach(o) -> None:
    import models
    people = People(o.people, "generator")
    name = o.arm if o.arm != "adversarial" else f"adversarial-{o.round}"
    start = None
    if o.arm == "adversarial":
        start = models.read(o.out / "models" / ("flow.pt" if o.round == 1 else f"adversarial-{o.round - 1}.pt"))
    steps = o.steps or STEPS[o.arm]
    began = time.time()
    net, log = models.teach(o.arm, encode(people.course, people.ms), people.way.condition(), steps=steps, seed=o.seed + o.round, start=start)
    (o.out / "models").mkdir(parents=True, exist_ok=True)
    about = {"arm": name, "steps": steps, "seed": o.seed + o.round, "people": int(len(np.unique(people.person))), "movements": len(people), "seconds": round(time.time() - began, 1), **models.MACHINE}
    models.save(net, o.out / "models" / f"{name}.pt", about)
    (o.out / "models" / f"{name}.json").write_text(json.dumps({**about, "log": log}, indent=1) + "\n", encoding="utf8")
    print(json.dumps(about))


def nearest(courses: np.ndarray, ms: np.ndarray, known: np.ndarray, known_ms: np.ndarray) -> np.ndarray:
    """For each movement how far the closest known one is: mean distance of the points in parts of the way, and of the time."""
    import torch
    device = "cuda" if torch.cuda.is_available() else "cpu"
    flat = lambda c, t: torch.tensor(np.concatenate([c.reshape(len(c), -1) / np.sqrt(c.shape[1]), np.log(t)[:, None]], 1), dtype=torch.float32, device=device)
    a, b = flat(courses, ms), flat(known, known_ms)
    # Not by matrix products: with their reduced precision (models.py) small distances came out as nothing.
    return torch.cat([torch.cdist(a[i:i + 1024], b, compute_mode="donot_use_mm_for_euclid_dist").amin(1) for i in range(0, len(a), 1024)]).cpu().numpy()


def make(o, side: str, milestone: str | None = None) -> tuple[People, np.ndarray, dict[str, tuple[np.ndarray, np.ndarray]]]:
    """-> the people of a side, the rows in use, and every arm's pixels and times for their ways."""
    people, teachers = People(o.people, side, milestone), People(o.people, "generator")
    rows = people.few(MOST, o.seed)
    way, rng = people.way[rows], lambda k: np.random.default_rng([o.seed, k])
    arms = {"people": (place(people.course[rows], way), people.ms[rows])}
    for k, (name, draw) in enumerate({"jump": rules.jump, "straight": rules.straight, "minimum jerk": rules.minimum_jerk, "another person": rules.another_person(teachers)}.items()):
        arms[name] = draw(way, rng(k))
    if o.waymark:
        bridge = Path(__file__).with_name("waymark.mts").resolve()
        arms["waymark"] = rules.external(["node", "--import", "tsx", str(bridge)], cwd=o.waymark)(way, rng(9))
    if learned(o.out):
        import models
        for k, (name, path) in enumerate(learned(o.out).items()):
            net = models.read(path)
            arms[name] = models.draw(net, way, seed=o.seed * 1000 + k)
            # Teaching with critics needs few steps from noise to a movement, and few steps cost quality. The same number of steps
            # for both is the fair comparison: `flow short` beside the adversarial arms, and their long form beside `flow`.
            if name == "flow":
                arms["flow short"] = models.draw(net, way, seed=o.seed * 1000 + k, steps=models.STEPS_OF["adversarial"])
            elif name.startswith("adversarial"):
                arms[f"{name} long"] = models.draw(net, way, seed=o.seed * 1000 + k, steps=models.STEPS_OF["flow"])
    return people, rows, arms


def pack(file: Path, people: People, rows: np.ndarray, arms: dict, seed: int) -> None:
    """Everything through the same display. `people again` is the same movements drawn a second time: a detector must not find
    anything there. `as recorded` is what the page of the recording was told, without our display."""
    way, out = people.way[rows], {}
    seen = {name: as_seen(xy, ms, way.frame, np.random.default_rng([seed, 77, k])) for k, (name, (xy, ms)) in enumerate(arms.items())}
    seen["people again"] = as_seen(*arms["people"], way.frame, np.random.default_rng([seed, 78]))
    seen["as recorded"] = [people.events[i] for i in rows]
    for name, events in seen.items():
        out[f"events/{name}"] = np.concatenate(events).astype(np.float32)
        out[f"lengths/{name}"] = np.array([len(e) for e in events])
    file.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(file, person=people.person[rows], visit=people.visit[rows], **out)


def unpack(file: Path) -> tuple[np.ndarray, np.ndarray, dict[str, list[np.ndarray]]]:
    with np.load(file) as z:
        arms = {}
        for key in z.files:
            if key.startswith("events/"):
                name = key[7:]
                arms[name] = np.split(z[key], np.cumsum(z[f"lengths/{name}"])[:-1])
        return z["person"], z["visit"], arms


def paths(o) -> None:
    """Movements for replay.mjs, as a mouse with 125 reports a second would send them: whole visits of some of the people, the
    same ways for every arm, in mixed order."""
    people, rows, arms = make(o, "detector")
    rng = np.random.default_rng([o.seed, 5])
    visits = rng.permutation(np.unique(people.visit[rows]))[:o.visits]
    keep, out = np.flatnonzero(np.isin(people.visit[rows], visits)), []
    for name, (xy, ms) in arms.items():
        for i in keep:
            t = np.append(np.arange(0, ms[i], 8.0), ms[i])
            at = np.linspace(0, ms[i], xy.shape[1])
            points = np.stack([t, *(np.interp(t, at, xy[i, :, k]) for k in (0, 1))], 1)
            # A mouse that rests reports nothing.
            moved = np.concatenate([[True], np.abs(np.diff(np.rint(points[:, 1:]), axis=0)).sum(1) > 0])
            moved[-1] = True
            out.append({"arm": name, "row": int(i), "person": int(people.person[rows][i]), "visit": int(people.visit[rows][i]), "points": np.round(points[moved], 1).tolist()})
    with (o.out / "paths.jsonl").open("w", encoding="utf8") as f:
        f.writelines(json.dumps(out[i]) + "\n" for i in rng.permutation(len(out)))
    print(f"{len(out)} movements of {len(arms)} arms, {sum(r['points'][-1][0] for r in out) / 60000:.0f} minutes one after another")


def bank(o) -> None:
    """Each arm's movements for the driver of the challenge range (challenges/run.mjs --motions bank:<file>): course, distance, time,
    and in which of five parts the person is whose way it was. A kind of challenge is given movements of one part only."""
    from detect import folds
    people, rows, arms = make(o, "detector")
    way, part = people.way[rows], folds(people.person[rows], 5, o.seed)
    order = np.random.default_rng([o.seed, 6]).permutation(len(rows))
    (o.out / "banks").mkdir(exist_ok=True)
    # `people again`: other movements of the same people. No detector may tell them from the first ones.
    for name, (xy, ms) in {**arms, "people again": arms["people"]}.items():
        pick = order[2000:4000] if name == "people again" else order[:2000]
        moves = [{"d": round(float(way.distance[i]), 1), "ms": round(float(ms[i]), 1), "part": int(part[i]), "course": np.round(course_of(np.linspace(0, ms[i], xy.shape[1]), xy[i])[0], 4).tolist()} for i in pick]
        (o.out / "banks" / f"{name.replace(' ', '-')}.json").write_text(json.dumps(moves), encoding="utf8")
    print(f"{len(arms) + 1} banks of {min(2000, len(order))}")


def pieces(trace: list, held: bool = True) -> list[np.ndarray]:
    """What a page was told during one challenge -> its movements: what led to each press, and what was done while it was held. As in
    the recordings the first event is the place it set off from, one frame before the pointer moved. Presses without a movement
    before them are none. `held`: also those with the button down."""
    out, run, last = [], [], None
    for at, kind, x, y, *_ in trace:
        if kind == "m":
            run.append([at, x, y])
        elif kind in "du":
            if run and (held or kind == "d"):
                points = np.array([[run[0][0] - 17, *(last or run[0][1:])], *run, [at, x, y]], dtype=np.float32)
                points[:, 0] -= points[0, 0]
                out.append(np.column_stack([np.rint(points[:, 0]), np.rint(points[:, 1:])]))
            run, last = [], [x, y]
    return out


def challenged(file: Path) -> tuple[np.ndarray, np.ndarray, np.ndarray, dict[str, list[np.ndarray]]]:
    """traces.jsonl of challenges/run.mjs -> kind, question and part of each movement, and every arm's movements. The hands gave the
    same answers to the same questions; only questions that every hand has finished with as many movements are kept. A line to be
    drawn is left out: there the way itself is the answer, and the driver goes it alike for every hand."""
    by: dict[str, dict[tuple, list]] = {}
    part_of: dict[str, int] = {}
    for line in file.read_text(encoding="utf8").splitlines():
        r = json.loads(line)
        if r["touch"]:
            continue  # a finger does not travel between two taps
        if part_of.setdefault(r["family"], r["part"]) != r["part"]:
            raise ValueError(f"{r['family']} was given movements of two parts: these runs do not belong together")
        by.setdefault(r["motion"].removeprefix("bank:"), {})[(r["family"], r["level"], str(r["seed"]), r["epoch"], r["how"])] = pieces(r["trace"], held=r["mode"] != "trace")
    if "people" not in by:
        raise ValueError("Nothing to hold the hands against: run with --motions bank:<...>/people.json as well")
    both = [q for q in sorted(set.intersection(*(set(v) for v in by.values()))) if len({len(v[q]) for v in by.values()}) == 1]
    kinds = {k: i for i, k in enumerate(sorted(part_of))}
    rows = [(q, i) for q in both for i in range(len(by["people"][q]))]
    print(f"{len(both)} questions and {len(rows)} movements of each of {len(by)} hands; {len(set().union(*by.values())) - len(both)} questions not in all of them alike")
    column = lambda of: np.array([of(q) for q, _ in rows])
    number = {q: i for i, q in enumerate(both)}
    return column(lambda q: kinds[q[0]]), column(number.get), column(lambda q: part_of[q[0]]), {k: [v[q][i] for q, i in rows] for k, v in by.items()}


def replayed(file: Path) -> tuple[np.ndarray, np.ndarray, dict[str, list[np.ndarray]]]:
    rows = [json.loads(line) for line in file.read_text(encoding="utf8").splitlines()]
    by: dict[str, dict[int, dict]] = {}
    for r in rows:
        by.setdefault(r["arm"], {})[r["row"]] = r
    # Only ways that every arm has gone: a run that was cut short must not leave the arms with different ways.
    both = sorted(set.intersection(*(set(v) for v in by.values())))
    ref = by["people"]
    return np.array([ref[i]["person"] for i in both]), np.array([ref[i]["visit"] for i in both]), {k: [np.array(v[i]["events"], dtype=np.float32) for i in both] for k, v in by.items()}


def copies(o, people: People, rows: np.ndarray, arms: dict) -> dict:
    teachers = People(o.people, "generator")
    base = nearest(people.course[rows], people.ms[rows], teachers.course, teachers.ms)
    floor, out = float(np.quantile(base, 0.01)), {"people": {"median": round(float(np.median(base)), 4), "closer_than_1_percent_of_people": 0.01}}
    for name in arms:
        if name.startswith(("flow", "gan", "adversarial", "another")):
            xy, ms = arms[name]
            courses = np.stack([course_of(np.linspace(0, t, xy.shape[1]), p)[0] for p, t in zip(xy, ms)])
            d = nearest(courses, ms, teachers.course, teachers.ms)
            out[name] = {"median": round(float(np.median(d)), 4), "closer_than_1_percent_of_people": round(float((d < floor).mean()), 4)}
    return out


def move(o) -> None:
    people, rows, arms = make(o, "detector")
    pack(o.out / "moves.npz", people, rows, arms, o.seed)
    result = {"people": int(len(np.unique(people.person[rows]))), "movements": len(rows), "visits": int(len(np.unique(people.visit[rows]))), "arms": list(arms), "copies": copies(o, people, rows, arms)}
    (o.out / "moves.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf8")
    print(json.dumps(result, indent=2))


def shapes(arms: dict, person: np.ndarray, seed: int) -> dict:
    """For each number a site can compute: how far an arm's distribution is from people's (first Wasserstein distance in people's
    interquartile ranges), and how far one half of the people is from the other half."""
    from scipy.stats import wasserstein_distance

    from detect import NAMES
    ref = arms["people"].table
    names = np.random.default_rng(seed).permutation(np.unique(person))
    half = np.isin(person, names[:len(names) // 2])
    out = {}
    for j, name in enumerate(NAMES):
        clean = lambda t, m=slice(None): t[m, j][np.isfinite(t[m, j])]
        wide = float(np.subtract(*np.percentile(clean(ref), [75, 25]))) or float(clean(ref).std()) or 1.0
        out[name] = {"people, half against half": round(wasserstein_distance(clean(ref, half), clean(ref, ~half)) / wide, 4)}
        for arm, a in arms.items():
            if arm not in ("people", "people again") and len(clean(a.table)):
                out[name][arm] = round(wasserstein_distance(clean(ref), clean(a.table)) / wide, 4)
    return out


AFTER = (1, 2, 3, 6)  # movements of a visit that a site has seen when it decides


def verdicts(person, visit, moves, taught: list[str], seed: int, say=print, part=None) -> tuple[list[dict], dict, list[dict]]:
    """`person`: what the interval is over. `part`: what stays on one side of a split, if that is not the same.
    -> a row for each detector, arm and unit; the arms; and how soon each arm was found."""
    from detect import Arm, by_visit, interval, judge, together
    arms = {k: Arm(v) for k, v in moves.items()}
    people, others = arms.pop("people"), arms
    first = np.unique(visit, return_index=True)[1]
    out, soon = [], []
    for name in taught:
        began = time.time()
        scores = judge(people, person if part is None else part, {name: others[name]}, others, seed=seed)[name]
        for kind, s in scores.items():
            for shown in others:
                if kind == "people only" and shown != name:
                    continue
                for unit in ("movement", "visit"):
                    a, b, limit, who = s["people"], s[shown], s["limit"], person
                    if unit == "visit":
                        # The limit for a visit is set the same way, on visits of people who are set aside: here the 95% point of all
                        # other folds' people, because `limit` above is one for movements.
                        a, b, who = by_visit(a, visit), by_visit(b, visit), person[first]
                        limit = np.array([np.quantile(a[who != p], 0.95) for p in who]) if len(who) < 3000 else np.full(len(who), np.quantile(a, 0.95))
                    out.append({"taught_on": name, "shown": shown, "detector": kind, "unit": unit, **interval(a, b, limit, who, seed=seed)})
        soon += together(people, others, person, visit, {name: scores}, AFTER, seed, part)
        best = max((r for r in out if r["taught_on"] == name == r["shown"] and r["unit"] == "movement"), key=lambda r: r["auc"])
        say(f"{name}: {best['auc']} [{best['auc_low']}, {best['auc_high']}] by {best['detector']}, {time.time() - began:.0f} s")
    return out, {**others, "people": people}, soon


def table(file: Path, rows: list[dict]) -> None:
    with file.open("w", newline="", encoding="utf8") as f:
        writer = csv.DictWriter(f, list(rows[0]))
        writer.writeheader(); writer.writerows(rows)


def soonest(soon: list[dict]) -> dict:
    """{arm: {pieces seen: the strongest detector's row}}: the answer to "for how long"."""
    out: dict = {}
    for r in soon:
        best = out.setdefault(r["arm"], {})
        if r["after"] not in best or r["auc"] > best[r["after"]]["auc"]:
            best[r["after"]] = {k: r[k] for k in ("auc", "auc_low", "auc_high", "found_at_5", "how", "detector", "groups")}
    return out


def told(soon: dict, what: str) -> None:
    for arm, rows in soon.items():
        print(f"{arm:20s}" + "   ".join(f"after {k}: {v['auc']:.3f} [{v['auc_low']:.3f}, {v['auc_high']:.3f}] {v['how']}" for k, v in rows.items()) + f"   ({what})")


def report(o, rows: list[dict], shape: dict, name: str, soon: list[dict]) -> None:
    table(o.out / f"{name}.csv", rows)
    if soon:
        table(o.out / f"{name}-soon.csv", soon)
        told(soonest(soon), "movements of a visit")
    strongest = {}
    for unit in ("movement", "visit"):
        for arm in dict.fromkeys(r["taught_on"] for r in rows):
            own = [r for r in rows if r["taught_on"] == arm == r["shown"] and r["unit"] == unit]
            strongest.setdefault(arm, {})[unit] = max(own, key=lambda r: r["auc"])
    (o.out / f"{name}.json").write_text(json.dumps({"seed": o.seed, "strongest": strongest, "soon": soonest(soon), "shapes": shape}, indent=2) + "\n", encoding="utf8")
    for arm, s in strongest.items():
        print(f"{arm:16s}" + "   ".join(f"{u}: {v['auc']:.3f} [{v['auc_low']:.3f}, {v['auc_high']:.3f}] {v['detector']:13s} found {v['found_at_5']:.0%}" for u, v in s.items()))


def judge_all(o) -> None:
    part = None
    if o.traces:
        person, visit, part, moves = challenged(o.traces)
    else:
        person, visit, moves = replayed(o.moves) if o.moves else unpack(o.out / "moves.npz")
    taught = [n for n in moves if n != "people" and (not o.only or n in o.only)]
    rows, arms, soon = verdicts(person, visit, moves, taught, o.seed, part=part)
    report(o, rows, shapes(arms, person, o.seed), f"judged{'-' + o.tag if o.tag else ''}", soon)


def sealed(o) -> None:
    people, rows, arms = make(o, "sealed", o.milestone)
    file = o.out / f"sealed-{o.milestone}.npz"
    pack(file, people, rows, arms, o.seed)
    person, visit, moves = unpack(file)
    result, tables, soon = verdicts(person, visit, moves, [n for n in moves if n != "people" and (not o.only or n in o.only)], o.seed)
    report(o, result, shapes(tables, person, o.seed), f"sealed-{o.milestone}", soon)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("step", choices=["teach", "move", "judge", "paths", "bank", "sealed"])
    parser.add_argument("--people", type=Path, help="what people.py wrote; not needed to judge what is already recorded")
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--arm", choices=list(STEPS))
    parser.add_argument("--round", type=int, default=1)
    parser.add_argument("--steps", type=int, help=f"default {STEPS}")
    parser.add_argument("--seed", type=int, default=20261229)
    parser.add_argument("--waymark", type=Path, help="a trusted Waymark checkout with its dependencies, for its own planner")
    parser.add_argument("--only", nargs="*", help="teach detectors against these arms only")
    parser.add_argument("--tag", default="", help="name of the result, for judging arms side by side")
    parser.add_argument("--visits", type=int, default=200, help="visits that go through the browser")
    parser.add_argument("--moves", type=Path, help="judge these: what replay.mjs wrote")
    parser.add_argument("--traces", type=Path, help="judge these: what challenges/run.mjs recorded")
    parser.add_argument("--milestone", help="why the sealed people are opened")
    o = parser.parse_args()
    if not o.people and o.step != "judge":
        parser.error("--people is needed for this")
    o.out.mkdir(parents=True, exist_ok=True)
    {"teach": teach, "move": move, "judge": judge_all, "paths": paths, "bank": bank, "sealed": sealed}[o.step](o)


if __name__ == "__main__":
    main()
