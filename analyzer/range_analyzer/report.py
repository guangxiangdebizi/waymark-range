"""Render the analysis result as a Chinese Markdown report."""

from __future__ import annotations

from .fingerprint import CHECKS

FEATURE_TEXT = {
    "pointer_move_rate": "每秒移动事件数",
    "pointer_moves_per_click": "每次点击对应的移动事件数",
    "pointer_teleport_click_share": "点击前没有移动过程的比例",
    "pointer_click_hold_ms_median": "单击时鼠标按住时长（毫秒，不含拖动）",
    "pointer_click_hold_cv": "鼠标按住时长的离散度",
    "pointer_preclick_pause_ms_median": "停止移动到按下的停顿（毫秒）",
    "pointer_drag_ms_median": "一次拖动的时长（毫秒）",
    "pointer_drag_speed_median": "拖动速度（像素/毫秒）",
    "pointer_drag_moves_per_s": "拖动时每秒移动事件数",
    "pointer_straightness_median": "轨迹直线度（1 为直线）",
    "pointer_max_deviation_median": "轨迹偏离直线的最大比例",
    "pointer_speed_median": "移动速度（像素/毫秒）",
    "pointer_speed_between_stroke_cv": "各次移动之间的速度差异",
    "pointer_speed_peak_position": "速度峰值出现的位置（0 到 1）",
    "pointer_speed_peak_density": "速度起伏的密度",
    "pointer_turn_std": "转向角的离散度",
    "pointer_jump_share": "单步超过 100 像素的比例",
    "pointer_dt_ms_median": "移动事件间隔（毫秒）",
    "pointer_dt_cv": "移动事件间隔的离散度",
    "pointer_coalesced_gt1_share": "含多个合并采样的移动事件比例",
    "pointer_movement_missing_share": "位置变了但 movementX/Y 为 0 的比例",
    "key_dwell_ms_median": "按键按住时长（毫秒）",
    "key_dwell_cv": "按键按住时长的离散度",
    "key_interval_ms_median": "按键间隔（毫秒）",
    "key_interval_cv": "按键间隔的离散度",
    "key_rollover_share": "前一键未松就按下一键的比例",
    "key_correction_share": "退格与删除的比例",
    "key_text_without_key_share": "出字但没有按键的比例",
    "key_paste_share": "粘贴占输入方式的比例",
    "touch_tap_ms_median": "轻点时长（毫秒）",
    "touch_tap_ms_cv": "轻点时长的离散度",
    "touch_tap_drift_median": "轻点时的手指漂移（像素）",
    "touch_swipe_straightness_median": "滑动直线度",
    "touch_swipe_speed_cv": "滑动速度的离散度",
    "touch_swipe_sample_rate": "滑动采样率（每秒）",
    "touch_pressure_std": "触摸压力的变化",
    "scroll_uncaused_share": "没有滚轮、按键或触摸就滚动的比例",
    "scroll_burst_ms_median": "一次滚动的持续时间（毫秒）",
    "scroll_delta_distinct_share": "滚轮步长的多样性",
    "scroll_delta_median": "滚轮步长",
    "scroll_wheel_dt_cv": "滚轮事件间隔的离散度",
    "timing_action_gap_ms_median": "动作间隔中位数（毫秒）",
    "timing_action_gap_ms_p90": "动作间隔第 90 百分位（毫秒）",
    "timing_pause_share": "超过 1 秒的停顿比例",
    "timing_silent_pause_share": "停顿期间完全没有移动或滚动的比例",
    "timing_focus_to_entry_ms_median": "聚焦到开始输入（毫秒）",
    "trust_untrusted_share": "脚本派发的物理事件比例",
    **{f"fp_{name}": text for name, (_, text) in CHECKS.items()},
}
FAMILY_TEXT = {"fp": "指纹一致性", "pointer": "指针", "key": "键盘", "touch": "触摸",
               "scroll": "滚动", "timing": "动作节奏", "trust": "事件可信标记"}
SET_TEXT = {"fingerprint": "只用指纹", "behavior": "只用行为", "combined": "两者合用"}
DETECTOR_TEXT = {"logistic": "逻辑回归", "hist_gbdt": "梯度提升树（主检测器）",
                 "extra_trees": "极端随机树", "human_only": "只见过真人的异常检测"}


def num(value, digits=3) -> str:
    if value is None:
        return "—"
    if abs(value) >= 100:
        return f"{value:.0f}"
    return f"{value:.{digits}f}"


def pct(value) -> str:
    return "—" if value is None else f"{value * 100:.1f}%"


def ci(bounds, form=num) -> str:
    return "" if not bounds else f"（{form(bounds[0])} 至 {form(bounds[1])}）"


def cell(value) -> str:
    """Untrusted text (config, header values) must not break the table."""
    return (str(value).replace("\\", "\\\\").replace("|", "\\|").replace("`", "'")
            .replace("<", "&lt;").replace("\n", " ").replace("\r", " "))


def table(headers: list[str], rows: list[list[str]]) -> list[str]:
    return ["| " + " | ".join(headers) + " |", "|" + "---|" * len(headers),
            *("| " + " | ".join(row) + " |" for row in rows), ""]


def render(r: dict) -> str:
    out: list[str] = ["# 靶场检测分析报告", ""]
    if r["synthetic"]:
        out += ["> **合成数据，只用于检查程序能否跑通。下面任何数字都不能当作结论。**", ""]
    data, groups = r["data"], r["data"]["groups"]
    main = r["learned"]["combined"]["hist_gbdt"]
    if r["conclusive"]:
        out += [f"在这批数据上，主检测器区分 agent 与真人的 AUC 是 {num(main['auc'])}"
                f"{ci(main['auc_ci'])}。"]
    else:
        out += ["**这批数据还不能下结论：**" + "；".join(r["blockers"]) + "。"]
    out += ["", f"真人 {data['human_sessions']} 个会话、{groups['human']} 个独立组；"
            f"agent {data['agent_sessions']} 个会话、{groups['agent']} 个独立组。"
            "区间都是按独立组重采样的 95% 区间。", ""]

    out += ["## 哪些特征把 agent 和真人分开", "",
            "分离度 0 表示分不开，1 表示完全分开。q 是按独立组检验并做多重比较校正后的值。"
            "入选频率是该特征在多次训练里进入前几名的比例，低于 50% 的不要当成稳定结论。", ""]
    perm = r["permutation"]
    ranked = sorted((u for u in r["univariate"] if u["separation"] is not None),
                    key=lambda u: -u["separation"])
    rows = [[FEATURE_TEXT.get(u["feature"], u["feature"]) + f" `{u['feature']}`",
             num(u["human_median"]), num(u["agent_median"]), num(u["separation"], 2),
             num(u["q"]), pct(perm["features"][u["feature"]]["selected"]),
             f"{pct(u['coverage_human'])} / {pct(u['coverage_agent'])}"]
            for u in ranked[:20]]
    out += table(["特征", "真人中位数", "agent 中位数", "分离度", "q", "入选频率",
                  "有数据的会话（真人 / agent）"], rows)
    gaps = [u for u in r["univariate"]
            if abs(u["coverage_human"] - u["coverage_agent"]) >= 0.3]
    if gaps:
        out += ["下面这些特征，光是“有没有数据”就能区分两类，先确认是真实行为还是采集缺失：", ""]
        out += [f"- {FEATURE_TEXT.get(u['feature'], u['feature'])}：真人 "
                f"{pct(u['coverage_human'])}，agent {pct(u['coverage_agent'])}" for u in gaps]
        out += [""]
    out += ["按特征族看。“只留这一族”高，说明单靠它就会暴露；“去掉这一族”仍然高，"
            "说明只修它没有用，别处还会暴露：", ""]
    out += table(["特征族", "只留这一族的 AUC", "去掉这一族的 AUC"],
                 [[FAMILY_TEXT.get(f, f), num(v["alone"]), num(v["without"])]
                  for f, v in sorted(r["families"].items(),
                                     key=lambda kv: -(kv[1]["alone"] or 0))])
    out += [f"特征选择稳定性（Nogueira 指数）{num(perm['nogueira_stability'], 2)}，"
            f"重要性排序的平均秩相关 {num(perm['mean_rank_correlation'], 2)}，"
            f"共 {perm['runs']} 次训练。", ""]

    out += ["## 检测器表现", ""]
    fprs = [str(f) for f in r["settings"]["fprs"]]
    rows = []
    for set_name, detectors in r["learned"].items():
        for name, d in detectors.items():
            row = [SET_TEXT[set_name], DETECTOR_TEXT[name], num(d["auc"]) + ci(d["auc_ci"])]
            for fpr in fprs:
                t = d["tpr_at_fpr"][fpr]
                row.append(f"真人不足，至少 {t['needed']} 个会话"
                           if t["status"] != "ok" else pct(t["tpr"]) + ci(t["tpr_ci"], pct))
            rows.append(row)
    out += table(["特征", "检测器", "AUC", *(f"误报 {float(f) * 100:g}% 时的检出率" for f in fprs)],
                 rows)
    out += ["AUC 恰好为 1 时，重采样区间也会是 1 到 1，这只说明样本里没有反例，"
            "不代表没有误差。", ""]
    out += ["上表的阈值取自测试曲线，偏乐观。下表的阈值只用训练折里的真人定出，更接近真实部署：", ""]
    rows = []
    for name, d in r["learned"]["combined"].items():
        for fpr in fprs:
            t = d["tpr_at_fpr"][fpr]
            if t.get("deployed_tpr") is not None:
                rows.append([DETECTOR_TEXT[name], f"{float(fpr) * 100:g}%",
                             pct(t["deployed_fpr"]) + ci(t["deployed_fpr_ci"], pct),
                             pct(t["deployed_tpr"])])
    out += (table(["检测器", "目标误报", "实际误报", "实际检出率"], rows) if rows
            else ["训练折里的真人不够，没有估计。", ""])
    ru = r["rules"]
    out += [f"规则检测器：AUC {num(ru['auc'])}{ci(ru['auc_ci'])}，标记了 "
            f"{pct(ru['agent_flag_share'])} 的 agent 和 {pct(ru['human_flag_share'])} 的真人。"
            f"每个会话中位数有 {num(ru['median_rules_evaluated'], 0)} / {ru['total_rules']} "
            "条规则具备判断所需的数据，其余记为未评估，不算通过。", ""]
    fired = [p for p in ru["per_rule"] if (p["human"] or 0) > 0 or (p["agent"] or 0) > 0]
    out += table(["触发过的规则", "真人触发", "agent 触发", "常见误报来源"],
                 [[p["text"], f"{pct(p['human'])}（评估 {p['human_evaluated']}）",
                   f"{pct(p['agent'])}（评估 {p['agent_evaluated']}）", p["false_positives"]]
                  for p in sorted(fired, key=lambda p: -(p["agent"] or 0))])

    out += ["## 各实验组", ""]
    out += table(["实验组", "会话 / 独立组", "AUC", "部署检出率", "规则标记", "自报身份"],
                 [[cell(a["arm"]), f"{a['sessions']} / {a['groups']}",
                   num(a["auc"]) + ci(a["auc_ci"]), pct(a["deployed_tpr"]),
                   pct(a["rule_flag_share"]), pct(a["declared_share"])] for a in r["arms"]])
    order = [*DETECTOR_TEXT, "rules"]
    out += ["每个检测器分别怎么看。要以最高的一列为准，只骗过其中一个不算改进：", ""]
    out += table(["实验组", *DETECTOR_TEXT.values(), "规则", "最高"],
                 [[cell(a["arm"]), *(num(a["auc_by_detector"][d]) for d in order),
                   num(max(v for v in a["auc_by_detector"].values() if v is not None))]
                  for a in r["arms"]])
    out += ["按设备类型：", ""]
    out += table(["设备", "真人", "agent", "AUC"],
                 [[cell(d["device_class"]), str(d["human"]), str(d["agent"]), num(d["auc"])]
                  for d in r["device_classes"]])
    for key, title in (("unseen_tool", "训练时完全没见过的工具"),
                       ("unseen_arm", "训练时完全没见过的配置")):
        if r[key]:
            out += [f"{title}：", ""]
            names = list(next(iter(r[key].values()))["auc"])
            out += table(["留出对象", "会话", *(DETECTOR_TEXT[n] for n in names)],
                         [[cell(k), str(v["sessions"]), *(num(v["auc"][n]) for n in names)]
                          for k, v in r[key].items()])

    if r["crossover"]:
        out += ["## 真人使用其他浏览器或工具", "",
                "这些会话没有并入真人基线。AUC 是它们与普通 Chrome 真人的可区分度，"
                "接近 0.5 表示看不出差别。指纹高而行为低，说明暴露的是浏览器本身。", ""]
        out += table(["工具", "会话 / 独立组", *(SET_TEXT[s] for s in r["learned"])],
                     [[c["tool"], f"{c['sessions']} / {c['groups']}",
                       *(num(c["auc_vs_human"][s]) for s in r["learned"])]
                      for c in r["crossover"]])
    out += ["## 单因素对照", ""]
    if not r["contrasts"]:
        out += ["没有找到只差一个因素的两组 agent 配置。", ""]
    for c in r["contrasts"]:
        out += [f"- **{cell(c['factor'])}：** {cell(c['value_a'])} 换成 {cell(c['value_b'])}，"
                f"主检测器得分中位数变化 {num(c['score_shift'])}{ci(c['score_shift_ci'])}，"
                f"独立组 {c['groups_a']} 对 {c['groups_b']}。"
                + ("变化的特征：" + "、".join(
                    f"{FEATURE_TEXT.get(f['feature'], f['feature'])} "
                    f"{num(f['median_a'])} → {num(f['median_b'])}"
                    for f in c["changed_features"]) + "。"
                   if c["changed_features"] else "没有特征通过校正后的检验。")]
    out += [""]

    out += ["## 原始指纹值差异（线索，不进检测器）", ""]
    raw = r["raw_value_differences"]
    out += (table(["来源", "名称", "上下文", "值", "真人占比", "agent 占比"],
                  [[x["source"], cell(x["name"]), x["context"], cell(x["value"]),
                    pct(x["human_share"]), pct(x["agent_share"])] for x in raw])
            if raw else ["没有占比差超过 30 个百分点、且两类各有 3 个以上独立组的值。", ""])

    c = r["controls"]
    out += ["## 可信度检查", "",
            f"- **实验元数据探针：** AUC {num(c['confound']['auc'])}。只用设备、任务、同意书版本"
            "和时段来猜标签，接近 0.5 才说明分组平衡。"
            + (f"最偏的几项：{cell('、'.join(c['confound']['columns']))}。"
               if c["confound"]["columns"] else "")]
    s = c["shuffled_labels"]
    out += ["- **标签打乱对照：** " + (
        f"平均 AUC {num(s['mean_auc'])}（{num(s['min'])} 至 {num(s['max'])}），应当接近 0.5。"
        if s else "独立组不够，没有运行。")]
    rejected = data["rejected_rows"]
    out += [f"- **数据质量：** 丢弃重复事件 {data['duplicate_events_dropped']} 条，"
            f"没有事件的会话 {data['sessions_without_events']} 个，"
            f"没有指纹的会话 {data['sessions_without_fingerprints']} 个，"
            f"不合格行：{rejected or '无'}。"]
    if data["features_never_observed"]:
        out += ["- **从未采到、因此没有评估的特征：** " + "、".join(
            FEATURE_TEXT.get(n, n) for n in data["features_never_observed"]) + "。"]
    if groups["mixed"]:
        out += [f"- **同组含真人和 agent：** {groups['mixed']} 组，"
                "同一个人或机器两类都做过，已保证不会跨折。"]
    return "\n".join(out) + "\n"
