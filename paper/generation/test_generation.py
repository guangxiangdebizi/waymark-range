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


@pytest.mark.parametrize("kind", ["flow", "gan", "adversarial"])
def test_every_way_of_teaching_runs_and_its_movements_arrive(kind, tmp_path):
    way, xy, ms, _ = bodies(200)
    x = encode(np.stack([course_of(np.linspace(0, t, LENGTH), p)[0] for p, t in zip(xy, ms)]), ms)
    start = models.teach("flow", x, way.condition(), steps=3, seed=1, size=32, say=lambda *_: None)[0] if kind == "adversarial" else None
    net, log = models.teach(kind, x, way.condition(), steps=3, seed=1, size=32, start=start, say=lambda *_: None)
    models.save(net, tmp_path / "m.pt", {})
    a, b = models.draw(net, way, seed=4), models.draw(models.read(tmp_path / "m.pt"), way, seed=4)
    assert np.allclose(a[0], b[0], atol=1e-3) and np.allclose(a[0][:, -1], way.end, atol=.05) and np.isfinite(a[1]).all()
    assert log and all(np.isfinite(v) for row in log for v in row.values())
