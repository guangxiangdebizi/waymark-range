"""The round report. All data here is SAMPLE data from round_sample.py, not a measurement."""

import json
import re
from pathlib import Path

import pytest

import round_sample as sample
from range_analyzer import round as rnd
from range_analyzer.cli import main as cli
from range_analyzer.contrast import _show, apart, separation, wilson
from range_analyzer.wording import amount, place, topic_of
from range_analyzer.i18n import t

HEADER = "header_order:user-agent"


def run(tmp_path, **kw):
    return rnd.analyse(rnd._load(sample.build(tmp_path / "round", **kw)))


def arm(result, name="waymark"):
    return next(a for a in result["arms"] if a["arm"] == name)


def items(result, name="waymark"):
    return {i.id: i for i in arm(result, name)["items"]}


def state(result, reading, name="waymark"):
    return next(r["state"] for r in arm(result, name)["network"] if r["name"] == reading)


def for_arms(names, do):
    return lambda who, visit, session: do(visit, session) if who in names else None


def edit(visit, name, value, context=None, request=None):
    for row in visit.prints:
        if row["name"] == name and context in (None, row["context"]) and request in (None, row.get("request")):
            row["value"] = value(row["value"]) if callable(value) else value


def drop(visit, *names):
    visit.prints = [r for r in visit.prints if r["name"] not in names]


def replace_visit(visit, other):
    visit.prints, visit.events = other.prints, other.events


# ---- the two things the first round missed ----

def test_worker_header_is_found_though_the_page_makes_the_same_request(tmp_path):
    found = items(run(tmp_path))[HEADER]
    assert (found.layer, found.k, found.n, found.control_k, found.control_n) == (2, 6, 6, 0, 6)
    assert found.places == [place("worker", "GET empty/cors")]
    for at in (2, 12):
        assert t("contrast.position", at=at, total=12) in found.detail


def test_drag_length_is_in_the_opening(tmp_path):
    result = run(tmp_path)
    found = items(result)["drag"]
    assert (found.layer, found.k, found.n, found.control_k) == (2, 6, 6, 0)
    opening = rnd.render(result).split("---")[0]
    assert found.detail in opening
    assert amount("pointer_drag_ms_median", 728) in found.detail
    assert amount("pointer_drag_ms_median", 4900) in found.detail


# ---- sorting out ----

def test_random_values_are_set_aside(tmp_path):
    a = arm(run(tmp_path))
    assert {"sample.nonce", "navigator.connection", "js.clock_step_ms"} <= set(a["set_aside"]["volatile"])
    assert not {e["reading"].split(".rtt")[0] for i in a["items"] for e in i.evidence} & {"sample.nonce", "navigator.connection"}


def test_device_settings_are_set_aside_only_for_the_arm_that_changes_them(tmp_path):
    def same_device_change(visit, session):
        edit(visit, "navigator.hardwareConcurrency", 8)
    result = run(tmp_path, change=for_arms({"waymark-no-persona"}, same_device_change))
    assert set(arm(result)["set_aside"]["device"]) == {"navigator.hardwareConcurrency", "webgl.offscreen.unmasked_renderer"}
    assert "hardware" not in items(result)
    leak = [i for i in arm(result, "waymark-no-persona")["items"] if any(e["reading"] == "navigator.hardwareConcurrency" for e in i.evidence)]
    assert leak and leak[0].layer == 2


def test_host_gpu_arm_must_show_the_real_card(tmp_path):
    result = run(tmp_path, change=for_arms({"waymark"}, lambda v, s: s["actor"]["config"].update(gpu="host")))
    readings = {e["reading"]: i.layer for i in arm(result)["items"] for e in i.evidence}
    assert readings["webgl.offscreen.unmasked_renderer"] == 2
    assert "navigator.hardwareConcurrency" in arm(result)["set_aside"]["device"]


def test_one_value_and_the_same_value_among_others_are_different_observations():
    """A browser that names itself in one way against one that also uses a second name: not a difference of version."""
    one, two = _show({'"Chrome/161"'}), _show({'"Chrome/161"', '"Waymark"'})
    assert one.raw != two.raw and two.raw.startswith(one.raw)


def test_version_only_difference_is_not_a_leak(tmp_path):
    result = run(tmp_path, change=for_arms({"waymark"}, lambda v, s: [
        edit(v, n, sample.UA.format(v=142)) for n in ("navigator.userAgent", "headers.user-agent")]))
    a = arm(result)
    assert a["versions"]["differ"] and "navigator.userAgent" in a["set_aside"]["version"]
    assert not any("userAgent" in e["reading"] or e["reading"] == "headers.user-agent" for i in a["items"] for e in i.evidence)
    assert t("round.versions", arm="waymark", version="142", control="140") in rnd.render(result)


def test_window_and_network_of_the_moment_are_set_aside(tmp_path):
    def change(who, visit, session):
        visit.row("js", "window.size", {"innerWidth": 1200 if who == "waymark" else 1280}, realm="page")
        visit.row("tls", "tls.edge.rtt_ms", 80 if who == "waymark" else 9, connection=visit.sid)
    a = arm(run(tmp_path, change=change))
    assert set(a["set_aside"]["ambient"]) == {"window.size.innerWidth", "tls.edge.rtt_ms"}
    assert not any(e["reading"].startswith(("window.size", "tls.edge")) for i in a["items"] for e in i.evidence)


# ---- no conclusion ----

@pytest.mark.parametrize("reps,firm", [(3, False), (4, False), (5, True)])
def test_few_visits_give_no_conclusion(tmp_path, reps, firm):
    result = run(tmp_path, reps=reps)
    assert (items(result)[HEADER].layer == 2) is firm
    assert any(i.layer < 3 for i in arm(result)["items"]) is firm
    text = rnd.render(result)
    hints = sum(i.layer == 3 for i in arm(result)["items"])
    short = t("round.short", arm="waymark", visits=reps, control=reps, minimum=5, open=hints)
    assert (short in text) is not firm
    if not firm:
        assert t("round.found", arm="waymark", count=0) not in text.split("---")[0]
        assert rnd.tells(result) == {"waymark": {}, "waymark-no-persona": {}}


def test_rule_that_the_control_breaks_too_is_not_a_leak(tmp_path):
    found = items(run(tmp_path))["fp_webdriver_true"]
    assert (found.layer, found.reason, found.control_k) == (3, "control", 6)


def test_rule_that_only_the_arm_breaks_is_in_the_first_layer(tmp_path):
    result = run(tmp_path, change=for_arms({"chrome"}, lambda v, s: edit(v, "navigator.webdriver", False)))
    found = items(result)["fp_webdriver_true"]
    assert (found.layer, found.k, found.n, found.control_k) == (1, 6, 6, 0)
    first = rnd.render(result).split(t("round.first"))[1].split(t("round.second"))[0]
    assert t("topic.fp_webdriver_true.title") in first
    assert t("layer.rates", name="waymark", arm=rnd.ratio(6, 6), control=rnd.ratio(0, 6)) in first


@pytest.mark.parametrize("change,problem", [
    (lambda v, s: s["actor"]["config"].update(machine_id="m_other"), t("condition.machine")),
    (lambda v, s: s.update(run_id="r_other"), t("condition.run")),
])
def test_dirty_control_gives_no_conclusion(tmp_path, change, problem):
    result = run(tmp_path, change=for_arms({"waymark"}, change))
    assert problem in "".join(arm(result)["dirty"])
    found = items(result)[HEADER]
    assert (found.layer, found.reason) == (3, "dirty")
    assert items(result, "waymark-no-persona")[HEADER].layer == 2


def test_mixed_configuration_is_dirty(tmp_path):
    result = run(tmp_path, change=lambda who, v, s: s["actor"].update(tool_version="other")
                 if s["session_id"] == "s_waymark_0" else None)
    assert t("condition.mixed", label=t("condition.arm"), count=2) in "".join(arm(result)["dirty"]) and items(result)[HEADER].reason == "dirty"


def test_sometimes_is_not_always(tmp_path):
    good = {f"s_waymark_{i}" for i in (0,)}

    def mend(who, visit, session):
        if session["session_id"] in good:
            edit(visit, "headers.order", sample.FETCH)
    found = items(run(tmp_path, change=mend))
    hints = [i for i in found.values() if any(e["name"] == "headers.order" for e in i.evidence if "name" in e)]
    assert hints and all((i.layer, i.reason, i.k, i.control_k) == (3, "unstable", 5, 0) for i in hints)


def test_slow_drag_in_most_visits_is_listed_as_unsettled(tmp_path):
    fast = {}

    def mend(who, visit, session):
        if session["session_id"] == "s_chrome_2":
            fast["events"] = visit.events
        if session["session_id"] == "s_waymark_3":
            visit.events = [{**e, "session_id": visit.sid} for e in fast["events"]]
    found = items(run(tmp_path, change=mend))["drag"]
    assert (found.layer, found.reason, found.k, found.n, found.control_k) == (3, "unstable", 5, 6, 0)


def test_reading_only_one_side_has_gives_no_conclusion(tmp_path):
    result = run(tmp_path, change=for_arms({"chrome"}, lambda v, s: drop(v, "canvas.offscreen_hash")))
    leaks = [i for i in arm(result)["items"] if any(e["reading"] == "canvas.offscreen_hash" for e in i.evidence)]
    assert leaks and all((i.layer, i.reason) == (3, "one_sided") for i in leaks)


def test_noise_added_by_the_arm_only_is_a_leak(tmp_path):
    result = run(tmp_path, change=for_arms({"waymark"}, lambda v, s: edit(v, "canvas.offscreen_hash", s["session_id"])))
    leak = [i for i in arm(result)["items"] if any(e["reading"] == "canvas.offscreen_hash" for e in i.evidence)]
    assert leak and leak[0].layer == 2 and "canvas.offscreen_hash" not in arm(result)["set_aside"]["volatile"]


def test_context_that_fails_only_in_the_arm(tmp_path):
    result = run(tmp_path, change=for_arms({"waymark"}, lambda v, s: v.row("js", "context.failed", "shared-worker", realm="page")))
    leak = [i for i in arm(result)["items"] if any(e["reading"] == "context.failed" for e in i.evidence)]
    assert leak and (leak[0].layer, leak[0].k, leak[0].control_k) == (2, 6, 0)


def test_same_behaviour_everywhere_gives_no_leak(tmp_path):
    """Both groups from the same generator: whatever is reported here would be invented."""
    import random
    for seed in range(8):
        rng = random.Random(100 + seed)
        result = run(tmp_path / str(seed), seed=seed, change=lambda who, v, s: replace_visit(v, sample.visit(v.sid, rng)))
        assert [i.id for a in result["arms"] for i in a["items"] if i.layer < 3] == []
        assert t("round.clean", arm="waymark") in rnd.render(result)


# ---- network ----

def with_network(who, visit, session):
    if not any(r["name"] == "tls.ja4" for r in visit.prints):
        visit.row("tls", "tls.ja4", "t13d1516h2_aaaaaaaaaaaa_bbbbbbbbbbbb", connection=visit.sid)
        visit.row("http", "http2.settings", [[1, 65536], [2, 0], [4, 6291456]], connection=visit.sid)
        visit.row("http", "http2.pseudo_header_order", [":method", ":authority", ":scheme", ":path"], connection=visit.sid)


def test_network_missing_is_never_called_the_same(tmp_path):
    result = run(tmp_path)
    for name in ("tls.ja4", "http2.settings", "http2.pseudo_header_order"):
        assert state(result, name) == "missing"
    text = rnd.render(result)
    opening = text.split("---")[0]
    missing, _ = rnd._uncollected(result)
    assert len(missing) == 3 and t("round.missing", names=t("list").join(missing)) in opening
    rows = [line for line in text.splitlines() if "`tls.ja4`" in line]
    assert rows and all(t("state.missing") in line for line in rows)
    assert "nginx" in text


def test_network_same_and_different(tmp_path):
    def change(who, visit, session):
        with_network(who, visit, session)
        if who == "waymark":
            edit(visit, "tls.ja4", "t13d3012h2_cccccccccccc_dddddddddddd")
            edit(visit, "http2.settings", [[1, 65536], [2, 0], [4, 65535]])
            edit(visit, "http2.pseudo_header_order", [":method", ":path", ":authority", ":scheme"])
    result = run(tmp_path, change=change)
    for name in ("tls.ja4", "http2.settings", "http2.pseudo_header_order"):
        assert (state(result, name), state(result, name, "waymark-no-persona")) == ("different", "same")
    found = items(result)
    assert (found["tls"].layer, found["http2"].layer) == (2, 2)
    settings = [e for e in found["http2"].evidence if e["name"] == "http2.settings"]
    assert [(e["path"], e["control_value"], e["arm_value"]) for e in settings] == [("[4]", "6291456", "65535")]
    order = [e for e in found["http2"].evidence if e["kind"] == "order"]
    assert [e["subject"] for e in order] == [":path"]
    assert not rnd._uncollected(result)[0]


def test_network_on_one_side_only(tmp_path):
    result = run(tmp_path, change=lambda who, v, s: with_network(who, v, s) if who == "chrome" else None)
    assert state(result, "tls.ja4") == "one_sided"
    assert all(i.layer == 3 for i in arm(result)["items"] if i.id in ("tls", "http2"))
    assert t("round.half", names=t("list").join(rnd._uncollected(result)[1])) in rnd.render(result).split("---")[0]


def test_network_in_too_few_visits(tmp_path):
    result = run(tmp_path, change=lambda who, v, s: with_network(who, v, s) if v.sid[-1] in "012" else None)
    assert state(result, "tls.ja4") == "few_same"
    assert t("state.missing") not in [x for x in rnd.render(result).splitlines() if "`tls.ja4`" in x][0]


def test_shuffled_extensions_against_a_fixed_order(tmp_path):
    names = [f"{n:04x}" for n in range(12)]

    def change(who, visit, session):
        order = list(names)
        if who == "chrome":
            visit.rng.shuffle(order)
        visit.row("tls", "tls.extensions", order, connection=visit.sid)
    result = run(tmp_path, change=change)
    assert state(result, "tls.extensions") == "different"


def test_no_events_is_said(tmp_path):
    result = run(tmp_path, change=lambda who, v, s: v.events.clear())
    assert t("round.events") in rnd.render(result).split("---")[0]
    assert "drag" not in items(result)


# ---- the text ----

def test_report_form(tmp_path):
    text = rnd.render(run(tmp_path))
    assert t("round.synthetic") in text.split(t("round.summary"))[0]
    assert max(line.count("|") - 1 for line in text.splitlines() if line.startswith("|")) <= 3
    heads = [text.index(t("round." + h)) for h in ("summary", "first", "second", "third", "network")]
    assert heads == sorted(heads)
    opening = text.split("---")[0]
    assert "waymark " + rnd.times(6, 6) in opening and "|" not in opening
    assert t("finding.advice", advice=t("header.advice")) in opening
    for name in ("headers.order", "pointer_", "Wilson", "leaks.json"):
        assert name not in opening
    # Every n/m in the technical part comes with its interval.
    for line in text.split("---", 1)[1].splitlines():
        if not line.startswith("|"):
            for match in re.finditer(r"\b(\d+)/(\d+)", line):
                assert line[match.start():].startswith(rnd.ratio(*map(int, match.groups()))), line


def test_real_data_carries_no_sample_banner(tmp_path):
    result = run(tmp_path, change=lambda who, v, s: s["actor"]["config"].pop("synthetic"))
    assert t("round.synthetic") not in rnd.render(result)


def test_other_control_is_not_called_chrome(tmp_path):
    def change(who, v, s):
        s["actor"]["tool"] = "other" if who == "chrome" else s["actor"]["tool"]
    result = rnd.analyse(rnd._load(sample.build(tmp_path / "x", change=change)), "chrome")
    assert t("control.chrome") not in rnd.render(result)


def test_catalog_names_all_have_words():
    catalog = Path(__file__).resolve().parents[2] / "arena" / "catalog" / "catalog.mjs"
    if not catalog.exists():
        pytest.skip("arena/ is not beside analyzer/")
    text = catalog.read_text(encoding="utf-8").split("export const FINGERPRINTS")[1].split("export const")[0]
    names = {n for head in re.findall(r"^\s*f\((\[[^\]]*\]|'[^']*')", text, re.M) for n in re.findall(r"'([^']+)'", head)}
    assert len(names) > 100
    assert [n for n in sorted(names) if topic_of(n.replace("*", "x")).id.startswith("other:")] == []
    for name in rnd.NETWORK + rnd.EDGE:
        assert name in names


# ---- entry points ----

def test_compare_has_the_form_loop_py_uses(tmp_path):
    folder = sample.build(tmp_path / "r_1")
    text, tells = rnd.compare(folder, "chrome")
    assert text.startswith(t("round.title", suffix=t("round.suffix", title="r_1")))
    assert set(tells) == {"waymark", "waymark-no-persona"} and tells["waymark"][HEADER] == 6
    json.dumps(tells)


def test_command_line(tmp_path, capsys):
    folder = sample.build(tmp_path / "r_1")
    before = {p.name: p.read_bytes() for p in folder.iterdir()}
    assert cli(["round", str(folder), "--out", str(tmp_path / "o")]) == 0
    saved = json.loads((tmp_path / "o" / "leaks.json").read_text(encoding="utf-8"))
    assert {i["id"] for a in saved["arms"] for i in a["items"]} >= {HEADER, "drag"}
    assert saved["synthetic"] is True or saved["synthetic"]
    assert {p.name: p.read_bytes() for p in folder.iterdir()} == before
    assert cli(["round", str(folder), "--min-visits", "3"]) == 2
    assert cli(["round", str(folder), "--control", "nobody"]) == 2
    assert cli(["round", str(tmp_path / "nothing")]) == 2
    assert t("error", message="").strip() in capsys.readouterr().err


# ---- numbers ----

def test_wilson():
    assert wilson(6, 6) == pytest.approx([0.6097, 1.0], abs=1e-3)
    assert wilson(0, 6) == pytest.approx([0.0, 0.3903], abs=1e-3)
    assert wilson(0, 0) == [0.0, 1.0]
    assert not apart(3, 3, 0, 3) and apart(5, 5, 0, 5)


def test_separation():
    assert separation([1, 2, 3], [3, 4, 5]) is None
    assert separation([719, 700, 740], [4852, 4800, 4900])["clear"]
    assert not separation([1.0, 2.0, 3.0], [3.1, 4.0, 5.0])["clear"]      # apart, but hardly
    assert not separation([100, 100.1], [105, 105.1])["clear"]            # apart, but too small to matter


# ---- which side is the tell ----

def test_arm_cleaner_than_a_scripted_control_is_not_reported_as_leaking(tmp_path):
    change = for_arms(["waymark"], lambda v, s: edit(v, "navigator.webdriver", False))
    found = items(run(tmp_path, change=change))["webdriver"]
    assert (found.layer, found.reason) == (3, "control_tell")


def test_arm_admitting_automation_is_still_a_leak(tmp_path):
    change = for_arms(["chrome"], lambda v, s: edit(v, "navigator.webdriver", False))
    found = items(run(tmp_path, change=change))["fp_webdriver_true"]
    assert (found.layer, found.k, found.control_k) == (1, 6, 0)
