"""What published features need is built from the record; the published code itself is not needed here."""

import math

import pytest

from range_analyzer.published import FPJS, fp_agent_events, fpjs_math, same, without_clock_steps
from range_analyzer.raw import decode_columns


def table(kind, cols, load="l1"):
    n = len(cols["#"])
    return {"type": kind, "page_load": load, "n": n, "cols": decode_columns({k: {"v": v} for k, v in cols.items()}, n)}


def test_a_key_is_paired_by_its_number_and_only_deleting_is_told_apart():
    down = table("keydown", {"#": [1, 3], "t": [10, 40], "lag": [.5, .5], "press_id": [1, 2], "key_class": ["letter", "backspace"], "repeat": [False, False], "target@": ["#q", "#q"]})
    up = table("keyup", {"#": [2, 4], "t": [30, 90], "lag": [0, 0], "press_id": [1, 2], "key_class": ["letter", "backspace"], "repeat": [False, False], "target@": ["#q", "#q"]})
    assert fp_agent_events([up, down])["l1"] == [["kd", "#q", "1", False, 10.5], ["ku", "#q", "1", False, 30], ["kd", "#q", "Backspace 2", False, 40.5], ["ku", "#q", "Backspace 2", False, 90]]


def test_events_keep_the_order_in_which_they_came():
    # The end of a scroll came after the scroll although adding up the times puts it first by a rounding error.
    scroll = table("scroll", {"#": [5], "t": [20184.5], "lag": [.7], "scrollLeft": [0], "scrollTop": [540], "target@": ["document"]})
    end = table("scrollend", {"#": [6], "t": [20184.6], "lag": [.6], "scrollLeft": [0], "scrollTop": [540], "target@": ["document"]})
    got = fp_agent_events([end, scroll])["l1"]
    assert [f[0] for f in got] == ["sc", "se"] and got[0][-1] == got[1][-1]
    assert [f[-1] for f in without_clock_steps([["sc", 100.0], ["se", 100.3], ["sc", 180.0]])] == [100.0, 100.0, 180.0]


def test_the_numbers_of_math_come_from_the_table():
    names = {"1": 1.0, "2": 2.0, "0.5": .5, "10": 10.0, "0.12312423423423424": .12312423423423424, "1e+308": 1e308, "-1e+300": -1e300, "10.000000000123": 10.000000000123}

    class Record(dict):
        def math(self, function, argument):
            if isinstance(argument, tuple):
                return getattr(math, function)(*argument)
            return getattr(math, function)(names[argument])

    got = fpjs_math(Record())
    assert len(got) == 24 and got["tanhPf"] == pytest.approx(math.tanh(1)) and got["powPI"] == math.pi ** -100 and got["sinhPf"] == pytest.approx(math.e - 1 / math.e / 2)


def test_nearly_the_same_is_not_the_same():
    assert same({"a": [1, 1.0000000000001]}, {"a": [1, 1]}) and not same(1, True) and not same([1], [1, 1]) and not same(1.000001, 1)
    assert len(FPJS) == 35
