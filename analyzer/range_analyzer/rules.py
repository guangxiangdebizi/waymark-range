"""Rule detector.

Thresholds are engineering priors, not values fitted on range data. The report
shows how often every rule fires on humans, so each one can be judged and
corrected. Self-declared agents are reported separately and never scored here.
"""

from __future__ import annotations

from dataclasses import dataclass

from .fingerprint import CHECKS, description
from .i18n import t

FLAG_AT = 0.5


@dataclass(frozen=True)
class Rule:
    feature: str
    op: str
    threshold: float
    weight: float

    @property
    def text(self) -> str:
        return description(self.feature[3:]) if self.feature.startswith("fp_") else t("rule." + self.feature)

    @property
    def false_positives(self) -> str:
        if self.feature.startswith("fp_") and self.feature not in _WEAK:
            return t("rare")
        return t("false." + self.feature)

    @property
    def name(self) -> str:
        return self.feature

    def fires(self, value: float | None) -> bool | None:
        if value is None:
            return None
        return value > self.threshold if self.op == ">" else value < self.threshold


# Consistency checks that ordinary users can also trip get a low weight.
_WEAK = {
    "fp_software_renderer": 0.3,
    "fp_language_mismatch": 0.2,
    "fp_window_geometry_impossible": 0.3,
    "fp_ua_http_js_mismatch": 0.4,
    "fp_os_mismatch": 0.4,
    "fp_devtools_side_effect": 0.4,
    "fp_touch_support_conflict": 0.3,
    "fp_ctx_hardware_concurrency_mismatch": 0.3,
    "fp_ctx_device_memory_mismatch": 0.3,
    "fp_ctx_webgl_renderer_mismatch": 0.3,
}

RULES: list[Rule] = [
    Rule(f"fp_{name}", ">", 0.5, _WEAK.get(f"fp_{name}", 0.6)) for name in CHECKS
] + [
    Rule("trust_untrusted_share", ">", 0.2, 0.4),
    Rule("pointer_teleport_click_share", ">", 0.6, 0.4),
    Rule("pointer_click_hold_ms_median", "<", 8, 0.4),
    Rule("pointer_dt_cv", "<", 0.03, 0.3),
    Rule("pointer_straightness_median", ">", 0.999, 0.3),
    Rule("key_dwell_ms_median", "<", 12, 0.5),
    Rule("key_interval_ms_median", "<", 25, 0.5),
    Rule("key_interval_cv", "<", 0.08, 0.4),
    Rule("key_text_without_key_share", ">", 0.5, 0.4),
    Rule("scroll_uncaused_share", ">", 0.6, 0.3),
]


def evaluate(features: dict[str, float | None]) -> dict:
    """Noisy-OR of fired rules, so several weak signals can add up."""
    fired, evaluated, remaining = [], 0, 1.0
    for rule in RULES:
        outcome = rule.fires(features.get(rule.feature))
        if outcome is None:
            continue
        evaluated += 1
        if outcome:
            fired.append(rule.name)
            remaining *= 1 - rule.weight
    score = 1 - remaining
    return {"score": score, "flagged": score >= FLAG_AT, "fired": fired,
            "evaluated": evaluated, "total": len(RULES)}
