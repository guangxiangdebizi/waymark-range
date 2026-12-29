"""One movement of a pointer from one click to the next, in the two forms this study needs.

Events: what a page is told, `t` in ms and whole pixels, one event for a frame of the display.
Course: LENGTH points at equal steps of the time taken, in the frame of the movement: the start is (0, 0), the end is (1, 0).
        A model learns the course: its steps, and how long the whole takes.

`as_seen` puts a course through a display: it is what turns a smooth curve into events. Every arm goes through it, people too.
Otherwise a detector would only learn that a model writes fractions of a pixel and a mouse does not.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

LENGTH = 64
STEPS = LENGTH - 1
# A step of a course is small most of the time and large in the middle. This spreads the small ones out.
FINE = 0.004
SPREAD = 2.5
MIN_MS, MAX_MS = 60.0, 10_000.0


@dataclass
class Way:
    """What is known before a movement: where from, where to, and how often the display is drawn."""
    start: np.ndarray  # [N, 2] px
    end: np.ndarray    # [N, 2] px
    frame: np.ndarray  # [N] ms between two events

    def __len__(self) -> int:
        return len(self.start)

    def __getitem__(self, i) -> "Way":
        return Way(self.start[i], self.end[i], self.frame[i])

    @property
    def distance(self) -> np.ndarray:
        return np.hypot(*(self.end - self.start).T)

    def condition(self) -> np.ndarray:
        """[N, 4]: log of the distance, direction, log of the frame. No person, no page, no target size: it is not in the data."""
        d, delta = self.distance, self.end - self.start
        return np.stack([np.log(d / 300.0), delta[:, 0] / d, delta[:, 1] / d, np.log(self.frame / 16.7)], 1).astype(np.float32)


def course_of(t: np.ndarray, xy: np.ndarray) -> tuple[np.ndarray, float]:
    """Events (the last one is the click) -> course [LENGTH, 2] and the time taken."""
    start, end = xy[0], xy[-1]
    delta = end - start
    d = float(np.hypot(*delta))
    t = t + np.arange(len(t)) * 1e-4  # events of the same millisecond keep their order, and the first stays the first
    at = np.linspace(t[0], t[-1], LENGTH)
    x, y = np.interp(at, t, xy[:, 0]) - start[0], np.interp(at, t, xy[:, 1]) - start[1]
    along, across = (x * delta[0] + y * delta[1]) / d**2, (y * delta[0] - x * delta[1]) / d**2
    return np.stack([along, across], 1).astype(np.float32), float(t[-1] - t[0])


def place(course: np.ndarray, way: Way) -> np.ndarray:
    """Courses [N, LENGTH, 2] -> pixels [N, LENGTH, 2]."""
    delta = (way.end - way.start)[:, None, :]
    along, across = course[..., :1], course[..., 1:]
    return way.start[:, None, :] + along * delta + across * np.concatenate([-delta[..., 1:], delta[..., :1]], -1)


def encode(course: np.ndarray, ms: np.ndarray) -> np.ndarray:
    """[N, LENGTH, 2], [N] -> [N, STEPS, 3]: both steps, and the time taken, which is the same on every row."""
    steps = np.arcsinh(np.diff(course, axis=1) / FINE) / SPREAD
    lasting = np.broadcast_to(np.log(ms / 700.0)[:, None, None], (*steps.shape[:2], 1))
    return np.concatenate([steps, lasting], -1).astype(np.float32)


def decode(x: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The way back. A model may miss the end by a little: the gap is spread over the steps by their size, so that a course
    always arrives and a pointer that rests goes on resting. Time is kept within what a movement may take."""
    steps = np.sinh(np.clip(x[..., :2], -4, 4) * SPREAD) * FINE
    size = np.abs(steps).sum(-1, keepdims=True) + 1e-9
    gap = np.array([1.0, 0.0]) - steps.sum(1)
    steps = steps + gap[:, None, :] * size / size.sum(1, keepdims=True)
    course = np.concatenate([np.zeros((len(x), 1, 2)), np.cumsum(steps, 1)], 1)
    return course.astype(np.float32), np.clip(np.exp(x[..., 2].mean(1)) * 700.0, MIN_MS, MAX_MS)


def as_seen(xy: np.ndarray, ms: np.ndarray, frame: np.ndarray, rng: np.random.Generator) -> list[np.ndarray]:
    """Pixels [N, LENGTH, 2] over `ms` -> for each movement its events [K, 3] of (t, x, y): whole pixels, once a frame, none
    while nothing moves, and the click at the end. A frame comes when the display draws, not when the hand sets off."""
    out = []
    for path, lasts, step in zip(xy, ms, frame):
        # Frames of a real page come a little early or late.
        ticks = rng.uniform(0, step) + np.arange(int(lasts / step) + 1) * step
        ticks = np.sort(ticks + rng.normal(0, 0.6, len(ticks)))
        ticks = np.concatenate([[0.0], ticks[(ticks > 0.5) & (ticks < lasts - 0.5)], [lasts]])
        at = np.linspace(0.0, lasts, LENGTH)
        seen = np.stack([np.rint(np.interp(ticks, at, path[:, k])) for k in (0, 1)], 1)
        kept = np.concatenate([[True], np.any(np.diff(seen, axis=0) != 0, 1)])
        kept[-1] = True
        out.append(np.column_stack([np.rint(ticks), seen])[kept])
    return out
