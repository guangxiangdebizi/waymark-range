"""Rule detector.

Thresholds are engineering priors, not values fitted on range data. The report
shows how often every rule fires on humans, so each one can be judged and
corrected. Self-declared agents are reported separately and never scored here.
"""

from __future__ import annotations

from dataclasses import dataclass

from .fingerprint import CHECKS

FLAG_AT = 0.5


@dataclass(frozen=True)
class Rule:
    feature: str
    op: str
    threshold: float
    weight: float
    text: str
    false_positives: str

    @property
    def name(self) -> str:
        return self.feature

    def fires(self, value: float | None) -> bool | None:
        if value is None:
            return None
        return value > self.threshold if self.op == ">" else value < self.threshold


# Consistency checks that ordinary users can also trip get a low weight.
_WEAK = {
    "fp_software_renderer": (0.3, "虚拟机、远程桌面、关闭硬件加速"),
    "fp_language_mismatch": (0.2, "语言类扩展、企业策略"),
    "fp_window_geometry_impossible": (0.3, "页面缩放、多屏切换"),
    "fp_ua_http_js_mismatch": (0.4, "开发者工具的设备模拟、UA 扩展"),
    "fp_os_mismatch": (0.4, "开发者工具的设备模拟、UA 扩展"),
    "fp_devtools_side_effect": (0.4, "用户自己开着开发者工具"),
    "fp_touch_support_conflict": (0.3, "设备模拟"),
    "fp_ctx_hardware_concurrency_mismatch": (0.3, "隐私浏览器随机化"),
    "fp_ctx_device_memory_mismatch": (0.3, "隐私浏览器随机化"),
    "fp_ctx_webgl_renderer_mismatch": (0.3, "隐私浏览器、双显卡"),
}

RULES: list[Rule] = [
    Rule(f"fp_{name}", ">", 0.5, *(
        (_WEAK[f"fp_{name}"][0], text, _WEAK[f"fp_{name}"][1])
        if f"fp_{name}" in _WEAK else (0.6, text, "少见")))
    for name, (_, text) in CHECKS.items()
] + [
    Rule("trust_untrusted_share", ">", 0.2, 0.4,
         "鼠标、键盘等物理事件里有脚本派发的", "辅助功能扩展、页面自身脚本"),
    Rule("pointer_teleport_click_share", ">", 0.6, 0.4,
         "点击前指针没有移动过程，直接出现在目标处", "数位板、触摸屏笔记本、辅助设备"),
    Rule("pointer_click_hold_ms_median", "<", 8, 0.4,
         "鼠标按下到松开不足 8 毫秒", "触控板轻点、辅助设备"),
    Rule("pointer_dt_cv", "<", 0.03, 0.3,
         "移动事件的时间间隔几乎完全相等", "高刷新率设备与合并事件"),
    Rule("pointer_straightness_median", ">", 0.999, 0.3,
         "移动轨迹几乎是完美直线", "很短的水平或垂直移动"),
    Rule("key_dwell_ms_median", "<", 12, 0.5,
         "按键按住时间不足 12 毫秒", "文本扩展工具、扫码枪"),
    Rule("key_interval_ms_median", "<", 25, 0.5,
         "按键间隔不足 25 毫秒", "文本扩展工具、扫码枪"),
    Rule("key_interval_cv", "<", 0.08, 0.4,
         "按键间隔过于均匀", "长按重复"),
    Rule("key_text_without_key_share", ">", 0.5, 0.4,
         "文字出现时没有对应按键", "听写、密码管理器、表情面板"),
    Rule("scroll_uncaused_share", ">", 0.6, 0.3,
         "页面滚动前没有滚轮、按键或触摸", "中键自动滚动、页面自身脚本"),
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
