"""Find every value that is stable in the control arm and stably different in another arm.

Nothing here knows what a reading means. Each reading is compared separately for every request type and realm, because
a difference that exists only in worker requests disappears as soon as those rows are pooled with the page's own.

One visit is one trial. For every visit a reading is broken into atoms ("this value was seen", "a stands before b",
"x is in the list"), and an atom counts for the visit when it was seen at least once in it. So a visit may show several
values for one reading (three requests of one type) and the one that never occurs in the control is still found.
"""

from __future__ import annotations

import json
import math
import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from typing import Any, Iterable

import numpy as np

from .i18n import t

# With 5 visits a side, "always" and "never" have Wilson intervals well apart (57%-100% and 0%-43%) and the exact test
# gives p = 0.008. With 3 they overlap; with 4 they miss each other by two points and p is 0.03, too weak for a report
# that looks at hundreds of readings.
MIN_VISITS = 5
# Tags outside the space of canonical JSON values. Only format them for display.
MISSING, GROUP, LIST = "\0missing", "\0group", "\0list"
OVERALL_ORDER = "\0overall"
TRUNCATED, ERROR = "\0truncated", "\0error"
MAX_DEPTH = 5
# Beyond this the pairs of a list cost more than they tell; membership is still compared.
MAX_ORDERED = 120

# Readings that describe the moment, the connection or the window rather than the browser.
AMBIENT = re.compile(
    r"rtt|downlink|\bect\b|navigator\.connection|navigation_timing|frame_rhythm|clock_step|storage\.estimate"
    r"|performance\.memory|timer_clamp|visualViewport|viewport-width|window\.size|layout\.rects|battery|date_text"
    r"|content-length|audio\.context\.(outputLatency|state)"
    r"|^tls\.(timing|hello_reads|hello_length|hello_records|resumption|edge\.resumed|edge\.rtt_ms)"
    r"|^tls\.negotiated\.resumed|^ip\."
    # The route decides the hop count; Chromium shuffles these QUIC parts and sizes on purpose.
    r"|^tcp\.ttl|^quic\.(initial|frames|hello_length|transport_parameter_order)"
    # Whole messages with their random parts; what they say stands beside them under names of its own. And what an earlier
    # visit has left, which depends on who came before.
    r"|_raw$|\.raw$|^tcp\.port_range|^marks\.found")
# What a device setting is meant to change. Kept apart by part, because one arm may leave a part at the real value.
DEVICE = {
    "gpu": re.compile(r"^(webgl2?\.|webgpu\.)"),
    "screen": re.compile(r"^(screen\.|window\.devicePixelRatio|media\.queries|headers\.(sec-ch-)?dpr$)"),
    "hardware": re.compile(
        r"^(navigator\.(hardwareConcurrency|deviceMemory)$|headers\.(sec-ch-)?device-memory$"
        r"|headers\.sec-ch-ua-(platform-version|arch|bitness|model|wow64|form-factors)$"
        r"|navigator\.userAgentData\.highEntropy\.(platformVersion|architecture|bitness|model|wow64|formFactors))"),
}
# Readings that carry the version of the browser in their text.
VERSIONED = re.compile(r"user-?agent|appVersion|sec-ch-ua(-full-version(-list)?)?$|userAgentData", re.I)
# Readings that change with the engine version even when nothing was altered.
ENGINE = re.compile(
    r"^(js\.(features|global_count|error_messages|error_stack|eval_length|math)|css\.|window\.(api_presence|vendor_flavors)"
    r"|navigator\.api_presence|lies\.(checked|navigator_prototype|wrong_receiver_messages))")
# Rows that exist only when something happened: no row means "did not happen", not "was not read".
OCCURRENCE = {"context.failed"}
# Fields of an event that name a kind of input, not a place, a time or an amount.
EVENT_FIELDS = ("button", "buttons", "detail", "pressure", "width", "height", "tiltX", "tiltY", "pointerType",
                "repeat", "ime", "location", "has_code", "has_key", "inputType", "deltaMode", "primary",
                "synthetic_touch", "has_focus")

Key = tuple[str, str, str, str]  # source, name, context, request type or realm


def wilson(k: int, n: int) -> list[float]:
    """95% interval of a proportion."""
    if n == 0:
        return [0.0, 1.0]
    z = 1.959964
    p, d = k / n, 1 + z * z / n
    middle = (p + z * z / (2 * n)) / d
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    # At 0 and n the bound is exact; rounding must not leave it a hair inside.
    return [0.0 if k == 0 else max(0.0, middle - half), 1.0 if k == n else min(1.0, middle + half)]


def apart(k1: int, n1: int, k2: int, n2: int) -> bool:
    """The two intervals do not overlap: strong enough to call the rates different."""
    a, b = wilson(k1, n1), wilson(k2, n2)
    return a[0] > b[1] or b[0] > a[1]


def canonical(value: Any) -> str:
    return json.dumps(value, sort_keys=True, ensure_ascii=False)


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _numbered(items: list[Any]) -> list[str]:
    """Names of a list; a repeated one (GREASE) gets a number so that order can still be told."""
    seen: Counter = Counter()
    out = []
    for item in items:
        text = item if isinstance(item, str) else canonical(item)
        seen[text] += 1
        out.append(text if seen[text] == 1 else f"{text}#{seen[text]}")
    return out


@dataclass
class Reading:
    """What one visit showed for one key."""

    values: dict[str, set[str]] = field(default_factory=lambda: defaultdict(set))   # path -> values
    members: dict[str, set[str]] = field(default_factory=lambda: defaultdict(set))  # path -> items of a list
    lists: dict[str, list[list[str]]] = field(default_factory=lambda: defaultdict(list))
    numbers: dict[str, list[float]] = field(default_factory=lambda: defaultdict(list))
    whole: set[str] = field(default_factory=set)
    shapes: dict[str, str] = field(default_factory=dict)  # path -> a container as it was read, for showing

    def add(self, value: Any) -> None:
        self.whole.add(canonical(value))
        self._walk("", value, 0)

    def _walk(self, path: str, value: Any, depth: int) -> None:
        if isinstance(value, dict) and value.get("truncated") is True and "sha256" in value:
            self.values[path].add(TRUNCATED + value["sha256"][:16])
            return
        if isinstance(value, dict) and set(value) == {"error", "message"}:
            self.values[path].add(ERROR + canonical([value["error"], value["message"]]))
            return
        if isinstance(value, dict) and depth < MAX_DEPTH:
            # The shape itself is a value, so "an object" against "an error" is one difference, not one per field.
            self.values[path].add(GROUP)
            self.shapes[path] = canonical(value)
            for name, part in value.items():
                self._walk(f"{path}.{name}" if path else str(name), part, depth + 1)
        elif isinstance(value, list) and depth < MAX_DEPTH and self._listed(path, value, depth):
            pass  # taken apart there
        else:
            self.values[path].add(canonical(value))
            if _is_number(value):
                self.numbers[path].append(float(value))

    def _listed(self, path: str, value: list[Any], depth: int) -> bool:
        heads = [v[0] for v in value if isinstance(v, list) and len(v) >= 2 and not isinstance(v[0], (list, dict))]
        if value and len(heads) == len(value) and len({canonical(h) for h in heads}) == len(heads):
            # [[id, value], ...] as in SETTINGS: compare each id by itself, and the order of the ids.
            for row in value:
                self._walk(f"{path}[{row[0]}]", row[1] if len(row) == 2 else row[1:], depth + 1)
            names = _numbered(heads)
        elif all(isinstance(v, str) for v in value):
            names = _numbered(value)
        else:
            return False
        self.values[path].add(LIST)
        self.shapes[path] = canonical(value)
        self.members[path].update(names)
        self.lists[path].append(names)
        return True


def read_visit(session) -> dict[Key, Reading]:
    """All readings of a visit, by source, name, context and request type or realm."""
    out: dict[Key, Reading] = defaultdict(Reading)
    for row in session.fingerprints:
        where = row.get("request") or row.get("realm") or ""
        out[(row["source"], row["name"], row.get("context") or "main", where)].add(row.get("value"))
    if session.events:
        kinds = out[("event", "event.types", "main", "")]
        kinds.add(sorted({e["type"] for e in session.events}))
        for event in session.events:
            data = event.get("data") or {}
            for name in EVENT_FIELDS:
                if name in data:
                    out[("event", f"event.{event['type']}.{name}", "main", "")].add(data[name])
    return out


@dataclass
class Difference:
    """One reading (or part of one) that differs between an arm and the control."""

    name: str
    path: str
    context: str
    where: str
    source: str
    kind: str            # value | member | order | range | only_control | only_arm
    k: int               # visits of the arm that show the difference
    n: int
    control_k: int       # visits of the control that show the same thing
    control_n: int
    control: Observation
    arm: Observation
    status: str = "stable"   # stable | few | unstable | one_sided | close
    subject: str = ""        # the header, list item or event type it is about
    group: str = "leak"      # leak | device | ambient | version | engine

    @property
    def full_name(self) -> str:
        return f"{self.name}.{self.path}" if self.path else self.name

    @property
    def control_value(self) -> str:
        return self.control.text

    @property
    def arm_value(self) -> str:
        return self.arm.text

    def as_dict(self) -> dict[str, Any]:
        return {"name": self.name, "path": self.path, "context": self.context, "where": self.where,
                "source": self.source, "kind": self.kind, "k": self.k, "n": self.n,
                "control_k": self.control_k, "control_n": self.control_n,
                "control_value": self.control_value, "arm_value": self.arm_value, "status": self.status,
                "subject": t("contrast.overall") if self.subject == OVERALL_ORDER else self.subject,
                "group": self.group, "interval": wilson(self.k, self.n),
                "control_interval": wilson(self.control_k, self.control_n)}


@dataclass(frozen=True)
class Observation:
    raw: str
    text: str


def _display(value: str) -> str:
    if value in (MISSING, GROUP, LIST):
        return t("contrast." + value[1:])
    if value.startswith(TRUNCATED):
        return canonical(t("contrast.truncated", digest=value[len(TRUNCATED):]))
    if value.startswith(ERROR):
        error, message = json.loads(value[len(ERROR):])
        return canonical(t("contrast.error", error=error, message=message))
    return value


def _show(values: Iterable[str], limit: int = 160) -> Observation:
    items = sorted(values)
    raw = items[0] if items else MISSING
    text = _display(raw)
    if len(items) > 1:
        text = t("contrast.more", value=text, count=len(items) - 1)
        raw += f"\0+{len(items) - 1}"  # one value and the same value among others are two observations
    return Observation(raw, text if len(text) <= limit else text[:limit] + "…")


def _range_value(values: list[float]) -> Observation:
    median = float(np.median(values))
    return Observation(str(median), t("contrast.range", median=median, low=min(values), high=max(values)))


def _status(n_control: int, n_arm: int, minimum: int) -> str:
    return "stable" if min(n_control, n_arm) >= minimum else "few"


def fisher(k1: int, n1: int, k2: int, n2: int) -> float:
    """Two-sided exact test of two proportions."""
    total, hits = n1 + n2, k1 + k2
    weights = {k: math.comb(n1, k) * math.comb(n2, hits - k)
               for k in range(max(0, hits - n2), min(n1, hits) + 1)}
    return sum(w for w in weights.values() if w <= weights[k1]) / math.comb(total, hits)


def compare_sets(control: list[set[str]], arm: list[set[str]]) -> dict[str, Any] | None:
    """The atoms that are always there on one side and never on the other; else the least stable hint of one."""
    seen_control = Counter(a for visit in control for a in visit)
    seen_arm = Counter(a for visit in arm for a in visit)
    new = {a for a, k in seen_arm.items() if k == len(arm) and a not in seen_control}
    gone = {a for a, k in seen_control.items() if k == len(control) and a not in seen_arm}
    if new or gone:
        return {"stable": True, "new": new, "gone": gone}
    best = None
    for atom in set(seen_control) | set(seen_arm):
        kc, ka = seen_control[atom], seen_arm[atom]
        p = fisher(kc, len(control), ka, len(arm))
        if p < 0.05 and (best is None or (p, atom) < (best["p"], best["atom"])):
            best = {"stable": False, "atom": atom, "p": p, "control_k": kc, "arm_k": ka}
    return best


def separation(control: list[float], arm: list[float]) -> dict[str, Any] | None:
    """Two groups of numbers without overlap.

    `clear` asks for more than that: the empty space between the groups is at least as wide as the wider group, and the
    middle values differ by a fifth or more. With 5 or 6 noisy visits a side, groups that merely do not overlap turn up
    by chance too often when many numbers are compared (see README).
    """
    low, high = (control, arm) if np.median(control) <= np.median(arm) else (arm, control)
    gap = min(high) - max(low)
    if gap <= 0:
        return None
    spread = max(max(low) - min(low), max(high) - min(high))
    middle = sorted((abs(float(np.median(low))), abs(float(np.median(high)))))
    return {"clear": gap >= spread and (middle[1] == 0 or (middle[1] - middle[0]) / middle[1] >= 0.2
                                        or np.sign(np.median(low)) != np.sign(np.median(high))),
            "threshold": (min(high) + max(low)) / 2}


def but_for_a_few(control: list[float], arm: list[float]) -> dict[str, Any] | None:
    """Clearly apart once the odd visits are left out, at most a fifth of one group: a difference that comes and goes."""
    def lone(values, others):
        odd = max(1, len(values) // 5)
        middle = np.median(others)
        return sorted(values, key=lambda v: -abs(v - middle))[:len(values) - odd]
    for c, a in ((control, lone(arm, control)), (lone(control, arm), arm)):
        if min(len(c), len(a)) >= 4:
            found = separation(c, a)
            if found and found["clear"]:
                return found
    return None


def beyond(values: list[float], threshold: float, above: bool) -> int:
    return sum(v > threshold if above else v < threshold for v in values)


def _moved(pairs: set[tuple[str, str]]) -> list[str]:
    """The fewest names whose move explains all swapped pairs (greedy)."""
    # A tie (two neighbours swapped) goes to the header that software overrides, not to the one the network stack writes.
    prefer = ("user-agent", "accept-language", "sec-ch-ua", "cookie", "referer", "origin")
    left, moved = set(pairs), []
    while left:
        count = Counter(name for pair in left for name in pair)
        name = min(count, key=lambda n: (-count[n], not n.lower().startswith(prefer), n))
        moved.append(name)
        left = {p for p in left if name not in p}
    return moved


def _orders(lists: list[list[str]]) -> set[tuple[str, str]]:
    out = set()
    for names in lists:
        if len(names) <= MAX_ORDERED:
            out.update((a, b) for i, a in enumerate(names) for b in names[i + 1:])
    return out


def _place(name: str, lists: list[list[str]], against: set[tuple[str, str]] | None = None) -> Observation:
    """'nth of m, after x' for a list that has the name, one with a swapped pair if there is one."""
    having = [names for names in lists if name in names]
    if against is not None:
        having = [names for names in having if _orders([names]) & against] or having
    if not having:
        return Observation(MISSING, _display(MISSING))
    names = Counter(map(tuple, having)).most_common(1)[0][0]
    at = names.index(name)
    text = t("contrast.position", at=at + 1, total=len(names))
    text += t("contrast.after", previous=names[at - 1]) if at else t("contrast.first")
    return Observation(str(at + 1), text)


class Comparison:
    """All differences between one arm and the control."""

    def __init__(self, control: list[dict[Key, Reading]], arm: list[dict[Key, Reading]], minimum: int = MIN_VISITS):
        self.minimum = minimum
        self.differences: list[Difference] = []
        self.volatile: set[str] = set()
        self.same = 0
        for key in sorted(set().union(*control, *arm)):
            c = [visit[key] for visit in control if key in visit]
            a = [visit[key] for visit in arm if key in visit]
            if not c or not a:
                self._one_sided(key, c, a, len(control), len(arm), control, arm)
            else:
                before = len(self.differences)
                self._key(key, c, a)
                if len(self.differences) == before:
                    self._quiet(key, c, a)

    def _add(self, key: Key, path: str, kind: str, k: int, n: int, kc: int, nc: int, vc: str | Observation, va: str | Observation,
             status: str, subject: str = "") -> None:
        if isinstance(vc, str):
            vc = Observation(vc, _display(vc))
        if isinstance(va, str):
            va = Observation(va, _display(va))
        self.differences.append(Difference(key[1], path, key[2], key[3], key[0], kind, k, n, kc, nc, vc, va, status,
                                           subject))

    def _one_sided(self, key: Key, c, a, n_control: int, n_arm: int, control, arm) -> None:
        source, name, context, where = key
        if name in OCCURRENCE:
            present = c or a
            value = _show(set().union(*(r.whole for r in present)))
            stable = len(present) == (n_control if c else n_arm)
            if not stable and fisher(len(c), n_control, len(a), n_arm) >= 0.05:
                return
            absent = Observation("never", t("contrast.never"))
            self._add(key, "", "value", len(a) if a else n_arm, n_arm, len(c) if a else n_control - len(c), n_control,
                      value if c else absent, value if a else absent,
                      _status(n_control, n_arm, self.minimum) if stable else "unstable")
            return
        if name.startswith("headers.") and name != "headers.order":
            order = (source, "headers.order", context, where)
            if any(order in v for v in control) and any(order in v for v in arm):
                return  # the request was made by both: headers.order already tells who sent the header
        if name.startswith("event."):
            return  # event.types already tells that this kind of event never came
        self._add(key, "", "only_arm" if a else "only_control", len(a), n_arm, len(c), n_control,
                  _show(set().union(*(r.whole for r in c))) if c else MISSING,
                  _show(set().union(*(r.whole for r in a))) if a else MISSING, "one_sided")

    def _key(self, key: Key, c: list[Reading], a: list[Reading]) -> None:
        nc, na = len(c), len(a)
        few = _status(nc, na, self.minimum)
        paths = sorted(set().union(*(r.values for r in c), *(r.values for r in a)))
        closed: list[str] = []  # paths whose shape differs: what is inside them would only repeat it
        for path in paths:
            if any(path != p and path.startswith((p + ".", p + "[")) or (p == "" and path) for p in closed):
                continue
            left = [r.values.get(path) or {MISSING} for r in c]
            right = [r.values.get(path) or {MISSING} for r in a]
            found = compare_sets(left, right)
            numbers = (all(r.numbers.get(path) for r in c) and all(r.numbers.get(path) for r in a))
            varies = len(set().union(*left)) > 1
            if numbers and varies and not (found and found["stable"] and found["gone"]):
                # Equal numbers mean little where the control itself changes from visit to visit: compare ranges.
                self._range(key, path, [float(np.median(r.numbers[path])) for r in c],
                            [float(np.median(r.numbers[path])) for r in a], few)
                continue
            if not found:
                continue
            if found["stable"]:
                shown = [{r.shapes[path] if v in (GROUP, LIST) else v for r in side for v in r.values.get(path, {MISSING})}
                         if {GROUP, LIST} & (found["gone"] | found["new"]) else None for side in (c, a)]
                self._add(key, path, "value", na, na, 0, nc, _show(shown[0] or found["gone"] or set().union(*left)),
                          _show(shown[1] or found["new"] or set().union(*right)), few)
                closed.append(path)
            else:
                self._add(key, path, "value", found["arm_k"], na, found["control_k"], nc, _show(set().union(*left)),
                          _show(set().union(*right)), "unstable" if few == "stable" else "few", _display(found["atom"])[:80])
        for path in sorted(set().union(*(r.members for r in c)) & set().union(*(r.members for r in a))):
            if not any(p == path or p == "" for p in closed):
                self._list(key, path, [r for r in c if path in r.members], [r for r in a if path in r.members])

    def _range(self, key: Key, path: str, c: list[float], a: list[float], few: str) -> None:
        whole = separation(c, a)
        found = whole or but_for_a_few(c, a)
        if not found:
            return
        above = bool(np.median(a) > np.median(c))
        self._add(key, path, "range", beyond(a, found["threshold"], above), len(a), beyond(c, found["threshold"], above), len(c),
                  _range_value(c), _range_value(a),
                  few if few == "few" else "unstable" if not whole else few if found["clear"] else "close")

    def _list(self, key: Key, path: str, c: list[Reading], a: list[Reading]) -> None:
        few = _status(len(c), len(a), self.minimum)
        found = compare_sets([r.members[path] for r in c], [r.members[path] for r in a])
        if found and found["stable"]:
            for item in sorted(found["new"]):
                self._add(key, path, "member", len(a), len(a), 0, len(c), MISSING, item, few, item)
            for item in sorted(found["gone"]):
                self._add(key, path, "member", len(a), len(a), 0, len(c), item, MISSING, few, item)
        elif found:
            self._add(key, path, "member", found["arm_k"], len(a), found["control_k"], len(c), found["atom"], found["atom"],
                      "unstable" if few == "stable" else "few", found["atom"])
        # Order: pairs that every visit of the arm shows the other way round at least once, and no visit of the control.
        orders_c, orders_a = [_orders(r.lists[path]) for r in c], [_orders(r.lists[path]) for r in a]
        every, never = set.intersection(*orders_a), set().union(*orders_c)
        both = {frozenset(p) for p in never}
        swapped = {p for p in every - never if frozenset(p) in both}
        lists_c = [names for r in c for names in r.lists[path]]
        lists_a = [names for r in a for names in r.lists[path]]
        for name in _moved(swapped):
            pairs = {p for p in swapped if name in p}
            # Only visits in which the control sent both names can say anything about their order.
            told = max(sum(1 for o in orders_c if (p[1], p[0]) in o) for p in pairs)
            self._add(key, path, "order", len(a), len(a), 0, told, _place(name, lists_c), _place(name, lists_a, pairs),
                      _status(told, len(a), self.minimum), name)
        if not swapped and not any((b, x) in never for x, b in never):
            # The control keeps one order. A pair the arm often, but not always, turns round is a hint.
            hits = {p: (sum(p in o for o in orders_a), sum((p[1], p[0]) in o for o in orders_c))
                    for p in set().union(*orders_a) - never if frozenset(p) in both}
            hits = {p: v for p, v in hits.items() if fisher(v[0], len(a), 0, v[1]) < 0.05}
            for name in _moved(set(hits)):
                k, told = max(v for p, v in hits.items() if name in p)
                self._add(key, path, "order", k, len(a), 0, told, _place(name, lists_c),
                          _place(name, lists_a, {p for p in hits if name in p}), "unstable" if few == "stable" else "few", name)
                swapped = {*swapped, *(p for p in hits if name in p)}
        if not swapped and not (found and found["stable"]):
            fixed_a = {tuple(n) for n in lists_a}
            fixed_c = {tuple(n) for n in lists_c}
            if len(fixed_a) == 1 and len(c) > 1 and all(len({tuple(n) for n in r.lists[path]} - fixed_a) for r in c) \
                    and len(fixed_c) >= max(2, len(c) - 1) and len(a) > 1:
                self._add(key, path, "order", len(a), len(a), 0, len(c),
                          Observation("varies", t("contrast.varies")), Observation("fixed", t("contrast.fixed")),
                          few, OVERALL_ORDER)

    def _quiet(self, key: Key, c: list[Reading], a: list[Reading]) -> None:
        """No difference found: is the reading steady, or does it change every time?"""
        def steady(readings):
            return bool(set.intersection(*(r.whole for r in readings)))
        if steady(c) or steady(a) or min(len(c), len(a)) < 2:
            self.same += 1
        else:
            self.volatile.add(key[1])


def without_version(text: str) -> str:
    """A user agent or brand list with its version numbers and the made-up brand taken out."""
    text = re.sub(r'Not[^",]*?Brand', "NOTBRAND", text, flags=re.I)
    text = re.sub(r"\d+(?:\.\d+)*", "#", text)
    return ",".join(sorted(part.strip() for part in text.split(",")))


def classify(differences: list[Difference], expected_parts: set[str], versions_differ: bool) -> None:
    """Put each difference where it belongs: a leak, a device setting, the moment, or only another version."""
    for d in differences:
        name = d.full_name
        if any(DEVICE[part].match(name) for part in expected_parts):
            d.group = "device"
        elif AMBIENT.search(name):
            d.group = "ambient"
        elif VERSIONED.search(d.name) and d.kind == "value" and MISSING not in (d.control.raw, d.arm.raw) \
                and without_version(d.control.raw) == without_version(d.arm.raw):
            d.group = "version"
        elif versions_differ and (ENGINE.match(name) or (VERSIONED.search(d.name) and d.kind == "order")):
            d.group = "engine"
    # Brand lists are compared item by item, so an old item gone and a new one come make a pair.
    lists: dict[tuple, list[Difference]] = defaultdict(list)
    for d in differences:
        if d.kind == "member" and VERSIONED.search(d.name) and d.group == "leak":
            lists[(d.name, d.path, d.context, d.where)].append(d)
    for items in lists.values():
        gone = Counter(without_version(d.subject) for d in items if d.arm.raw == MISSING)
        new = Counter(without_version(d.subject) for d in items if d.control.raw == MISSING)
        for d in items:
            if gone[without_version(d.subject)] and new[without_version(d.subject)]:
                d.group = "version"
