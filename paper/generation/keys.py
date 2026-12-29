"""Rhythm of typing: how long each key is held and when the next one goes down. The second channel of this study, taught and judged
like the first (models.py, detect.py).

    python keys.py read  Keystrokes.zip --out <folder> [--people 6000]
    python keys.py teach --people <folder> --out O --arm flow | gan | adversarial [--round 1]
    python keys.py judge --people <folder> --out O
    python keys.py sealed --people <folder> --out O --milestone <name>          once: typists nobody has used

Source: Dhakal, Feit, Kristensson and Oulasvirta, "Observations on Typing from 136 Million Keystrokes", CHI 2018. Free for research and
non-commercial use with attribution. Kept of a key: what kind it is, which hand and row, and whether it repeats the one before.
Not which key it was, not the sentence, nothing about the person.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import time
import zipfile
from collections import Counter
from pathlib import Path

import numpy as np

from people import open_sealed, side_of

KEYS = 32  # presses in a piece
LEFT = set("qwertasdfgzxcvb12345`~!@#$%")
ROWS = {**{c: 0 for c in "1234567890-=!@#$%^&*()_+`~"}, **{c: 1 for c in "qwertyuiop[]\\{}|"}, **{c: 2 for c in "asdfghjkl;':\""}, **{c: 3 for c in "zxcvbnm,./<>?"}}
COND = ["letter", "space", "shift", "backspace", "other", "left hand", "row", "same key", "same hand", "first"]
HOLD, STEP = 100.0, 200.0  # ms, about the middle of both


def about(key: str, code: int, before: tuple[str, int] | None) -> list[float]:
    low = key.lower()
    kind = 0 if len(key) == 1 and low.isalpha() else 1 if key == " " or code == 32 else 2 if code == 16 else 3 if code == 8 else 4
    left = low in LEFT
    same = before is not None and before[1] == code
    hand = before is not None and len(key) == 1 and len(before[0]) == 1 and (before[0].lower() in LEFT) == left
    return [*(float(kind == k) for k in range(5)), float(left), ROWS.get(low, 1.5) / 3, float(same), float(hand), float(before is None)]


def pieces(text: str, why: Counter):
    """Rows of one participant -> (cond [KEYS, C], hold, step), one piece a sentence and more where it is long enough. Key-up comes
    after the next key-down when keys overlap: both are kept as they were."""
    # By hand: the letter of the Enter key is a line break of its own, and the csv module stops there.
    head, *lines = text.split("\n")
    names = head.rstrip("\r").split("\t")
    by: dict[str, list[dict]] = {}
    for line in lines:
        fields = line.split("\t")
        if len(fields) == len(names):
            r = dict(zip(names, fields))
            by.setdefault(r["TEST_SECTION_ID"], []).append(r)
    for section in by.values():
        try:
            events = sorted(((float(r["PRESS_TIME"]), float(r["RELEASE_TIME"]), r["LETTER"] or "", int(float(r["KEYCODE"] or 0))) for r in section), key=lambda e: e[0])
        except ValueError:
            why["unreadable"] += 1
            continue
        for a in range(0, len(events) - KEYS, KEYS):
            part = events[a:a + KEYS]
            why["pieces"] += 1
            press = np.array([e[0] for e in part])
            hold, step = np.array([e[1] - e[0] for e in part]), np.diff(press, prepend=press[0] - STEP)
            if np.any(hold <= 0) or np.any(hold > 2000) or np.any(step < 0) or np.any(step > 5000):
                why["a key held under 0 or over 2 s, or a pause over 5 s"] += 1
                continue
            cond = [about(e[2], e[3], (part[i - 1][2], part[i - 1][3]) if i else None) for i, e in enumerate(part)]
            why["used"] += 1
            yield np.array(cond, np.float32), hold.astype(np.float32), step.astype(np.float32)


def read(file: Path, out: Path, most: int, salt: str) -> dict:
    """`most` participants, drawn by a hash of their number: the first files of the archive are the first who came."""
    why, found = Counter(), []
    with zipfile.ZipFile(file) as z:
        names = [n for n in z.namelist() if n.endswith("_keystrokes.txt")]
        for name in sorted(names, key=lambda n: hashlib.sha256(f"{salt}/{n}".encode()).hexdigest())[:most]:
            person = Path(name).stem.split("_")[0]
            for piece in pieces(z.read(name).decode("latin1"), why):
                found.append((person, *piece))
    persons = sorted({f[0] for f in found})
    index = {p: i for i, p in enumerate(persons)}
    side = {p: side_of(p, salt) for p in persons}
    out.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(out / "keys.npz", person=np.array([index[f[0]] for f in found]), cond=np.stack([f[1] for f in found]), hold=np.stack([f[2] for f in found]), step=np.stack([f[3] for f in found]), side=np.array([side[f[0]] for f in found]))
    summary = {"name": "Dhakal et al., 136M Keystrokes, CHI 2018", "url": "https://userinterfaces.aalto.fi/136Mkeystrokes/", "terms": "free for research and non-commercial use with attribution", "salt": salt,
               "participants_in_file": len(names), "read": len(persons), "people": dict(Counter(side.values())), "pieces": dict(Counter(side[f[0]] for f in found)), "counted": dict(why)}
    (out / "keys.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf8")
    return summary


class People:
    """keys.npz of one side."""

    def __init__(self, folder: Path, side: str, milestone: str | None = None):
        if side == "sealed":
            open_sealed(folder, milestone)
        with np.load(Path(folder) / "keys.npz") as z:
            mine = z["side"] == side
            self.person, self.cond, self.hold, self.step = (z[k][mine] for k in ("person", "cond", "hold", "step"))

    def __len__(self) -> int:
        return len(self.person)


def encode(hold: np.ndarray, step: np.ndarray) -> np.ndarray:
    return np.stack([np.log(np.maximum(hold, 1) / HOLD) / .5, np.log((step + 5) / STEP) / .8], -1).astype(np.float32)


def decode(x: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    return np.clip(np.exp(np.clip(x[..., 0], -8, 6) * .5) * HOLD, 5, 2000), np.clip(np.exp(np.clip(x[..., 1], -6, 6) * .8) * STEP - 5, 0, 5000)


def as_reported(hold: np.ndarray, step: np.ndarray, cond: np.ndarray, rng: np.random.Generator) -> tuple[np.ndarray, np.ndarray]:
    """The same keyboard for all. People's times lie on the grid of their own keyboards (8 or 16 ms), and a detector would only
    learn the grid. So every press and release is blurred by one report of a keyboard and set to whole ms, people's as well. A key
    that is down cannot go down again: the same key twice comes up first."""
    press = np.cumsum(step, 1)
    release = press + hold
    press, release = (np.rint(t + rng.uniform(-8, 8, t.shape)) for t in (press, release))
    press = np.maximum.accumulate(press, 1)
    again = np.concatenate([cond[:, 1:, COND.index("same key")] > 0, np.zeros((len(cond), 1), bool)], 1)
    after = np.concatenate([press[:, 1:], np.full((len(press), 1), np.inf)], 1)
    release = np.where(again, np.minimum(release, after - 1), release)
    release = np.maximum(release, press + 1)
    return release - press, np.diff(press, axis=1, prepend=press[:, :1])


def moments(x, given):
    import torch
    hold, step = x[..., 0], x[..., 1]
    space, same_hand = given.each[..., 1], given.each[..., COND.index("same hand")]
    mean = lambda v, w: (v * w).sum(1) / (w.sum(1) + 1e-3)
    ms_hold, ms_step = torch.exp(hold.clamp(-8, 6) * .5) * HOLD, torch.exp(step.clamp(-6, 6) * .8) * STEP - 5
    overlap = torch.sigmoid((ms_hold[:, :-1] - ms_step[:, 1:]) / 10)
    c_hold, c_step = hold - hold.mean(1, keepdim=True), step - step.mean(1, keepdim=True)
    return torch.stack([hold.mean(1), hold.std(1), step[:, 1:].mean(1), step[:, 1:].std(1), overlap.mean(1), (c_hold[:, 1:] * c_hold[:, :-1]).mean(1), (c_step[:, 1:] * c_step[:, :-1]).mean(1), (c_hold * c_step).mean(1),
                        mean(hold, space) - hold.mean(1), mean(step, space) - step.mean(1), mean(step, same_hand) - step.mean(1), step.amax(1), hold.amax(1), hold.amin(1)], 1)


NAMES = ["hold_mean", "hold_cv", "hold_min", "hold_max", "step_median", "step_iqr", "step_cv", "step_max", "overlaps", "overlap_part", "hold_after_hold", "step_after_step", "hold_with_step", "space_hold", "space_step", "after_space", "same_key_step", "same_hand_step", "other_hand_step", "pauses", "shift_hold", "speed_drift"]


def numbers(piece: tuple[np.ndarray, np.ndarray, np.ndarray]) -> list[float]:
    """What a site can compute from the rhythm of one piece. Which key it was is not known, only its kind."""
    cond, hold, step = piece
    nan, gaps = float("nan"), step[1:]
    link = lambda a, b: float(np.corrcoef(a, b)[0, 1]) if a.std() > 0 and b.std() > 0 else nan
    where = lambda values, mask: float(values[mask].mean()) if mask.any() else nan
    kind = lambda name: cond[:, COND.index(name)] > 0
    over = hold[:-1] - gaps
    space = kind("space")
    return [float(hold.mean()), float(hold.std() / hold.mean()), float(hold.min()), float(hold.max()), float(np.median(gaps)), float(np.subtract(*np.percentile(gaps, [75, 25]))), float(gaps.std() / (gaps.mean() + 1)), float(gaps.max()),
            float((over > 0).mean()), where(over / hold[:-1], over > 0), link(hold[1:], hold[:-1]), link(gaps[1:], gaps[:-1]), link(hold[1:], gaps), where(hold, space) / float(hold.mean()), where(gaps, space[1:]), where(gaps, space[:-1]),
            where(gaps, kind("same key")[1:]), where(gaps, kind("same hand")[1:] & ~kind("same key")[1:]), where(gaps, ~kind("same hand")[1:]), float((gaps > 500).mean()), where(hold, kind("shift")), float(np.median(gaps[len(gaps) // 2:]) - np.median(gaps[:len(gaps) // 2]))]


def arm(cond: np.ndarray, hold: np.ndarray, step: np.ndarray):
    from detect import Arm
    pieces_ = list(zip(cond, hold, step))
    return Arm(pieces_, lambda p: np.array([numbers(x) for x in p]), lambda p: np.concatenate([np.stack([np.log(hold / HOLD), np.log((step + 5) / STEP)], 1), cond.transpose(0, 2, 1)], 1).astype(np.float32))


def steady(cond, rng):
    n = cond.shape[:2]
    return np.full(n, 80.0), np.full(n, 130.0)


def chance(cond, rng):
    """Independent log-normal draws: the usual way to look less like a machine."""
    n = cond.shape[:2]
    return HOLD * np.exp(rng.normal(0, .25, n)), 190 * np.exp(rng.normal(0, .45, n))


def another_typist(people: People):
    """The rhythm of somebody else's piece laid over these keys, spaces and all."""
    def draw(cond, rng):
        i = rng.integers(0, len(people), len(cond))
        return people.hold[i].astype(float), people.step[i].astype(float)
    return draw


def tidy(x, given):
    """Blurred by one report of a keyboard, as `as_reported` does it."""
    import torch
    hold, step = torch.exp(x[..., 0].clamp(-8, 6) * .5) * HOLD, torch.exp(x[..., 1].clamp(-6, 6) * .8) * STEP - 5
    blur = lambda t: (torch.rand_like(t) - torch.rand_like(t)) * 8
    return torch.stack([torch.log((hold + blur(hold)).clamp(min=1) / HOLD) / .5, torch.log(((step + blur(step)).clamp(min=0) + 5) / STEP) / .8], -1)


def channel():
    from models import Channel
    return Channel("keys", KEYS, 2, 1, len(COND), moments, tidy)


def given(cond: np.ndarray):
    from models import Given
    return Given.of(cond[:, :, 0].mean(1, keepdims=True), cond)


def teach(o) -> None:
    import models
    people = People(o.people, "generator")
    name = o.arm if o.arm != "adversarial" else f"adversarial-{o.round}"
    folder = o.out / "models"
    start = models.read(folder / ("flow.pt" if o.round == 1 else f"adversarial-{o.round - 1}.pt")) if o.arm == "adversarial" else None
    began = time.time()
    net, log = models.teach(o.arm, encode(people.hold, people.step), given(people.cond), channel=channel(), steps=o.steps or {"flow": 12000, "gan": 8000, "adversarial": 2500}[o.arm], seed=o.seed + o.round, start=start)
    folder.mkdir(parents=True, exist_ok=True)
    notes = {"arm": name, "seed": o.seed + o.round, "people": int(len(np.unique(people.person))), "pieces": len(people), "seconds": round(time.time() - began, 1), **models.MACHINE}
    models.save(net, folder / f"{name}.pt", notes)
    (folder / f"{name}.json").write_text(json.dumps({**notes, "log": log}, indent=1) + "\n", encoding="utf8")
    print(json.dumps(notes))


MOST, AFTER = 10, (1, 2, 5, 10)  # pieces of one typist that are used, and after how many a site decides


def judge(o, side: str = "detector") -> None:
    from detect import interval, together
    from detect import judge as ask
    from study import learned, soonest, table, told
    people, teachers = People(o.people, side, o.milestone), People(o.people, "generator")
    rng, called = np.random.default_rng(o.seed), "keys-judged" if side == "detector" else f"keys-sealed-{o.milestone}"
    keep = np.sort(np.concatenate([rng.permutation(np.flatnonzero(people.person == p))[:MOST] for p in np.unique(people.person)]))
    cond, person = people.cond[keep], people.person[keep]
    draws = {"steady": steady, "chance": chance, "another typist": another_typist(teachers)}
    if learned(o.out):
        import torch

        import models
        def by(path, seed):
            def draw(c, _rng):
                net, g = models.read(path), given(c)
                gen, out = torch.Generator(device=models.DEVICE).manual_seed(seed), []
                with torch.no_grad():
                    for i in range(0, len(c), 4096):
                        part = g[i:i + 4096]
                        out.append(models.run(net, torch.randn(len(part), KEYS, 2, device=models.DEVICE, generator=gen), part, models.STEPS_OF[net.kind]).float().cpu().numpy())
                return decode(np.concatenate(out))
            return draw
        draws.update({n: by(p, o.seed + i) for i, (n, p) in enumerate(learned(o.out).items())})
    report = lambda h, s, k: arm(cond, *as_reported(h, s, cond, np.random.default_rng([o.seed, k])))
    ref = report(people.hold[keep], people.step[keep], 0)
    arms = {"people again": report(people.hold[keep], people.step[keep], 1), **{n: report(*d(cond, np.random.default_rng([o.seed, 50 + k])), 2 + k) for k, (n, d) in enumerate(draws.items())}}
    rows, soon = [], []
    for name in arms:
        scores = ask(ref, person, {name: arms[name]}, arms, seed=o.seed)[name]
        soon += together(ref, arms, person, person, {name: scores}, AFTER, o.seed)
        for kind, s in scores.items():
            rows += [{"taught_on": name, "shown": shown, "detector": kind, **interval(s["people"], s[shown], s["limit"], person, seed=o.seed)} for shown in arms if kind != "people only" or shown == name]
        best = max((r for r in rows if r["taught_on"] == name == r["shown"]), key=lambda r: r["auc"])
        print(f"{name:16s}{best['auc']:.3f} [{best['auc_low']:.3f}, {best['auc_high']:.3f}] {best['detector']}, found {best['found_at_5']:.0%} at 5%", flush=True)
    table(o.out / f"{called}.csv", rows)
    if soon:
        table(o.out / f"{called}-soon.csv", soon)
        told(soonest(soon), f"pieces of {KEYS} keys by one typist")
    (o.out / f"{called}.json").write_text(json.dumps({"seed": o.seed, "typists": int(len(np.unique(person))), "pieces": len(person), "soon": soonest(soon)}, indent=2) + "\n", encoding="utf8")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("step", choices=["read", "teach", "judge", "sealed"])
    parser.add_argument("file", nargs="?", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--people", default="6000", help="read: how many participants; else: the folder that read wrote")
    parser.add_argument("--arm", choices=["flow", "gan", "adversarial"])
    parser.add_argument("--round", type=int, default=1)
    parser.add_argument("--steps", type=int)
    parser.add_argument("--seed", type=int, default=20261229)
    parser.add_argument("--milestone", help="why the sealed typists are opened")
    o = parser.parse_args()
    o.out.mkdir(parents=True, exist_ok=True)
    if o.step == "read":
        print(json.dumps(read(o.file, o.out, int(o.people), "range-generation-1"), indent=2))
        return
    o.people = Path(o.people)
    {"teach": teach, "judge": judge, "sealed": lambda o: judge(o, "sealed")}[o.step](o)


if __name__ == "__main__":
    main()
