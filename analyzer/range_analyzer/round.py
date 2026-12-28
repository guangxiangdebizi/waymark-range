"""One round of the range: every arm against the ordinary Chrome of the same round, written for the owner.

    python -m range_analyzer round out/r_name [--control chrome]

reads sessions.jsonl, fingerprints.jsonl and events.jsonl in the folder and writes leaks.md and leaks.json beside them.
`compare(folder, control)` returns the same two things that loop.py's own compare() returns, so it can take its place.

Findings come in three layers:
  1. a rule says it is wrong, the arm breaks the rule and the control never does;
  2. no rule knows it, but the control always shows one thing and the arm always another (contrast.py);
  3. nothing can be concluded yet, and why: too few visits, a control that shows it too, a reading only one side has.
"""

from __future__ import annotations

import json
import re
import sys
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

from . import behavior, fingerprint, rules
from .polarity import control_tells
from .contrast import (DEVICE, MIN_VISITS, MISSING, Comparison, Difference, apart, beyond, but_for_a_few,
                       classify, read_visit, separation, wilson)
from .i18n import Parser, error_text, t, visit_note
from .report import feature_text, cell
from .schema import ContractError, Dataset, Session, load_dataset
from .signals import SignalMap, SignalView
from .wording import Topic, amount, behaviour_topic, place, rule_topic, topic_of, RULE_TOPICS

# Names as in arena/catalog/catalog.mjs.
NETWORK = [
    "tls.ja4", "tls.ciphers", "tls.extensions", "tls.groups", "tls.signature_algorithms", "tls.alpn",
    "http2.fingerprint", "http2.settings", "http2.window_update", "http2.priority_frames",
    "http2.pseudo_header_order", "headers.order",
]
EDGE = ["tls.edge.ciphers", "tls.edge.curves"]
LEADING = {"tls.ja4", "http2.fingerprint", "headers.user-agent"}
# One per connection, whatever the page or thread that made it.
PLACELESS = re.compile(r"http2\.|http\.version|ip\.")
RAW_NETWORK = ("tls.ja4", "http2.settings", "http2.pseudo_header_order")
REASONS = ['few', 'dirty', 'control', 'unstable', 'control_tell', 'one_sided', 'close', 'engine']


def arm_of(session: Session) -> str:
    return str(session.config.get("arm") or ("human" if not session.is_agent else session.tool))


def ratio(k: int, n: int) -> str:
    """k/n with its interval; never without it."""
    if n == 0:
        return t("no_data")
    low, high = wilson(k, n)
    return t("ratio", k=k, n=n, low=low * 100, high=high * 100)


def times(k: int, n: int) -> str:
    return t("times", n=n, k=k)


@dataclass
class Item:
    """One thing the owner should know about, with everything measured that belongs to it."""

    id: str
    layer: int
    topic: Topic
    k: int
    n: int
    control_k: int
    control_n: int
    reason: str = ""
    behaviour: bool = False
    detail: str = ""
    evidence: list[dict[str, Any]] = field(default_factory=list)
    places: list[str] = field(default_factory=list)

    def as_dict(self) -> dict[str, Any]:
        return {"id": self.id, "layer": self.layer, "title": self.topic.title, "meaning": self.topic.meaning,
                "advice": self.topic.advice, "k": self.k, "n": self.n, "interval": wilson(self.k, self.n),
                "control_k": self.control_k, "control_n": self.control_n,
                "control_interval": wilson(self.control_k, self.control_n), "reason": self.reason,
                "behaviour": self.behaviour, "detail": self.detail, "places": self.places, "evidence": self.evidence}


def expected_parts(session: Session) -> set[str]:
    """Parts of the device this arm is configured to change. An arm that says it leaves a part alone must match there."""
    if session.tool != "waymark" or session.config.get("persona", True) is False:
        return set()
    return set(DEVICE) - ({"gpu"} if session.config.get("gpu") == "host" else set())


def major(session: Session, names: SignalMap) -> int | None:
    view = SignalView(session.fingerprints, names)
    return fingerprint.chrome_major(view.get("http", "user_agent") or view.get("js", "user_agent"))


def conditions(control: list[Session], arm: list[Session]) -> list[str]:
    """What makes the two groups incomparable, apart from the thing under test."""
    problems = []

    def differs(text, get):
        a, b = {get(s) for s in control}, {get(s) for s in arm}
        if a != b:
            problems.append(t("conditions", text=text, control=t("list").join(sorted(map(str, a))), arm=t("list").join(sorted(map(str, b)))))

    differs(t("condition.run"), lambda s: s.run_id)
    differs(t("condition.device"), lambda s: s.device_class)
    if all(s.config.get("machine_id") for s in control + arm):
        differs(t("condition.machine"), lambda s: s.config["machine_id"])
    for label, group in ((t("condition.control"), control), (t("condition.arm"), arm)):
        kinds = {json.dumps(s.factors, sort_keys=True, ensure_ascii=False) for s in group}
        if len(kinds) > 1:
            problems.append(t("condition.mixed", label=label, count=len(kinds)))
    return problems


def _place_of(d: Difference) -> str:
    """Where it shows, in plain words; nothing for what belongs to the connection or to the whole visit."""
    if d.source in ("event", "tls") or PLACELESS.match(d.name) or d.subject.startswith(":"):
        return ""
    return place(d.context, d.where)


def _evidence(d: Difference) -> dict[str, Any]:
    return {**d.as_dict(), "place": _place_of(d), "reading": d.full_name}


def _detail(d: Difference) -> str:
    if d.kind == "order":
        return t("detail.order", control=d.control_value, arm=d.arm_value)
    if d.kind == "member":
        return t("detail.member",
                 control=t("no") if d.control.raw == MISSING else t("yes"),
                 subject=d.subject,
                 arm=t("no") if d.arm.raw == MISSING else t("yes"))
    return t("detail.value", control=d.control_value, arm=d.arm_value)


def _join_headers(items: dict[str, Item]) -> None:
    """Several headers out of place in the very same requests have one cause: one finding."""
    alike: dict[tuple, list[Item]] = defaultdict(list)
    for item in items.values():
        if item.id.startswith("header_order:"):
            alike[(item.layer, item.reason, tuple(sorted(item.places)))].append(item)
    for group in alike.values():
        if len(group) < 2:
            continue
        first, names = group[0], [i.id.split(":", 1)[1] for i in group]
        for item in group:
            del items[item.id]
        first.id = "header_order:" + "+".join(sorted(names))
        extra = t("headers.many", count=len(names)) if len(names) > 5 else t("headers.few")
        headers = t("list").join(f"`{n}`" for n in names[:5])
        first.topic = first.topic._replace(id=first.id, title=t("headers.order", names=headers, extra=extra))
        first.detail = t("clauses").join(f"`{n}` {i.detail}" for n, i in zip(names, group))
        first.evidence = [e for i in group for e in i.evidence]
        items[first.id] = first


def analyse_arm(name: str, control: list[Session], arm: list[Session], names: SignalMap, minimum: int) -> dict[str, Any]:
    visits_c, visits_a = [read_visit(s) for s in control], [read_visit(s) for s in arm]
    compared = Comparison(visits_c, visits_a, minimum)
    versions = [sorted({m for m in (major(s, names) for s in group) if m}) for group in (control, arm)]
    versions_differ = bool(versions[0] and versions[1] and versions[0] != versions[1])
    parts = set.intersection(*(expected_parts(s) for s in arm))
    classify(compared.differences, parts, versions_differ)
    dirty = conditions(control, arm)

    features = [[{**fingerprint.extract(s, names), **behavior.extract(s)} for s in group] for group in (control, arm)]
    items: dict[str, Item] = {}
    unchecked = []

    # Layer 1: rules.
    for rule in rules.RULES:
        fired = [[o for o in (rule.fires(f.get(rule.feature)) for f in group) if o is not None] for group in features]
        (kc, nc), (ka, na) = ((sum(f), len(f)) for f in fired)
        if na == 0:
            unchecked.append(rule.text)
        if ka == 0:
            continue
        item = Item(rule.name, 1, rule_topic(rule.name, rule.text), ka, na, kc, nc, detail=t("detail.rule", rule=rule.text),
                    behaviour=not rule.name.startswith("fp_"))
        if nc == 0:
            item.layer, item.reason = 3, "one_sided"
        elif kc:
            item.layer, item.reason = 3, "control"
        elif min(na, nc) < minimum:
            item.layer, item.reason = 3, "few"
        elif not apart(ka, na, kc, nc):
            item.layer, item.reason = 3, "unstable"
        items[rule.name] = item
    spoken = {t: r for r, i in items.items() if i.layer == 1 for t in RULE_TOPICS.get(r, ())}

    def put(topic: Topic, layer: int, reason: str, k, n, kc, nc, detail, evidence, where="", behaviour=False):
        owner = spoken.get(topic.id)
        if owner:
            items[owner].evidence.append(evidence)
            if where and where not in items[owner].places:
                items[owner].places.append(where)
            return
        old = items.get(topic.id)
        if old and old.layer <= layer and not (old.layer == layer and n > old.n):
            old.evidence.append(evidence)
        else:
            new = Item(topic.id, layer, topic, k, n, kc, nc, reason, behaviour, detail, [evidence])
            if old:
                new.evidence += old.evidence
                if old.layer == layer:
                    new.places = old.places
            items[topic.id] = old = new
        # A place belongs to the finding only if the finding is as firm there.
        if where and items[topic.id].layer == layer and where not in items[topic.id].places:
            items[topic.id].places.append(where)

    # Layer 2: anything stable that no rule knows. The reading that says most about a topic goes first and leads it.
    set_aside: dict[str, set[str]] = defaultdict(set)
    for d in sorted(compared.differences, key=lambda d: d.name not in LEADING):
        if d.group in ("device", "ambient", "version"):
            set_aside[d.group].add(d.full_name)
            continue
        reason = "control_tell" if control_tells(d.full_name, d.control.raw, d.arm.raw) else \
            "engine" if d.group == "engine" else "dirty" if dirty and d.status == "stable" else \
            "" if d.status == "stable" else d.status
        topic = topic_of(d.name, d.path, d.kind, d.subject)
        put(topic, 3 if reason else 2, reason, d.k, d.n, d.control_k, d.control_n, _detail(d), _evidence(d),
            _place_of(d))
    feature_names = feature_text()
    for feature in features[0][0]:
        if feature.startswith("fp_"):
            continue
        c, a = ([f[feature] for f in group if f.get(feature) is not None] for group in features)
        if not c or not a:
            continue
        whole = separation(c, a)
        found = whole or but_for_a_few(c, a)
        if not found:
            continue
        above = bool(np.median(a) > np.median(c))
        k, kc = beyond(a, found["threshold"], above), beyond(c, found["threshold"], above)
        reason = "few" if min(len(a), len(c)) < minimum else "unstable" if not whole else "close" if not found["clear"] else "dirty" if dirty else ""
        text = (t("detail.range",
                  feature=feature_names.get(feature, feature),
                  control=amount(feature, float(np.median(c))),
                  cmin=amount(feature, min(c)),
                  cmax=amount(feature, max(c)),
                  arm=amount(feature, float(np.median(a))),
                  amin=amount(feature, min(a)),
                  amax=amount(feature, max(a))))
        put(behaviour_topic(feature), 3 if reason else 2, reason, k, len(a), kc, len(c), text,
            {"reading": feature, "kind": "range", "control_value": float(np.median(c)), "arm_value": float(np.median(a)),
             "control_all": c, "arm_all": a, "k": k, "n": len(a), "control_k": kc, "control_n": len(c), "text": text,
             "status": reason or "stable"}, behaviour=True)

    _join_headers(items)
    volatile = {n for n in compared.volatile if not any(n == d.name for d in compared.differences)}
    return {
        "arm": name, "visits": len(arm), "control_visits": len(control), "dirty": dirty,
        "versions": {"control": versions[0], "arm": versions[1], "differ": versions_differ},
        "items": sorted(items.values(), key=lambda i: (i.layer, i.behaviour, -i.k / max(i.n, 1), i.id)),
        "network": network(visits_c, visits_a, compared, minimum), "unchecked_rules": unchecked,
        "set_aside": {**{k: sorted(v) for k, v in set_aside.items()}, "volatile": sorted(volatile)},
        "expected_parts": sorted(parts), "persona_assumed": any("persona" not in s.config for s in arm) and bool(parts),
        "same": compared.same, "with_events": [sum(bool(s.events) for s in group) for group in (control, arm)],
    }


def network(control, arm, compared: Comparison, minimum: int) -> list[dict[str, Any]]:
    """The state of every network fingerprint. Not collected is a state of its own, never 'the same'."""
    def count(visits, name):
        return sum(any(key[1] == name for key in visit) for visit in visits)
    rows = []
    for name in NETWORK + [e for e in EDGE if count(control, e) or count(arm, e)]:
        nc, na = count(control, name), count(arm, name)
        found = [d for d in compared.differences if d.name == name and d.status != "one_sided"]
        if not nc and not na:
            state = "missing"
        elif not nc or not na:
            state = "one_sided"
        elif min(nc, na) < minimum:
            state = "few_different" if found else "few_same"
        elif any(d.status == "stable" for d in found):
            state = "different"
        elif found:
            state = "unstable"
        elif name in compared.volatile:
            state = "volatile"
        else:
            state = "same"
        rows.append({"name": name, "label": t("network." + name), "state": state, "control_n": nc, "arm_n": na,
                     "control_visits": len(control), "arm_visits": len(arm)})
    return rows


def analyse(data: Dataset, control: str | None = None, minimum: int = MIN_VISITS) -> dict[str, Any]:
    groups: dict[str, list[Session]] = defaultdict(list)
    for session in data.sessions:
        groups[arm_of(session)].append(session)
    if control is None:
        found = sorted({arm_of(s) for s in data.sessions if s.is_agent and s.tool == "plain-chrome-cdp"})
        if len(found) != 1:
            raise ContractError(t("bad.unknown", arms=t("list").join(sorted(groups))))
        control = found[0]
    if control not in groups:
        raise ContractError(t("bad.control", control=control, arms=t("list").join(sorted(groups))))
    names = SignalMap()
    people = [n for n, g in groups.items() if n != control and not all(s.is_agent for s in g)]
    arms = [analyse_arm(n, groups[control], groups[n], names, minimum)
            for n in sorted(groups) if n != control and n not in people]
    return {"control": control, "control_is_chrome": all(s.tool.startswith("plain-chrome") for s in groups[control]),
            "control_visits": len(groups[control]), "minimum": minimum, "synthetic": data.synthetic,
            "quality": data.quality, "people": {n: len(groups[n]) for n in people}, "arms": arms}


# ---- writing ----

def _joined(names: list[str], limit: int = 40) -> str:
    shown = t("list").join(f"`{cell(n)}`" for n in names[:limit])
    return shown + (t("items.more", count=len(names)) if len(names) > limit else "")


def _merge(r: dict[str, Any], layer: int) -> list[tuple[Item, list[tuple[str, Item]]]]:
    """The same finding in several arms is one entry for the reader."""
    found: dict[str, list[tuple[str, Item]]] = defaultdict(list)
    for arm in r["arms"]:
        for item in arm["items"]:
            if item.layer == layer:
                found[item.id].append((arm["arm"], item))
    order = sorted(found.values(), key=lambda v: (v[0][1].behaviour, -len(v), v[0][1].id))
    return [(v[0][1], v) for v in order]


def _where(item: Item) -> str:
    if not item.places:
        return ""
    return t("finding.where", places=t("list").join(item.places[:4]),
             extra=t("more.places") if len(item.places) > 4 else "")


def _opening(r: dict[str, Any]) -> list[str]:
    n, minimum = r["control_visits"], r["minimum"]
    out = [t("round.summary"), ""]
    leaks = _merge(r, 1) + _merge(r, 2)
    leaks.sort(key=lambda v: (v[0].behaviour, v[0].layer))
    short = [a for a in r["arms"] if min(a["visits"], n) < minimum]
    if not r["arms"]:
        return out + [t("round.only"), ""]
    for a in r["arms"]:
        sure = [i for i in a["items"] if i.layer < 3]
        hands = sum(i.behaviour for i in sure)
        open_ = sum(i.layer == 3 for i in a["items"])
        if a in short:
            line = t("round.short", arm=a['arm'], visits=a['visits'], control=n, minimum=minimum, open=open_)
        elif a["dirty"] and not sure:
            line = t("round.dirty", arm=a['arm'], open=open_)
        elif sure:
            line = t("round.found", arm=a['arm'], count=len(sure)) + (t("round.hands", count=hands) if hands else "") \
                + (t("round.extra", count=open_) if open_ else "")
        else:
            line = t("round.clean", arm=a['arm']) + (t("round.open", count=open_) if open_ else "") + t("round.excluded")
        out.append(f"- {line}")
    out.append("")
    for number, (item, arms) in enumerate(leaks, 1):
        counts = t("clauses").join(f"{name} {times(i.k, i.n)}" for name, i in arms)
        text = [t("finding.summary", number=number, title=item.topic.title, meaning=item.topic.meaning, where=_where(item))]
        if item.behaviour and item.detail and item.topic.id != "rule":
            text.append(t("finding.detail", detail=item.detail))
        text += [t("finding.counts", counts=counts, control=times(item.control_k, item.control_n)), t("finding.advice", advice=item.topic.advice)]
        out += ["  \n".join(text), ""]
    if leaks and any(i.behaviour for i, _ in leaks):
        out += [t("round.script"), ""]
    if leaks:
        item = min((i for _, arms in leaks for _, i in arms), key=lambda i: i.n)
        out += [t("round.interval", times=times(item.k, item.n), low=wilson(item.k, item.n)[0] * 100), ""]
    missing, half = _uncollected(r)
    if missing:
        out += [t("round.missing", names=t("list").join(missing)), ""]
    if half:
        out += [t("round.half", names=t("list").join(half)), ""]
    for a in r["arms"]:
        if a["versions"]["differ"]:
            v = a["versions"]
            out += [t("round.versions",
                      arm=a['arm'],
                      version=t("list").join(map(str, v['arm'])),
                      control=t("list").join(map(str, v['control']))), ""]
    if leaks and not short:
        out += [t("round.repeat", minimum=minimum), ""]
    if short:
        out += [t("round.next", minimum=minimum + 1), ""]
    return out


def _uncollected(r: dict[str, Any]) -> tuple[list[str], list[str]]:
    """What no arm or only one side has: (nobody, one side)."""
    states: dict[str, set[str]] = defaultdict(set)
    for a in r["arms"]:
        for row in a["network"]:
            states[row["name"]].add(row["state"])
    labels = {"tls.ja4": t("round.ja4"), "http2.settings": t("network.http2.settings"), "http2.pseudo_header_order": t("network.http2.pseudo_header_order")}
    missing = [labels[n] for n in RAW_NETWORK if states[n] == {"missing"}]
    half = [labels[n] for n in RAW_NETWORK if states[n] != {"missing"} and states[n] & {"missing", "one_sided"}]
    if r["arms"]:
        counts = [a["with_events"] for a in r["arms"]]
        if not any(map(any, counts)):
            missing.append(t("round.events"))
        elif not all(map(all, counts)):
            half.append(t("round.events"))
    return missing, half


def _layer(r: dict[str, Any], layer: int) -> list[str]:
    out = []
    for item, arms in _merge(r, layer):
        out += [f"### {item.topic.title}", ""]
        for name, i in arms:
            out.append(t("layer.rates", name=name, arm=ratio(i.k, i.n), control=ratio(i.control_k, i.control_n)))
        out.append(t("layer.detail", detail=item.detail))
        if item.places:
            out.append(t("layer.places", places=t("list").join(item.places)))
        lines = [_line(e) for e in item.evidence if e.get("status") == "stable"]
        lines = [text for text in dict.fromkeys(lines) if text]
        out += [t("layer.record", record=lines[0])] if len(lines) == 1 else \
            [t("layer.records"), *(f"  - {t}" for t in lines[:8]), *([t("layer.more", count=len(lines) - 8)] if len(lines) > 8 else [])] if lines else []
        out.append("")
    return out or [t("empty"), ""]


def _line(e: dict[str, Any]) -> str:
    if "text" in e:
        return e["text"]
    value = lambda v: v if e["kind"] == "order" else f"`{str(v).replace('`', chr(39))}`"  # noqa: E731
    subject = t("line.subject", subject=e['subject']) if e["kind"] in ("order", "member") else ""
    where = t("line.where", place=e['place']) if e["place"] else ""
    return t("line.evidence",
             reading=e['reading'],
             subject=subject,
             where=where,
             control=value(e['control_value']),
             arm=value(e['arm_value']))


def _unsettled(r: dict[str, Any]) -> list[str]:
    by_reason: dict[str, list[str]] = defaultdict(list)
    for item, arms in _merge(r, 3):
        for reason in dict.fromkeys(i.reason for _, i in arms):
            mine = [(n, i) for n, i in arms if i.reason == reason]
            counts = t("clauses").join(t("unsettled.rates", name=n, arm=ratio(i.k, i.n), control=ratio(i.control_k, i.control_n)) for n, i in mine)
            what = mine[0][1]
            detail = t("unsettled.detail", detail=what.detail) if what.detail and what.topic.id != "rule" else ""
            by_reason[reason].append(t("unsettled.item", title=item.topic.title, counts=counts, detail=detail, where=_where(what)))
    out = []
    for a in r["arms"]:
        for problem in a["dirty"]:
            out.append(t("unsettled.dirty", arm=a['arm'], problem=problem))
    out += [""] if out else []
    for reason in REASONS:
        title = t("reason." + reason)
        if by_reason[reason]:
            lines = by_reason[reason]
            out += [f"### {title}", "", *lines[:30], *([t("unsettled.more", count=len(lines) - 30)] if len(lines) > 30 else []), ""]
    return out or [t("empty"), ""]


def render(r: dict[str, Any], title: str = "") -> str:
    suffix = t("round.suffix", title=title) if title else ""
    out = [t("round.title", suffix=suffix), "", *visit_note(r["quality"])]
    if r["synthetic"]:
        out += [t("round.synthetic"), ""]
    out += _opening(r)
    out += ["---", "", t("round.technical"), "",
            t("round.first"), "", t("round.first_note"), "", *_layer(r, 1),
            t("round.second"), "", t("round.second_note"), "", *_layer(r, 2),
            t("round.third"), "", *_unsettled(r)]
    out += [t("round.network"), ""]
    for a in r["arms"]:
        out += [f"### {a['arm']}", "", t("network.table"), "|---|---|---|"]
        out += [t("network.row",
                  label=row['label'],
                  name=row['name'],
                  state=t("state." + row["state"]),
                  control=row['control_n'],
                  cn=row['control_visits'],
                  arm=row['arm_n'],
                  an=row['arm_visits']) for row in a["network"]]
        out.append("")
        if all(row["state"] == "missing" for row in a["network"] if row["name"] in RAW_NETWORK):
            behind = any(row["name"].startswith("tls.edge.") for row in a["network"])
            out += [t("network.missing") + (t("network.nginx") if behind else t("stop"))
                    + t("network.direct"), ""]
    out += [t("round.aside"), ""]
    for a in r["arms"]:
        s = a["set_aside"]
        out += [f"### {a['arm']}", ""]
        if a["expected_parts"]:
            parts = t("list").join(t("part." + p) for p in a["expected_parts"])
            out.append(t("aside.device", parts=parts, names=_joined(s.get('device', [])) or t("unchanged")) + (t("aside.assumed") if a["persona_assumed"] else ""))
        else:
            out.append(t("aside.none"))
        out.append(t("aside.ambient", names=_joined(s.get('ambient', [])) or t("unchanged")))
        out.append(t("aside.volatile", names=_joined(s['volatile']) or t("absent")))
        if s.get("version"):
            out.append(t("aside.version", names=_joined(s['version'])))
        if a["unchecked_rules"]:
            out.append(t("aside.unchecked", names=t("clauses").join(a['unchecked_rules'])))
        out.append("")
    q = r["quality"]
    out += [t("round.method"), "",
            t("method.minimum", minimum=r['minimum']),
            t("method.numeric"),
            t("method.context"),
            t("method.data",
              visits=q['sessions'],
              rejected=q['rejected_rows'] or t("absent"),
              fingerprints=q['sessions_without_fingerprints'],
              events=q['sessions_without_events'])]
    if r["people"]:
        people = t("list").join(t("people.count", name=n, count=k) for n, k in r["people"].items())
        out.append(t("method.people", people=people))
    text = "\n".join(out) + "\n"
    # The wording is made for the usual control. With another one it must not claim to be Chrome.
    return text if r["control_is_chrome"] else text.replace(t("control.chrome"), t("control.other", name=r['control']))


def to_json(r: dict[str, Any]) -> dict[str, Any]:
    quality = {k: v for k, v in r["quality"].items() if k not in ("visit_languages", "visit_lang_changed")}
    return {**r, "quality": quality, "arms": [{**a, "items": [i.as_dict() for i in a["items"]]} for a in r["arms"]]}


def tells(r: dict[str, Any]) -> dict[str, dict[str, int]]:
    """arm -> finding -> visits, for a later round to compare with. Only what the report calls a leak."""
    return {a["arm"]: {i.id.removeprefix("fp_"): i.k for i in a["items"] if i.layer < 3} for a in r["arms"]}


def _load(folder: Path) -> Dataset:
    return load_dataset(*(folder / f"{n}.jsonl" for n in ("sessions", "fingerprints", "events")))


def compare(folder: str | Path, control: str | None = None) -> tuple[str, dict]:
    """Takes the place of compare() in loop.py: the report as text, and the findings by arm."""
    folder = Path(folder)
    result = analyse(_load(folder), control)
    return render(result, folder.name), tells(result)


def main(argv: list[str] | None = None) -> int:
    p = Parser(prog="range_analyzer round", description=t("help.round"))
    p.add_argument("folder", type=Path, help=t("help.folder"))
    p.add_argument("--control", help=t("help.control"))
    p.add_argument("--out", type=Path, help=t("help.destination"))
    p.add_argument("--min-visits", type=int, default=MIN_VISITS, help=t("help.min", minimum=MIN_VISITS))
    o = p.parse_args(argv)
    if o.min_visits < MIN_VISITS:
        print(t("bad.min", minimum=MIN_VISITS), file=sys.stderr)
        return 2
    try:
        result = analyse(_load(o.folder), o.control, o.min_visits)
    except (ContractError, OSError) as error:
        print(t("error", message=error_text(error)), file=sys.stderr)
        return 2
    out = o.out or o.folder
    out.mkdir(parents=True, exist_ok=True)
    (out / "leaks.md").write_text(render(result, o.folder.resolve().name), encoding="utf-8")
    (out / "leaks.json").write_text(json.dumps(to_json(result), ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(tells(result), ensure_ascii=False), out / "leaks.md")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
