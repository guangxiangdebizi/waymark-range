"""Behavioural dynamics features.

Conventions
- A feature is None when there is not enough evidence to compute it. None never
  means zero.
- Time differences are never taken across a page change or a clock reset,
  because the contract does not say whether `t_ms` restarts per page.
- Counts are turned into rates or shares so that longer tasks do not look
  different just because they are longer.
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np

from .schema import Session

STROKE_GAP_MS = 250.0
TELEPORT_WINDOW_MS = 500.0
TELEPORT_MIN_PX = 5.0
# The pointer travelled this far with the button down: a drag, not a click.
DRAG_MIN_PX = 20.0
JUMP_PX = 100.0
# Browsers send compatibility mouse events right after a touch.
TOUCH_COMPAT_MS = 1000.0
SCROLL_BURST_GAP_MS = 200.0
SCROLL_CAUSE_MS = 500.0
SCROLL_CAUSES = ("wheel", "key", "touch", "mousedown", "pointerdown")
IDLE_CAP_MS = 5000.0
PAUSE_MS = 1000.0
MAX_TYPING_GAP_MS = 2000.0
# Holding these repeats keydown, which would look like rollover typing.
REPEATING_KEYS = ("back", "del", "arrow", "nav", "space", "enter", "tab", "mod",
                  "shift", "ctrl", "alt", "meta")


class Ev:
    """One event with typed access to the free-form `data` object."""

    __slots__ = ("t", "kind", "data", "trusted", "segment")

    def __init__(self, row: dict[str, Any], segment: int):
        self.t = float(row["t_ms"])
        self.kind = row["type"]
        self.data = row.get("data") or {}
        self.trusted = row.get("trusted")
        self.segment = segment

    def num(self, name: str) -> float | None:
        value = self.data.get(name)
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            return None
        return float(value) if math.isfinite(value) else None

    @property
    def xy(self) -> tuple[float, float] | None:
        x, y = self.num("x"), self.num("y")
        return None if x is None or y is None else (x, y)

    @property
    def key_class(self) -> str:
        return str(self.data.get("key_class") or "unknown").lower()


def to_segments(rows: list[dict[str, Any]]) -> list[Ev]:
    events, segment = [], 0
    for index, row in enumerate(rows):
        if index:
            previous = rows[index - 1]
            if row.get("page") != previous.get("page") or row["t_ms"] < previous["t_ms"]:
                segment += 1
        events.append(Ev(row, segment))
    return events


def _median(values, minimum=1):
    return float(np.median(values)) if len(values) >= minimum else None


def _cv(values, minimum=5):
    if len(values) < minimum or np.mean(values) <= 0:
        return None
    return float(np.std(values) / np.mean(values))


def _share(flags, minimum=1):
    return float(np.mean(flags)) if len(flags) >= minimum else None


def _is_touch(event: Ev) -> bool:
    return event.kind.startswith("touch") or event.data.get("pointerType") == "touch"


def _mouse_events(events: list[Ev]) -> list[Ev]:
    """Mouse events without the compatibility events that follow a touch."""
    result, last_touch = [], None
    for event in events:
        if _is_touch(event):
            last_touch = event
        elif event.kind.startswith(("mouse", "pointer")):
            follows_touch = (last_touch is not None
                             and last_touch.segment == event.segment
                             and event.t - last_touch.t <= TOUCH_COMPAT_MS)
            if not follows_touch:
                result.append(event)
    return result


def _strokes(moves: list[Ev], breaks: set[int]) -> list[list[Ev]]:
    strokes: list[list[Ev]] = []
    for move in moves:
        last = strokes[-1][-1] if strokes else None
        if (last is None or last.segment != move.segment
                or move.t - last.t > STROKE_GAP_MS or id(move) in breaks):
            strokes.append([])
        strokes[-1].append(move)
    return strokes


def pointer_features(events: list[Ev], active_s: float) -> dict[str, float | None]:
    mouse = _mouse_events(events)
    # A physical move fires both pointermove and mousemove: use one stream only.
    move_kind = "pointermove" if any(e.kind == "pointermove" for e in mouse) else "mousemove"
    down_kind = "mousedown" if any(e.kind == "mousedown" for e in mouse) else "pointerdown"
    up_kind = down_kind.replace("down", "up")
    moves = [e for e in mouse if e.kind == move_kind and e.xy]
    out: dict[str, float | None] = {}

    clicks, breaks = [], set()
    position: tuple[float, float] | None = None
    last_move: Ev | None = None
    pending: Ev | None = None
    teleports, holds, preclick = [], [], []
    drag_ms, drag_speed, drag_rate = [], [], []
    held: list[tuple[float, float]] = []
    after_click = False
    for event in mouse:
        if event.kind == move_kind and event.xy:
            if after_click:
                breaks.add(id(event))
                after_click = False
            position, last_move = event.xy, event
            if pending is not None and event.segment == pending.segment:
                held.append(event.xy)
        elif event.kind == down_kind:
            clicks.append(event)
            after_click = True
            moved = (last_move is not None and last_move.segment == event.segment
                     and event.t - last_move.t <= TELEPORT_WINDOW_MS)
            if moved:
                preclick.append(event.t - last_move.t)
            if event.xy:
                far = position is None or math.dist(position, event.xy) > TELEPORT_MIN_PX
                teleports.append(far)
                position = event.xy
            pending = event
            held = [event.xy] if event.xy else []
        elif event.kind == up_kind and pending is not None:
            if event.segment == pending.segment and event.t >= pending.t:
                lasted = event.t - pending.t
                points = held + ([event.xy] if event.xy else [])
                path = sum(math.dist(a, b) for a, b in zip(points, points[1:]))
                if path >= DRAG_MIN_PX:
                    drag_ms.append(lasted)
                    if lasted > 0:
                        drag_speed.append(path / lasted)
                        drag_rate.append((len(held) - 1) / lasted * 1000)
                else:
                    holds.append(lasted)
            pending = None

    has_mouse = bool(moves or clicks)
    out["pointer_move_rate"] = len(moves) / active_s if has_mouse and active_s > 0 else None
    out["pointer_moves_per_click"] = len(moves) / len(clicks) if clicks else None
    out["pointer_teleport_click_share"] = _share(teleports)
    out["pointer_click_hold_ms_median"] = _median(holds)
    out["pointer_click_hold_cv"] = _cv(holds)
    out["pointer_preclick_pause_ms_median"] = _median(preclick)
    # Kept apart from clicks: one number for both hides a drag that takes seven times as long.
    out["pointer_drag_ms_median"] = _median(drag_ms)
    out["pointer_drag_speed_median"] = _median(drag_speed)
    out["pointer_drag_moves_per_s"] = _median(drag_rate)

    straight, deviation, peaks, peak_at, speeds, turns, steps, gaps = ([] for _ in range(8))
    for stroke in _strokes(moves, breaks):
        if len(stroke) < 2:
            continue
        xy = np.array([e.xy for e in stroke])
        dt = np.diff([e.t for e in stroke])
        delta = np.diff(xy, axis=0)
        length = np.hypot(delta[:, 0], delta[:, 1])
        steps.extend(length)
        gaps.extend(dt)
        path, chord = float(length.sum()), float(math.dist(xy[0], xy[-1]))
        if len(stroke) < 5 or path < 50:
            continue
        straight.append(chord / path)
        if chord > 0:
            unit = (xy[-1] - xy[0]) / chord
            offset = xy - xy[0]
            deviation.append(float(np.max(np.abs(
                offset[:, 0] * unit[1] - offset[:, 1] * unit[0]))) / chord)
        valid = dt > 0
        if valid.sum() >= 4:
            speed = length[valid] / dt[valid]
            speeds.append(float(np.median(speed)))
            elapsed = np.cumsum(dt[valid])
            peak_at.append(float(elapsed[int(np.argmax(speed))] / elapsed[-1]))
            inner = (speed[1:-1] > speed[:-2]) & (speed[1:-1] >= speed[2:])
            peaks.append(float(inner.sum()) / len(speed))
        moving = delta[length > 0]
        if len(moving) >= 4:
            angle = np.unwrap(np.arctan2(moving[:, 1], moving[:, 0]))
            turns.append(float(np.std(np.diff(angle))))
    out["pointer_straightness_median"] = _median(straight)
    out["pointer_max_deviation_median"] = _median(deviation)
    out["pointer_speed_median"] = _median(speeds)
    out["pointer_speed_between_stroke_cv"] = _cv(speeds, 3)
    out["pointer_speed_peak_position"] = _median(peak_at)
    out["pointer_speed_peak_density"] = _median(peaks)
    out["pointer_turn_std"] = _median(turns)
    out["pointer_jump_share"] = _share([s > JUMP_PX for s in steps])
    out["pointer_dt_ms_median"] = _median(gaps, 5)
    out["pointer_dt_cv"] = _cv(gaps)

    coalesced = [c for c in (e.num("coalesced") for e in moves) if c is not None]
    out["pointer_coalesced_gt1_share"] = _share([c > 1 for c in coalesced], 5)
    # A moved pointer that reports no movement. Scale-free on purpose: the unit
    # of movementX has differed between platforms and versions.
    silent_moves = []
    for a, b in zip(moves, moves[1:]):
        mx, my = b.num("movementX"), b.num("movementY")
        if a.segment == b.segment and mx is not None and my is not None:
            if math.dist(a.xy, b.xy) >= 3:
                silent_moves.append(mx == 0 and my == 0)
    out["pointer_movement_missing_share"] = _share(silent_moves, 5)
    return out


def key_features(events: list[Ev], desktop: bool) -> dict[str, float | None]:
    out: dict[str, float | None] = {}
    dwell, intervals, rollover, corrections = [], [], [], []
    pending: dict[str, list[Ev]] = {}
    last_down: Ev | None = None
    downs = 0
    for event in events:
        if event.kind == "keydown":
            downs += 1
            cls = event.key_class
            repeats = any(token in cls for token in REPEATING_KEYS)
            corrections.append("back" in cls or "del" in cls)
            if last_down is not None and last_down.segment == event.segment:
                gap = event.t - last_down.t
                if gap <= MAX_TYPING_GAP_MS:
                    intervals.append(gap)
            if not repeats:
                rollover.append(any(
                    p.segment == event.segment and event.t - p.t <= MAX_TYPING_GAP_MS
                    for name, queue in pending.items() for p in queue
                    if not any(token in name for token in REPEATING_KEYS)))
            pending.setdefault(cls, []).append(event)
            last_down = event
        elif event.kind == "keyup":
            queue = pending.get(event.key_class) or []
            queue = [p for p in queue if p.segment == event.segment
                     and event.t - p.t <= MAX_TYPING_GAP_MS]
            if queue:
                dwell.append(event.t - queue[0].t)
                repeats = any(token in event.key_class for token in REPEATING_KEYS)
                queue = [] if repeats else queue[1:]
            pending[event.key_class] = queue
    # A phone's keyboard on the screen reports each letter as pressed and released at once: nobody holds a key there.
    out["key_dwell_ms_median"] = _median(dwell, 5) if desktop else None
    out["key_dwell_cv"] = _cv(dwell) if desktop else None
    out["key_interval_ms_median"] = _median(intervals, 5)
    out["key_interval_cv"] = _cv(intervals)
    out["key_rollover_share"] = _share(rollover, 10)
    out["key_correction_share"] = _share(corrections, 10)

    # Text that appears with no key press. IME composition, paste, drop and
    # autofill replacement are legitimate and never counted.
    composing, last_key, orphan = False, None, []
    for event in events:
        if event.kind == "keydown":
            last_key = event
        elif event.kind == "compositionstart":
            composing = True
        elif event.kind == "compositionend":
            composing = False
        elif event.kind == "input" and event.data.get("inputType") == "insertText":
            if not composing:
                near = (last_key is not None and last_key.segment == event.segment
                        and event.t - last_key.t <= PAUSE_MS)
                orphan.append(not near)
    # Virtual keyboards, dictation and swipe typing often send no key events.
    out["key_text_without_key_share"] = _share(orphan) if desktop else None
    pastes = sum(e.kind == "paste" for e in events)
    entries = pastes + len(orphan) + (1 if downs else 0)
    out["key_paste_share"] = pastes / entries if entries else None
    return out


def touch_features(events: list[Ev]) -> dict[str, float | None]:
    kinds = {e.kind for e in events}
    use_touch = "touchstart" in kinds
    names = (("touchstart", "touchmove", "touchend") if use_touch
             else ("pointerdown", "pointermove", "pointerup"))
    taps, drift, swipes_curve, swipes_speed, points, pressure = ([] for _ in range(6))
    current: list[Ev] = []
    for event in events:
        if not use_touch and event.data.get("pointerType") != "touch":
            continue
        if event.kind == names[0]:
            current = [event]
        elif event.kind in names[1:] and current:
            if event.segment != current[0].segment:
                current = []
                continue
            current.append(event)
            if event.kind != names[2]:
                continue
            xy = np.array([e.xy for e in current if e.xy])
            duration = current[-1].t - current[0].t
            pressure.extend(p for p in (e.num("pressure") for e in current[:-1])
                            if p is not None)
            if len(xy) >= 1:
                chord = math.dist(xy[0], xy[-1])
                step = np.diff(xy, axis=0)
                path = float(np.hypot(step[:, 0], step[:, 1]).sum()) if len(step) else 0.0
                if path < 15:
                    taps.append(duration)
                    drift.append(path)
                else:
                    points.append(len(current) / max(duration, 1) * 1000)
                    swipes_curve.append(chord / path)
                    if duration > 0:
                        swipes_speed.append(path / duration)
            current = []
    return {
        "touch_tap_ms_median": _median(taps),
        "touch_tap_ms_cv": _cv(taps),
        "touch_tap_drift_median": _median(drift, 3),
        "touch_swipe_straightness_median": _median(swipes_curve),
        "touch_swipe_speed_cv": _cv(swipes_speed, 3),
        "touch_swipe_sample_rate": _median(points),
        "touch_pressure_std": float(np.std(pressure)) if len(pressure) >= 5 else None,
    }


def scroll_features(events: list[Ev]) -> dict[str, float | None]:
    uncaused, burst_ms = [], []
    last_cause: Ev | None = None
    start: Ev | None = None
    last_scroll: Ev | None = None
    for event in events:
        if event.kind.startswith(SCROLL_CAUSES):
            last_cause = event
        elif event.kind == "scroll":
            same = (last_scroll is not None and last_scroll.segment == event.segment
                    and event.t - last_scroll.t <= SCROLL_BURST_GAP_MS)
            if not same:
                if start is not None:
                    burst_ms.append(last_scroll.t - start.t)
                start = event
                uncaused.append(not (
                    last_cause is not None and last_cause.segment == event.segment
                    and event.t - last_cause.t <= SCROLL_CAUSE_MS))
            last_scroll = event
    if start is not None:
        burst_ms.append(last_scroll.t - start.t)
    wheel = [e for e in events if e.kind == "wheel"]
    deltas = [abs(d) for d in (e.num("deltaY") for e in wheel) if d]
    wheel_gaps = [b.t - a.t for a, b in zip(wheel, wheel[1:])
                  if a.segment == b.segment and b.t - a.t <= STROKE_GAP_MS]
    return {
        "scroll_uncaused_share": _share(uncaused),
        "scroll_burst_ms_median": _median(burst_ms),
        "scroll_delta_distinct_share": (len(set(deltas)) / len(deltas)
                                        if len(deltas) >= 5 else None),
        "scroll_delta_median": _median(deltas, 3),
        "scroll_wheel_dt_cv": _cv(wheel_gaps),
    }


def timing_features(events: list[Ev], desktop: bool) -> dict[str, float | None]:
    # One start event per action, so a click is not counted several times.
    starts = ("keydown", "wheel", "touchstart", "paste",
              "mousedown" if any(e.kind == "mousedown" for e in events) else "pointerdown")
    actions, last_touch = [], None
    for index, event in enumerate(events):
        if _is_touch(event):
            last_touch = event
        if event.kind not in starts:
            continue
        compat = (event.kind == "mousedown" and last_touch is not None
                  and event.segment == last_touch.segment
                  and event.t - last_touch.t <= TOUCH_COMPAT_MS)
        if not compat:
            actions.append((index, event))
    gaps, silent = [], []
    for (i, a), (j, b) in zip(actions, actions[1:]):
        if a.segment != b.segment:
            continue
        gap = b.t - a.t
        gaps.append(gap)
        if gap >= PAUSE_MS:
            # Ignore the approach movement right before the next action.
            silent.append(not any(
                e.kind in ("mousemove", "pointermove", "scroll")
                and e.t < b.t - TELEPORT_WINDOW_MS for e in events[i + 1:j]))
    reaction, focused = [], None
    for event in events:
        if event.kind == "focus":
            focused = event
        elif event.kind in ("keydown", "paste", "input") and focused is not None:
            if event.segment == focused.segment:
                reaction.append(event.t - focused.t)
            focused = None
    return {
        "timing_action_gap_ms_median": _median(gaps, 5),
        "timing_action_gap_ms_p90": float(np.percentile(gaps, 90)) if len(gaps) >= 10 else None,
        "timing_pause_share": _share([g >= PAUSE_MS for g in gaps], 5),
        # Reading people keep nudging the mouse; on touch screens they do not.
        "timing_silent_pause_share": _share(silent, 3) if desktop else None,
        "timing_focus_to_entry_ms_median": _median(reaction),
    }


def extract(session: Session) -> dict[str, float | None]:
    events = to_segments(session.events)
    desktop = session.device_class == "desktop"
    active_ms = sum(min(b.t - a.t, IDLE_CAP_MS) for a, b in zip(events, events[1:])
                    if a.segment == b.segment)
    out: dict[str, float | None] = {}
    out.update(pointer_features(events, active_ms / 1000))
    out.update(key_features(events, desktop))
    out.update(touch_features(events))
    out.update(scroll_features(events))
    out.update(timing_features(events, desktop))
    # Only events that need a physical input. Pages legitimately dispatch
    # synthetic focus, resize and input events themselves.
    physical = [e.trusted for e in events
                if e.kind.startswith(("mouse", "key", "pointer", "touch", "wheel"))
                and isinstance(e.trusted, bool)]
    out["trust_untrusted_share"] = _share([not t for t in physical], 3)
    return out
