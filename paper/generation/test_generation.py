"""On made-up movements. They show that the parts do what they say, and nothing about people."""
import gzip
import json

import numpy as np
import pytest

import models
import rules
from detect import Arm, area, folds, interval, judge
from movement import LENGTH, Way, as_seen, course_of, decode, encode, place
from people import People, cut, mousetask, side_of, write
from collections import Counter


def ways(n: int, seed: int = 0) -> Way:
    r = np.random.default_rng(seed)
    start = r.uniform(50, 700, (n, 2))
    turn, d = r.uniform(0, 6.28, n), r.uniform(60, 500, n)
    return Way(start, start + np.stack([np.cos(turn), np.sin(turn)], 1) * d[:, None], np.full(n, 16.7))


def bodies(n: int, seed: int = 0):
    way = ways(n, seed)
    xy, ms = rules.minimum_jerk(way, np.random.default_rng(seed))
    return way, xy, ms, as_seen(xy, ms, way.frame, np.random.default_rng(seed + 1))


def test_a_course_goes_there_and_back():
    way, xy, ms, _ = bodies(50)
    courses = np.stack([course_of(np.linspace(0, t, LENGTH), p)[0] for p, t in zip(xy, ms)])
    assert np.abs(place(courses, way) - xy).max() < 1e-2
    course, lasts = decode(encode(courses, ms))
    assert np.abs(course - courses).max() < 1e-4 and np.abs(lasts / ms - 1).max() < 1e-5


def test_events_of_one_millisecond_keep_their_order_and_the_start():
    course, _ = course_of(np.array([0.0, 0.0, 10.0, 10.0]), np.array([[0, 0], [5, 0], [50, 3], [100, 0]], float))
    assert np.allclose(course[0], 0) and np.allclose(course[-1], [1, 0], atol=1e-6)


def test_whatever_a_model_writes_arrives():
    x = np.random.default_rng(0).normal(size=(40, LENGTH - 1, 3)) * 0.5
    course, ms = decode(x)
    assert np.allclose(course[:, 0], 0) and np.allclose(course[:, -1], [1, 0], atol=1e-4) and np.all((ms >= 60) & (ms <= 10_000))


def test_a_page_is_told_whole_pixels_once_a_frame_and_nothing_while_the_hand_rests():
    way, _, ms, seen = bodies(60)
    for e, a, b, t in zip(seen, way.start, way.end, ms):
        assert np.all(e[:, 1:] == np.rint(e[:, 1:])) and np.all(np.diff(e[:, 0]) >= 0)
        assert np.allclose(e[0, 1:], np.rint(a)) and np.allclose(e[-1, 1:], np.rint(b)) and abs(e[-1, 0] - t) < 1
        assert np.all(np.any(np.diff(e[:-1, 1:], axis=0) != 0, axis=1)) and np.median(np.diff(e[1:-1, 0])) > 12


def test_movements_are_cut_between_clicks_and_what_is_left_out_is_counted():
    move = lambda t, x: (t, x, 100.0, False)
    events = [(0, 100.0, 100.0, True), move(300, 101.0), *[move(500 + i * 17, 110.0 + i * 20) for i in range(8)], (700, 250.0, 100.0, True), move(720, 251.0), (760, 252.0, 100.0, True)]
    why = Counter()
    found = cut(events, why)
    assert len(found) == 1 and why == {"movements": 2, "used": 1, "nearer than 40 px": 1}
    assert found[0][0, 0] == 0 and 200 < found[0][-1, 0] < 260, "the rest before it set off is not part of the movement"


def test_the_public_file_is_read_by_its_numbers_and_nothing_else_of_a_person_is_kept(tmp_path):
    rows = [{"e": "Cl", "cN": 1, "t": 0, "x": 100, "y": 100}] + [{"e": "Mo", "cN": 1, "t": 20 * i, "x": 100 + 15 * i, "y": 100} for i in range(1, 14)] + [{"e": "Cl", "cN": 2, "t": 280, "x": 295, "y": 100}]
    visit = {"mTaskData": dict(sorted((str(i), r) for i, r in enumerate(rows))), "noMouseCon": False, "selfReportData": {"mood": 3}}
    file = tmp_path / "d.json.gz"
    with gzip.open(file, "wt") as f:
        json.dump({"p1": {"TaskData": {"v": visit}, "Sociodem": {"age": 41}}}, f)
    why = Counter()
    summary = write(mousetask(file, why), tmp_path / "out", "salt", {}, why)
    assert why["used"] == 1 and "the clock went back" not in why
    kept = np.load(tmp_path / "out" / "movements.npz")
    assert set(kept.files) == {"person", "visit", "course", "ms", "way", "side", "events", "lengths"} and "p1" not in json.dumps(summary)


def test_persons_keep_their_side_and_the_sealed_ones_open_once_for_a_milestone(tmp_path):
    way, xy, ms, seen = bodies(400)
    persons = [f"p{i % 40}" for i in range(400)]
    write(((p, f"v{i // 5}", e.astype(float)) for i, (p, e) in enumerate(zip(persons, seen))), tmp_path, "s", {}, Counter())
    sides = {side: set(People(tmp_path, side).person) for side in ("generator", "detector")}
    sides["sealed"] = set(People(tmp_path, "sealed", "one").person)
    assert sum(map(len, sides.values())) == 40 and not (sides["generator"] & sides["detector"] or sides["generator"] & sides["sealed"] or sides["detector"] & sides["sealed"])
    assert side_of("p1", "s") == side_of("p1", "s")
    for milestone in (None, "one"):
        with pytest.raises(PermissionError):
            People(tmp_path, "sealed", milestone)


def test_the_area_counts_ties_half_and_the_interval_is_over_persons():
    assert area(np.array([0, 1, 2.0]), np.array([1, 2, 3.0]))[0] == pytest.approx(7 / 9)
    r = np.random.default_rng(0)
    person = np.repeat(np.arange(20), 100)
    own = r.normal(size=20)[person]  # every person has a level of their own: a hundred rows of one are not a hundred persons
    a, b = own + r.normal(size=2000) * .1, own + .5 + r.normal(size=2000) * .1
    got = interval(a, b, np.full(2000, 1.6), person)
    assert got["auc_low"] < got["auc"] < got["auc_high"] and got["auc_high"] - got["auc_low"] > .02


def test_detectors_find_a_jump_and_nothing_between_two_drawings_of_the_same():
    way, xy, ms, seen = bodies(600)
    again = as_seen(xy, ms, way.frame, np.random.default_rng(99))
    jump = as_seen(*rules.jump(way, None), way.frame, np.random.default_rng(5))
    person = np.repeat(np.arange(30), 20)
    scores = judge(Arm(seen), person, {"again": Arm(again), "jump": Arm(jump)}, kinds=("line", "boosted trees"))
    for kind in ("line", "boosted trees"):
        assert abs(area(scores["again"][kind]["people"], scores["again"][kind]["again"])[0] - .5) < .08
        assert area(scores["jump"][kind]["people"], scores["jump"][kind]["jump"])[0] > .99
    fold = folds(person, 5, 0)
    assert all(len(set(fold[person == p])) == 1 for p in range(30))


def test_a_challenge_is_cut_into_movements_and_judged_by_kinds_it_was_not_taught_on(tmp_path):
    import json

    import study
    trace = [[100, "m", 10, 10, True], [116, "m", 20.4, 10, True], [130, "d", 21, 10, True], [180, "u", 21, 10, True], [400, "d", 21, 10, True], [420, "m", 60, 12, True], [440, "u", 80, 12, True], [500, "k", 0, 0, True]]
    first, held = study.pieces(trace)
    assert first.tolist() == [[0, 10, 10], [17, 10, 10], [33, 20, 10], [47, 21, 10]], "it set off one frame before the first event"
    assert held[0].tolist() == [0, 21, 10] and held[-1, 1:].tolist() == [80, 12], "a drag sets off from where it was pressed"
    assert len(study.pieces(trace, held=False)) == 1
    way, xy, ms, _ = bodies(400)
    arms = {"bank:people": (xy, ms), "bank:people-again": (xy, ms), "straight": rules.straight(way, np.random.default_rng(3))}
    lines = []
    for a, (name, (pixels, times)) in enumerate(arms.items()):
        for q, events in enumerate(as_seen(pixels, times, way.frame, np.random.default_rng([7, a]))):
            told = [[float(t), "m", float(x), float(y), True] for t, x, y in events[:-1]] + [[float(events[-1, 0]), "d", float(events[-1, 1]), float(events[-1, 2]), True]]
            row = {"family": f"kind-{q % 20}", "mode": "point", "level": 1, "seed": q, "epoch": 0, "part": q % 20 % 5, "motion": name, "how": "solve", "touch": False, "trace": told}
            lines.append(json.dumps(row))
    file = tmp_path / "traces.jsonl"
    file.write_text("\n".join([*lines, json.dumps({**json.loads(lines[0]), "seed": 999})]) + "\n", encoding="utf8")
    kind, question, part, moves = study.challenged(file)
    assert len(kind) == 400 and set(moves) == {"people", "people-again", "straight"} and all(len(set(part[kind == k])) == 1 for k in range(20)), "what one hand alone did is left out"
    rows, _, _ = study.verdicts(kind, question, moves, ["people-again", "straight"], 0, say=lambda *_: None, part=part)
    best = lambda arm: max(r["auc"] for r in rows if r["taught_on"] == arm == r["shown"] and r["unit"] == "movement" and r["detector"] != "people only")
    assert best("straight") > .95 and best("people-again") < .62
    file.write_text(json.dumps({**json.loads(lines[0]), "part": 4}) + "\n" + lines[20] + "\n", encoding="utf8")
    with pytest.raises(ValueError, match="two parts"):
        study.challenged(file)


def test_hands_that_change_from_piece_to_piece_are_found_together_and_not_one_by_one():
    """What the rows of single pieces cannot say: each piece passes, and the person does not."""
    from detect import TOGETHER, soon, together
    r, group = np.random.default_rng(0), np.repeat(np.arange(240), 6)
    own = r.normal(size=(240, 3))[group]
    table = lambda rows: type("Rows", (), {"table": rows, "of": lambda self, form: self.table})()
    people, again = table(own + r.normal(size=own.shape) * .3), table(own + r.normal(size=own.shape) * .3)
    mixed = table(r.normal(size=own.shape) + r.normal(size=own.shape) * .3)  # people as good as these, another one for every piece
    arms = {"again": again, "mixed": mixed}
    scores = {k: judge(people, group, {k: a}, kinds=TOGETHER)[k] for k, a in arms.items()}
    assert all(abs(area(s["people"], s["mixed"])[0] - .5) < .1 for s in scores["mixed"].values()), "piece by piece there is nothing to find"
    rows = together(people, arms, group, group, scores, (1, 2, 6), 0)
    best = lambda arm, most, how: max(x["auc"] for x in rows if (x["arm"], x["after"], x["how"]) == (arm, most, how))
    assert best("mixed", 6, "hand") > .95 > .6 > best("mixed", 6, "mean") and best("mixed", 2, "hand") > .6
    assert best("again", 6, "hand") < .62 and not [x for x in rows if x["after"] == 1 and x["how"] == "hand"]
    assert soon(np.array([4, 4, 9, 4, 9]), 2).tolist() == [True, True, True, False, True]


@pytest.mark.parametrize("kind", ["flow", "gan", "adversarial"])
def test_every_way_of_teaching_runs_and_its_movements_arrive(kind, tmp_path):
    way, xy, ms, _ = bodies(200)
    x = encode(np.stack([course_of(np.linspace(0, t, LENGTH), p)[0] for p, t in zip(xy, ms)]), ms)
    start = models.teach("flow", x, way.condition(), steps=3, seed=1, size=32, say=lambda *_: None)[0] if kind == "adversarial" else None
    net, log = models.teach(kind, x, way.condition(), steps=3, ahead=3, seed=1, size=32, start=start, say=lambda *_: None)
    models.save(net, tmp_path / "m.pt", {})
    a, b = models.draw(net, way, seed=4), models.draw(models.read(tmp_path / "m.pt"), way, seed=4)
    assert np.allclose(a[0], b[0], atol=1e-3) and np.allclose(a[0][:, -1], way.end, atol=.05) and np.isfinite(a[1]).all()
    assert log and all(np.isfinite(v) for row in log for v in row.values())


def typed(n: int = 120, seed: int = 0):
    import keys
    r = np.random.default_rng(seed)
    word = lambda: "".join(r.choice(list("aeiosnrtl"), r.integers(3, 8)))
    head = ["PARTICIPANT_ID", "TEST_SECTION_ID", "SENTENCE", "USER_INPUT", "KEYSTROKE_ID", "PRESS_TIME", "RELEASE_TIME", "LETTER", "KEYCODE"]
    files = {}
    for p in range(n // 4):
        lines, t0 = ["\t".join(head)], 1000
        for section in range(4):
            for i, c in enumerate((" ".join(word() for _ in range(14)))[:keys.KEYS + 8]):
                t0 += int(r.lognormal(5, .4))
                lines.append("\t".join(map(str, [p, section, "SECRET SENTENCE", "SECRET", i, t0, t0 + int(r.lognormal(4.5, .2)), c, ord(c.upper())])))
        files[f"Keystrokes/files/{p}_keystrokes.txt"] = "\n".join(lines)
    return files


def test_typing_is_read_without_the_text_and_goes_there_and_back(tmp_path):
    import zipfile

    import keys
    with zipfile.ZipFile(tmp_path / "k.zip", "w") as z:
        for name, text in typed().items():
            z.writestr(name, text)
    summary = keys.read(tmp_path / "k.zip", tmp_path / "people", 1000, "salt")
    assert summary["counted"]["used"] == 120 and summary["read"] == 30
    kept = np.load(tmp_path / "people" / "keys.npz")
    assert set(kept.files) == {"person", "cond", "hold", "step", "side"} and kept["cond"].shape[1:] == (keys.KEYS, len(keys.COND))
    hold, step = keys.decode(keys.encode(kept["hold"], kept["step"]))
    assert np.allclose(hold, kept["hold"], rtol=1e-3) and np.allclose(step, kept["step"], atol=.1)
    a, b = keys.as_reported(kept["hold"].astype(float), kept["step"].astype(float), kept["cond"], np.random.default_rng(0))
    assert np.all(a >= 1) and np.all(b >= 0) and np.all(a == np.rint(a))
    same = kept["cond"][:, 1:, keys.COND.index("same key")] > 0
    assert np.all(a[:, :-1][same] < b[:, 1:][same] + 1e-6), "the same key comes up before it goes down again"
    assert np.abs(a - kept["hold"])[:, :-1][~same].max() <= 17, "nothing else is moved by more than one report of a keyboard"


@pytest.mark.parametrize("kind", ["flow", "gan", "adversarial"])
def test_typing_is_taught_by_the_same_code(kind):
    import keys
    r = np.random.default_rng(0)
    cond = np.zeros((80, keys.KEYS, len(keys.COND)), np.float32)
    cond[..., 0] = 1
    x = keys.encode(r.lognormal(4.5, .2, cond.shape[:2]), r.lognormal(5, .4, cond.shape[:2]))
    start = models.teach("flow", x, keys.given(cond), channel=keys.channel(), steps=2, seed=1, size=32, say=lambda *_: None)[0] if kind == "adversarial" else None
    net, log = models.teach(kind, x, keys.given(cond), channel=keys.channel(), steps=3, ahead=3, seed=1, size=32, start=start, say=lambda *_: None)
    assert net.size["steps"] == keys.KEYS and all(np.isfinite(v) for row in log for v in row.values())


def test_critics_become_opponents():
    """Before they counted for something: critics that are right about half of the pairs teach nothing, and the run looked fine."""
    import torch
    way, xy, ms, _ = bodies(600)
    x = encode(np.stack([course_of(np.linspace(0, t, LENGTH), p)[0] for p, t in zip(xy, ms)]), ms)
    given = models.Given.of(way.condition())
    people, net = torch.tensor(x, device=models.DEVICE), models.POINTER.net().to(models.DEVICE)
    _, log = models.teach("adversarial", x, given, steps=1, ahead=120, seed=3, size=64, start=net, say=lambda *_: None)
    assert log[0]["critics_right"] > .9, "an untaught generator is easy to tell"
    seen = models.tidy(people[:100], given[:100])
    step = torch.sinh(seen[..., :2] * 2.5) * .004
    assert torch.allclose(step.sum(1), step.new_tensor([1.0, 0.0]).expand(100, 2), atol=1e-3), "what critics see arrives as well"


def test_a_model_and_its_notes_are_read_back(tmp_path):
    """Reading is limited to plain values. A note that is not one was accepted when saving, and refused an hour of training later."""
    import torch
    net = models.POINTER.net().to(models.DEVICE)
    net.kind = "flow"
    models.save(net, tmp_path / "flow.pt", {"arm": "flow", **models.MACHINE})
    again = models.read(tmp_path / "flow.pt")
    assert again.kind == "flow" and all(torch.equal(a, b) for a, b in zip(net.parameters(), again.parameters()))


def test_the_gate_s_detector_is_written_down_as_it_is_and_reads_visits(tmp_path):
    import gate

    # Textbook curves stand in for people here, straight lines for scripts.
    way, xy, ms, curved = bodies(400, 3)
    lines = as_seen(*rules.straight(way, np.random.default_rng(4)), way.frame, np.random.default_rng(5))
    a, b = gate.table(curved), gate.table(lines)
    net = gate.fit(a[:300], b[:300], 1)
    file = tmp_path / "kept.json"
    file.write_text(json.dumps(gate.written(net)), encoding="utf8")
    kept, new = gate.read(file), np.concatenate([a[300:], b[300:]])
    new[0, 3] = np.nan
    assert np.abs(gate.score(kept, new) - net.decision_function(new)).max() < 1e-4
    assert area(net.decision_function(a[300:]), net.decision_function(b[300:])) > 0.95
    # Two visits have three movements; the one with two is left out.
    assert np.allclose(gate.of_visits(np.array([1.0, 2, 3, 10, 20, 0, 0, 6]), np.array([1, 1, 1, 2, 2, 3, 3, 3]), 3), [2, 2])


def test_the_range_s_own_hands_can_be_asked_for_paths():
    from pathlib import Path

    way = ways(6, 9)
    for name in ("straight", "curve"):
        xy, ms = rules.external(["node", str(Path(rules.__file__).with_name("range.mjs")), name])(way, np.random.default_rng(1))
        assert np.abs(xy[:, -1] - way.end).max() < 2 and np.all(ms > 100)
