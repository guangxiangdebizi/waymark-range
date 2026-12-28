import math

import pytest

from range_analyzer.behavior import extract
from helpers import ev, make_session, stream

L = {"key_class": "letter"}


def run(rows, device="desktop"):
    return extract(make_session(rows, device=device))


def test_empty_session_has_no_values():
    assert set(run([]).values()) == {None}


def test_teleport_click_versus_travelled_click():
    jump = run(stream((0, "mousedown", {"x": 300, "y": 300}), (1, "mouseup", {})))
    assert jump["pointer_teleport_click_share"] == 1.0
    moves = [(i * 10, "mousemove", {"x": i * 10, "y": i}) for i in range(20)]
    travelled = run(stream(*moves, (250, "mousedown", {"x": 190, "y": 19}),
                           (340, "mouseup", {"x": 190, "y": 19})))
    assert travelled["pointer_teleport_click_share"] == 0.0
    assert travelled["pointer_click_hold_ms_median"] == 90
    assert travelled["pointer_preclick_pause_ms_median"] == 60


def test_two_clicks_in_the_same_place_are_not_a_teleport():
    rows = stream((0, "mousemove", {"x": 5, "y": 5}), (1, "mousedown", {"x": 5, "y": 5}),
                  (90, "mouseup", {}), (5000, "mousedown", {"x": 5, "y": 5}), (5090, "mouseup", {}))
    assert run(rows)["pointer_teleport_click_share"] == 0.0


def test_pointer_and_mouse_streams_are_not_counted_twice():
    rows = []
    for i in range(10):
        rows += [(i * 10, "pointermove", {"x": i * 10, "y": 0, "pointerType": "mouse"}),
                 (i * 10, "mousemove", {"x": i * 10, "y": 0})]
    rows += [(100, "pointerdown", {"x": 90, "y": 0}), (100, "mousedown", {"x": 90, "y": 0})]
    result = run(stream(*rows))
    assert result["pointer_moves_per_click"] == 10
    assert result["pointer_dt_ms_median"] == 10


def test_straight_and_curved_paths():
    line = run(stream(*[(i * 10, "mousemove", {"x": i * 20, "y": 0}) for i in range(12)]))
    arc = run(stream(*[(i * 10, "mousemove", {"x": 200 * math.cos(i * math.pi / 11),
                                              "y": 200 * math.sin(i * math.pi / 11)})
                       for i in range(12)]))
    assert line["pointer_straightness_median"] == pytest.approx(1)
    assert arc["pointer_straightness_median"] == pytest.approx(2 / math.pi, rel=0.01)
    assert arc["pointer_max_deviation_median"] == pytest.approx(0.5, abs=0.02)


def test_touch_compat_mouse_events_are_ignored():
    rows = stream((0, "touchstart", {"x": 5, "y": 5}), (80, "touchend", {"x": 5, "y": 5}),
                  (90, "mousemove", {"x": 5, "y": 5}), (91, "mousedown", {"x": 5, "y": 5}),
                  (91, "mouseup", {"x": 5, "y": 5}))
    result = run(rows, "phone")
    assert result["pointer_teleport_click_share"] is None
    assert result["pointer_click_hold_ms_median"] is None
    assert result["touch_tap_ms_median"] == 80


def test_differences_never_cross_a_clock_reset_or_page():
    rows = [ev(0, 9000, "keydown", "/a", **L), ev(1, 9080, "keyup", "/a", **L)]
    rows += [ev(2 + i * 2 + k, i * 200 + k * 70, kind, "/b", **L)
             for i in range(6) for k, kind in enumerate(("keydown", "keyup"))]
    result = run(rows)
    assert result["key_interval_ms_median"] == 200
    assert result["key_dwell_ms_median"] == 70


def test_clock_reset_on_the_same_page():
    rows = [ev(i, t, kind, **L) for i, (t, kind) in enumerate(
        [(9000, "keydown"), (9080, "keyup")] + [(i * 200 + k * 70, kind) for i in range(6)
         for k, kind in enumerate(("keydown", "keyup"))])]
    result = run(rows)
    # A gap of -9080 ms would otherwise count as very fast typing.
    assert result["key_interval_cv"] == pytest.approx(0)


def test_rollover_typing_and_dwell_pairing():
    rows = []
    for i in range(12):
        rows += [(i * 100, "keydown", L), (i * 100 + 120, "keyup", L)]
    result = run(stream(*sorted(rows, key=lambda r: r[0])))
    assert result["key_dwell_ms_median"] == 120
    assert result["key_rollover_share"] == pytest.approx(11 / 12)


def test_held_backspace_is_not_rollover_or_short_dwell():
    key = {"key_class": "backspace"}
    rows = [(i * 30, "keydown", key) for i in range(20)] + [(620, "keyup", key)]
    result = run(stream(*rows))
    assert result["key_rollover_share"] is None
    assert result["key_correction_share"] == 1.0


def test_ime_paste_and_autofill_are_not_orphan_text():
    rows = stream((0, "compositionstart", {}), (10, "input", {"inputType": "insertText"}),
                  (20, "compositionend", {}), (30, "paste", {}),
                  (31, "input", {"inputType": "insertFromPaste"}),
                  (40, "input", {"inputType": "insertReplacementText"}), (50, "input", {}))
    assert run(rows)["key_text_without_key_share"] is None


def test_text_inserted_without_keys():
    rows = stream((0, "focus", {}), (5, "input", {"inputType": "insertText"}))
    assert run(rows)["key_text_without_key_share"] == 1.0
    assert run(rows, "phone")["key_text_without_key_share"] is None


def test_scroll_cause_and_momentum():
    caused = [(0, "wheel", {"deltaY": 100})] + [(i * 100, "scroll", {}) for i in range(1, 15)]
    assert run(stream(*caused))["scroll_uncaused_share"] == 0.0
    assert run(stream((0, "scroll", {}), (900, "scroll", {})))["scroll_uncaused_share"] == 1.0


def test_trust_ignores_page_dispatched_events():
    rows = [ev(i, i, "focus", trusted=False) for i in range(5)]
    assert run(rows)["trust_untrusted_share"] is None
    rows = [ev(i, i, "mousemove", trusted=i % 2 == 0, x=i, y=i) for i in range(4)]
    assert run(rows)["trust_untrusted_share"] == 0.5


def test_silent_pause():
    keys = [(i * 2000, "keydown", L) for i in range(5)]
    assert run(stream(*keys))["timing_silent_pause_share"] == 1.0
    fidget = sorted(keys + [(i * 2000 + 700, "mousemove", {"x": i, "y": 1}) for i in range(4)],
                    key=lambda r: r[0])
    assert run(stream(*fidget))["timing_silent_pause_share"] == 0.0


def test_missing_and_wrongly_typed_data_do_not_crash():
    rows = [ev(0, 0, "mousemove"), ev(1, 1, "mousedown", x="12", y=None),
            ev(2, 2, "wheel", deltaY=True), {**ev(3, 3, "keydown"), "data": None}]
    run(rows)


def test_drag_is_measured_apart_from_clicks():
    items = [(0, "mousedown", {"x": 10, "y": 10, "button": 0}), (50, "mouseup", {"x": 10, "y": 10, "button": 0}),
             (1000, "mousedown", {"x": 100, "y": 100, "button": 0})]
    items += [(1000 + 100 * i, "mousemove", {"x": 100 + 30 * i, "y": 100, "coalesced": 1}) for i in range(1, 10)]
    items += [(2000, "mouseup", {"x": 400, "y": 100, "button": 0})]
    out = extract(make_session(stream(*items)))
    assert out["pointer_drag_ms_median"] == 1000
    assert out["pointer_drag_speed_median"] == pytest.approx(0.3)
    assert out["pointer_drag_moves_per_s"] == pytest.approx(9)
    assert out["pointer_click_hold_ms_median"] == 50


def test_no_drag_is_not_zero():
    items = [(0, "mousedown", {"x": 10, "y": 10, "button": 0}), (50, "mouseup", {"x": 12, "y": 10, "button": 0})]
    out = extract(make_session(stream(*items)))
    assert out["pointer_drag_ms_median"] is None and out["pointer_drag_moves_per_s"] is None
