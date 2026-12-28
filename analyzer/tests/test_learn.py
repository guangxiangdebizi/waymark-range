"""The export for learning: columns, sequences, groups, the sealed part."""

import csv
import gzip
import json

import numpy as np
import pytest

from range_analyzer.i18n import t
from range_analyzer.learn import FEATURES, export, load, main, open_sealed, sequences, static_values
from range_analyzer.raw import decode_columns
from range_analyzer.schema import ContractError


def write(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf-8")


def session(i, person=None, machine=None, run="r_1", arm="waymark", version="0.4.0", **more):
    return {"session_id": f"s_{i}", "run_id": run, "participant_id": person or f"p_{i}", "started_at": "2026-12-25T00:00:00Z", "consent_version": "4", "device_class": "desktop", "arena_version": version, "entry": "direct",
            "actor": {"type": "human" if arm == "person" else "agent", "tool": arm, "tool_version": "1", "config": {"arm": arm, **({"machine_id": machine} if machine else {})}}, "automation_traces": [], **more}


def table(sid, kind, n, cols, load="l1", task="search"):
    return {"session_id": sid, "type": kind, "interface": "X", "on": "document", "page": "/tasks/search", "page_load": load, "task_id": task, "n": n, "cols": cols}


POINTER = {"#": {"d": [1, 1, 1]}, "t": {"d": [1000, 80, 80], "x": 10}, "clientX": {"d": [10, 5, 5]}, "clientY": {"d": [20, 0, 1]}, "=": [[0, "buttons pressure tiltX tiltY"], [1, "width height"], ["mouse", "pointerType"]]}


def round_folder(folder, sessions, prints=(), stream=(), events=(), tasks=(), parts=None, surface=()):
    write(folder / "sessions.jsonl", sessions)
    write(folder / "fingerprints.jsonl", [{"category": "navigator", "source": "js", "context": "main", "realm": "page", **p} for p in prints])
    write(folder / "events.jsonl", events)
    write(folder / "extra" / "tasks.jsonl", tasks)
    write(folder / "extra" / "stream.jsonl", stream)
    write(folder / "extra" / "surface.jsonl", surface)
    for name, content in (parts or {}).items():
        (folder / "extra" / "parts").mkdir(parents=True, exist_ok=True)
        with gzip.open(folder / "extra" / "parts" / f"{name}.gz", "wt", encoding="utf-8") as handle:
            json.dump(content, handle)
    return folder


def test_every_form_of_a_column_is_read():
    out = decode_columns({"t": {"d": [1005, 80, -1], "x": 10}, "u": {"s": "t", "o": 2.5}, "=": [["mouse", "a b"]], "r": {"r": [[None, 2], [True, 1]]}, "v": {"v": ["x", 1, None]}}, 3)
    assert out == {"t": [100.5, 108.5, 108.4], "u": [103.0, 111.0, 110.9], "a": ["mouse"] * 3, "b": ["mouse"] * 3, "r": [None, None, True], "v": ["x", 1, None]}
    for broken in ({"v": {"v": [1]}}, {"t": {"d": [1, 1, 1], "x": 7}}, {"t": {"?": 1}}):
        with pytest.raises(ValueError):
            decode_columns(broken, 3)


def tables(*rows):
    return [{**r, "cols": decode_columns(r["cols"], r["n"])} for r in rows]


def test_a_pause_ends_a_sequence_and_a_page_does_too():
    long = {**POINTER, "t": {"d": [0, 10, 5000], "x": 1}}
    got = sequences(tables(table("s", "pointermove/coalesced", 3, POINTER), table("s", "pointermove/coalesced", 3, long, load="l2")), [])["pointer"]
    assert [len(q["t"]) for q in got] == [2, 3], "the single step after the pause is no sequence"
    q = got[1]
    assert q["t"].tolist() == [100, 108, 116] and q["x"][:, :3].tolist() == [[10, 20, 0], [15, 20, 0], [20, 21, 0]]


def test_samples_of_one_event_stand_in_order_before_the_press():
    down = table("s", "pointerdown", 1, {"#": {"v": [9]}, "t": {"v": [116]}, "clientX": {"v": [20]}, "clientY": {"v": [21]}, "buttons": {"v": [1]}, "=": [["mouse", "pointerType"]]})
    merged = {**{k: v for k, v in POINTER.items() if k != "#"}, "of": {"r": [[4, 3]]}}
    x = sequences(tables(down, table("s", "pointermove/coalesced", 3, merged)), [])["pointer"][0]["x"]
    names = FEATURES["pointer"]
    assert x[:, names.index("kind")].tolist() == [0, 0, 0, 1] and x[:, names.index("merged")].tolist() == [3, 3, 3, 1]


def test_a_key_has_its_class_and_how_long_it_was_held_never_the_key():
    cols = {"#": {"d": [1, 1]}, "t": {"d": [100, 60]}, "press_id": {"d": [1, 1]}, "key_class": {"v": ["letter", "space"]}, "=": [[False, "repeat ime ctrlKey altKey metaKey"], [True, "shiftKey"]]}
    up = {**cols, "#": {"d": [5, 1]}, "t": {"d": [190, 60]}}
    x = sequences(tables(table("s", "keydown", 2, cols), table("s", "keyup", 2, up)), [])["key"][0]["x"]
    names = FEATURES["key"]
    assert x[:, names.index("down")].tolist() == [1, 1, 0, 0] and x[:, names.index("hold_ms")].tolist() == [90, 90, 90, 90]
    assert x[:, names.index("key_class")].tolist() == [0, 2, 0, 2] and x[:, names.index("modifiers")].tolist() == [1] * 4
    assert not {"key", "code"} & set(names)


def test_older_records_give_the_same_sequences_from_the_named_events():
    def e(seq, t, kind, **d):
        return {"session_id": "s", "page": "/tasks/search", "page_load": "l1", "seq": seq, "t_ms": t, "type": kind, "data": d}
    old = sequences([], [e(1, 108, "mousemove", x=15, y=20, buttons=0, points=[[10, 20, -8], [15, 20, 0]]), e(2, 116, "mousemove", x=20, y=21, buttons=0),
                         e(7, 118, "mousemove", x=1, y=1, synthetic_touch=True), e(3, 120, "keydown", key_class="letter", press_id=1), e(4, 200, "keyup", key_class="letter", press_id=1)])
    new = sequences(tables(table("s", "pointermove/coalesced", 3, POINTER)), [])
    assert old["pointer"][0]["t"].tolist() == new["pointer"][0]["t"].tolist()
    assert old["pointer"][0]["x"][:, :4].tolist() == new["pointer"][0]["x"][:, :4].tolist()
    assert old["key"][0]["x"][:, 4].tolist() == [80, 80]


def many(tmp_path, n=24):
    people = [session(i, person=f"p_{i // 2}", machine=f"m_{i // 4}", run=f"r_{i // 4}", arm="person" if i % 8 < 4 else "waymark", consent_generate=i % 8 == 0) for i in range(n)]
    prints = [{"session_id": s["session_id"], "name": "screen.width", "value": 1000 + i // 4} for i, s in enumerate(people)] + [{"session_id": s["session_id"], "name": "navigator.onLine", "value": True} for s in people]
    return round_folder(tmp_path / "r", people, prints, [table(s["session_id"], "pointermove/coalesced", 3, POINTER) for s in people])


def test_nobody_is_in_both_parts(tmp_path):
    schema = export([many(tmp_path)], tmp_path / "out", .4)
    a, b = load(tmp_path / "out"), open_sealed(tmp_path / "out", "one", "test")
    assert len(a.sessions) + len(b.sessions) == 24 and b.sessions
    for tie in ("participant", "computer", "group", "run"):
        assert not {s[tie] for s in a.sessions} & {s[tie] for s in b.sessions}, tie
    assert schema["groups_are_independent"] and {s["part"] for s in a.sessions} == {"open"}


def test_the_table_is_made_from_the_open_part_alone(tmp_path):
    export([many(tmp_path)], tmp_path / "out", .4)
    a, b = load(tmp_path / "out"), open_sealed(tmp_path / "out", "one", "test")
    column = [c["name"] for c in a.columns].index("screen.width | page")
    known, widths = a.columns[column]["answers"], {s["computer"]: 1000 + int(s["computer"][2:]) for s in b.sessions}
    assert not {str(w) for w in widths.values()} & set(known), "an answer of the sealed part stands in the open one"
    codes, numbers = b.static()
    assert set(codes[:, column]) == {-2} and set(numbers[:, column]) == set(widths.values())
    assert a.constant["navigator.onLine | page"] == "true"


def test_a_group_keeps_its_place_when_more_come(tmp_path):
    folder = many(tmp_path)
    export([folder], tmp_path / "out", .4)
    first = {s["session_id"]: s["part"] for s in csv.DictReader((tmp_path / "out/open/sessions.csv").open(encoding="utf-8"))}
    open_group, sealed_group = next(iter(first)), next(f"s_{i}" for i in range(24) if f"s_{i}" not in first)
    more = round_folder(tmp_path / "r2", [session(100 + i, machine=f"m_{100 + i}", run=f"r_{100 + i}") for i in range(20)])
    export([folder, more], tmp_path / "out", .9)
    again = {s["session_id"] for s in load(tmp_path / "out").sessions}
    assert set(first) <= again and sealed_group not in again
    # One person now ties an open computer to a sealed one: neither part may have them.
    machine = {f"s_{i}": f"m_{i // 4}" for i in range(24)}
    tie = round_folder(tmp_path / "r3", [session(200, person="p_tie", machine=machine[open_group], run="r_x"), session(201, person="p_tie", machine=machine[sealed_group], run="r_y")])
    schema = export([folder, more, tie], tmp_path / "out", .9)
    names = {s["session_id"] for s in load(tmp_path / "out").sessions} | {s["session_id"] for s in open_sealed(tmp_path / "out", "two", "test").sessions}
    assert len(schema["left_out_because_groups_grew_together"]) == 1 and not {open_group, sealed_group, "s_200", "s_201"} & names


def test_the_sealed_part_is_looked_at_once_per_milestone(tmp_path):
    folder = many(tmp_path)
    export([folder], tmp_path / "out", .4)
    open_sealed(tmp_path / "out", "paper", "the last table")
    with pytest.raises(ContractError):
        open_sealed(tmp_path / "out", "paper", "once more")
    export([folder], tmp_path / "out", .4)
    with pytest.raises(ContractError):  # writing it anew forgets nothing
        open_sealed(tmp_path / "out", "paper", "once more")
    assert load(tmp_path / "out").folder.name == "open"


def test_masks_pieces_and_who_agreed_to_teach_movement(tmp_path):
    folder = many(tmp_path)
    export([folder], tmp_path / "out", 0)
    data = load(tmp_path / "out")
    q = data.sequences("pointer", length=2)
    assert q["x"].shape == (48, 2, len(FEATURES["pointer"])) and q["mask"].tolist()[:2] == [[True, True], [True, False]]
    assert q["dt"][0].tolist() == [0, 8] and not np.isnan(q["x"]).any() and q["known"][1, 1].tolist() == [False] * len(FEATURES["pointer"])
    who = {data.sessions[i]["session_id"] for i in data.sequences("pointer", for_generating=True)["session"]}
    people = {s["session_id"] for s in data.sessions if s["who"] == "person"}
    assert who & people == {"s_0", "s_8", "s_16"} and {s["session_id"] for s in data.sessions if s["who"] == "agent"} <= who
    assert data.sequences("touch")["x"].shape[0] == 0


def test_what_an_older_site_did_not_ask_is_not_what_a_browser_lacks(tmp_path):
    people = [session(0, machine="a"), session(1, machine="b"), session(2, machine="c", version="0.3.0", arm="chrome")]
    prints = [{"session_id": s["session_id"], "name": "navigator.language", "value": s["session_id"]} for s in people]
    part = {"navigator.gpu": ["object", "GPU"], "navigator.hid": 1, "slow()": ["throws", "Error", "timed out"], "slower()": "a"}
    folder = round_folder(tmp_path / "r", people, prints, [table(f"s_{i}", "scroll", 1, {"#": {"v": [1]}, "t": {"v": [1]}, "scrollLeft": {"v": [0]}, "scrollTop": {"v": [i]}}) for i in (0, 1)],
                          parts={"p": part, "q": {"navigator.hid": 1, "slow()": "yes", "slower()": ["throws", "Error", "timed out"]}}, surface=[{"session_id": "s_0", "realm": "page", "phase": "start", "parts": {"values/window": "p"}}, {"session_id": "s_1", "realm": "page", "phase": "start", "parts": {"values/window": "q"}}])
    schema = export([folder], tmp_path / "out", 0)
    data = load(tmp_path / "out")
    column = [c["name"] for c in data.columns].index("values navigator.gpu | page")
    assert data.static()[0][:, column].tolist() == [0, -1, -3]
    assert data.constant["values slow() | page"] == '"yes"' and data.constant["values slower() | page"] == '"a"', "no answer in time is no answer"
    assert data.constant["values navigator.hid | page"] == "1" and schema["sites_by_arm"] == {"chrome": ["0.3.0"], "waymark": ["0.4.0 raw"]}


def test_the_command(tmp_path, capsys):
    assert main([str(many(tmp_path)), "--out", str(tmp_path / "out"), "--sealed", ".4"]) == 0
    counts = load(tmp_path / "out").schema["counts"]["sealed"]
    steps = t("list").join(t("learn.sequence", kind=k, count=counts[k]["sequences"]) for k in FEATURES)
    assert t("learn.counts", name="sealed", sessions=counts["sessions"], groups=counts["groups"],
             columns=counts["static_columns"], sequences=steps) in capsys.readouterr().out
    assert main([str(tmp_path / "nothing"), "--out", str(tmp_path / "out2")]) == 2
    assert main([str(tmp_path / "r"), "--out", str(tmp_path / "out"), "--split-by", "participant"]) == 2, "another split would mix the parts"


def test_timings_become_three_numbers_and_what_the_measuring_cost_none():
    got = {n: v for n, (_family, v) in static_values([], [], tables(table("s", "sample/script", 4, {"work": {"v": ["sort", "sort", "sort", "json"]}, "took": {"v": [1, 2, 9, 5]}, "i": {"d": [0, 1, 1, 1]}}),
                                                                    table("s", "sample/frame", 3, {"t": {"v": [0, 16.7, 33.4]}, "called": {"v": [1, 17.7, 34.4]}}), table("s", "sample/cost", 1, {"part": {"v": ["sort"]}, "busy": {"v": [7]}}))).items()}
    assert got["timing script sort median"] == 2 and got["timing script sort least"] == 1 and got["timing frame step median"] == 16.7 and got["timing frame called late median"] == 1
    assert len(got) == 12 and not any("cost" in n for n in got)


def test_what_was_replaced_later_is_a_trait_and_putting_it_back_is_none():
    row = {"member": {"v": ["VisualViewport.prototype.height"] * 2}, "part": {"v": ["get"] * 2}, "was": {"v": ["native", "nameless"]}, "is": {"v": ["nameless", "native"]}, "as_at_first": {"v": [False, True]}, "says": {"v": [470, 780]}, "original_says": {"v": [780, 780]}}
    got = static_values([], [], tables(table("s", "change/member", 2, row), table("s", "change/cost", 1, {"busy": {"v": [7]}})))
    assert got == {"changed VisualViewport.prototype.height get": ("changed", "native to nameless, another value")}
