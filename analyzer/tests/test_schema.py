import json

import pytest

from range_analyzer.i18n import t
from range_analyzer.schema import ContractError, load_dataset, order_events
from helpers import ev


def write(tmp_path, sessions, prints=(), events=()):
    paths = []
    for name, rows in (("s", sessions), ("f", prints), ("e", events)):
        path = tmp_path / f"{name}.jsonl"
        path.write_text("".join(
            (r if isinstance(r, str) else json.dumps(r)) + "\n" for r in rows))
        paths.append(path)
    return paths


def session(**changes):
    row = {"session_id": "s", "run_id": "r", "participant_id": "p", "device_class": "desktop",
           "started_at": "2026-12-01T10:00:00Z", "consent_version": "v1",
           "actor": {"type": "human", "tool": "plain-chrome", "tool_version": "1",
                     "config": None}}
    return {**row, **changes}


def test_loads_the_contract(tmp_path):
    data = load_dataset(*write(
        tmp_path, [session()],
        [{"session_id": "s", "source": "tls", "category": "c", "name": "ja4", "value": "x",
          "t_ms": 1}],
        [ev(1, 5, "mousemove", x=1, y=2)]))
    assert len(data.sessions[0].events) == len(data.sessions[0].fingerprints) == 1
    assert data.quality["rejected_rows"] == {}


def test_typed_characters_abort_without_echoing_them(tmp_path):
    paths = write(tmp_path, [session()], [], [ev(1, 5, "keydown", key="Zq9")])
    with pytest.raises(ContractError) as error:
        load_dataset(*paths)
    assert "Zq9" not in str(error.value)


def test_bad_rows_are_counted_not_hidden(tmp_path):
    data = load_dataset(*write(
        tmp_path, [session()], [{"session_id": "s", "source": "magic", "name": "x"}],
        ["{broken", ev(1, 5, "teleport"), {**ev(2, 5, "wheel"), "session_id": "ghost"},
         {**ev(3, 5, "wheel"), "t_ms": float("nan")}]))
    assert data.quality["rejected_rows"] == {
        "fingerprints": {"bad_source": 1},
        "events": {"not_json_object": 1, "bad_type": 1, "unknown_session": 1, "bad_t_ms": 1}}


@pytest.mark.parametrize("changes", [
    {"actor": {"type": "robot", "tool": "other"}}, {"actor": None},
    {"actor": {"type": "agent", "tool": "mystery"}}, {"run_id": ""},
    {"participant_id": None}])
def test_broken_session_rows_abort(tmp_path, changes):
    with pytest.raises(ContractError):
        load_dataset(*write(tmp_path, [session(**changes)]))


def test_duplicate_session_id_aborts(tmp_path):
    with pytest.raises(ContractError) as error:
        load_dataset(*write(tmp_path, [session(), session()]))
    assert str(error.value) == t("schema.duplicate", where="s.jsonl:2", session="s")


def test_out_of_order_and_retransmitted_events():
    rows = [ev(2, 20, "wheel"), ev(1, 10, "wheel"), ev(2, 20, "wheel")]
    assert [r["seq"] for r in order_events(rows)] == [1, 2]


def test_seq_that_restarts_per_page_keeps_page_order():
    rows = [ev(1, 10, "wheel", "/b"), ev(0, 0, "wheel", "/b"),
            ev(0, 0, "wheel", "/a"), ev(1, 9, "wheel", "/a")]
    assert [(r["page"], r["seq"]) for r in order_events(rows)] == [
        ("/b", 0), ("/b", 1), ("/a", 0), ("/a", 1)]
