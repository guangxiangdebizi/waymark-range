"""Render the analysis result as a Markdown report."""

from __future__ import annotations

from .fingerprint import CHECKS, description
from .i18n import labels, t, visit_note


def feature_text() -> dict[str, str]:
    return {**labels("feature"), **{f"fp_{name}": description(name) for name in CHECKS}}


def num(value, digits=3) -> str:
    if value is None:
        return "—"
    if abs(value) >= 100:
        return f"{value:.0f}"
    return f"{value:.{digits}f}"


def pct(value) -> str:
    return "—" if value is None else f"{value * 100:.1f}%"


def ci(bounds, form=num) -> str:
    return "" if not bounds else t("study.interval", low=form(bounds[0]), high=form(bounds[1]))


def cell(value) -> str:
    """Untrusted text (config, header values) must not break the table."""
    return (str(value).replace("\\", "\\\\").replace("|", "\\|").replace("`", "'")
            .replace("<", "&lt;").replace("\n", " ").replace("\r", " "))


def table(headers: list[str], rows: list[list[str]]) -> list[str]:
    return ["| " + " | ".join(headers) + " |", "|" + "---|" * len(headers),
            *("| " + " | ".join(row) + " |" for row in rows), ""]


def render(r: dict) -> str:
    features = feature_text()
    families, sets, detectors_text = labels("family"), labels("set"), labels("detector")
    out: list[str] = [t("study.title"), "", *visit_note(r["data"])]
    if r["synthetic"]:
        out += [t("study.synthetic"), ""]
    data, groups = r["data"], r["data"]["groups"]
    main = r["learned"]["combined"]["hist_gbdt"]
    if r["conclusive"]:
        out += [t("study.auc", auc=num(main['auc']), interval=ci(main['auc_ci']))]
    else:
        out += [t("study.inconclusive") + t("clauses").join(r["blockers"]) + t("stop")]
    out += ["", t("study.counts",
                  human=data['human_sessions'],
                  human_groups=groups['human'],
                  agent=data['agent_sessions'],
                  agent_groups=groups['agent']), ""]

    out += [t("study.features"), "",
            t("study.separation"), ""]
    perm = r["permutation"]
    ranked = sorted((u for u in r["univariate"] if u["separation"] is not None),
                    key=lambda u: -u["separation"])
    rows = [[features.get(u["feature"], u["feature"]) + f" `{u['feature']}`",
             num(u["human_median"]), num(u["agent_median"]), num(u["separation"], 2),
             num(u["q"]), pct(perm["features"][u["feature"]]["selected"]),
             f"{pct(u['coverage_human'])} / {pct(u['coverage_agent'])}"]
            for u in ranked[:20]]
    out += table([t("col.feature"), t("col.human_median"), t("col.agent_median"), t("col.separation"), "q", t("col.frequency"),
                  t("col.coverage")], rows)
    gaps = [u for u in r["univariate"]
            if abs(u["coverage_human"] - u["coverage_agent"]) >= 0.3]
    if gaps:
        out += [t("study.gaps"), ""]
        out += [t("study.gap",
                  feature=features.get(u['feature'], u['feature']),
                  humans=pct(u['coverage_human']),
                  agents=pct(u['coverage_agent'])) for u in gaps]
        out += [""]
    out += [t("study.families"), ""]
    out += table([t("col.family"), t("col.alone"), t("col.without")],
                 [[families.get(f, f), num(v["alone"]), num(v["without"])]
                  for f, v in sorted(r["families"].items(),
                                     key=lambda kv: -(kv[1]["alone"] or 0))])
    out += [t("study.stability",
              index=num(perm['nogueira_stability'], 2),
              correlation=num(perm['mean_rank_correlation'], 2),
              runs=perm['runs']), ""]

    out += [t("study.performance"), ""]
    fprs = [str(f) for f in r["settings"]["fprs"]]
    rows = []
    for set_name, detectors in r["learned"].items():
        for name, d in detectors.items():
            row = [sets[set_name], detectors_text[name], num(d["auc"]) + ci(d["auc_ci"])]
            for fpr in fprs:
                rates = d["tpr_at_fpr"][fpr]
                row.append(t("study.insufficient", needed=rates['needed'])
                           if rates["status"] != "ok" else pct(rates["tpr"]) + ci(rates["tpr_ci"], pct))
            rows.append(row)
    out += table([t("col.feature"), t("col.detector"), "AUC", *(t("study.tpr", rate=float(f) * 100) for f in fprs)],
                 rows)
    out += [t("study.perfect"), ""]
    out += [t("study.deployment"), ""]
    rows = []
    for name, d in r["learned"]["combined"].items():
        for fpr in fprs:
            rates = d["tpr_at_fpr"][fpr]
            if rates.get("deployed_tpr") is not None:
                rows.append([detectors_text[name], f"{float(fpr) * 100:g}%",
                             pct(rates["deployed_fpr"]) + ci(rates["deployed_fpr_ci"], pct),
                             pct(rates["deployed_tpr"])])
    out += (table([t("col.detector"), t("col.target"), t("col.actual"), t("col.detection")], rows) if rows
            else [t("study.no_estimate"), ""])
    ru = r["rules"]
    out += [t("study.rules",
              auc=num(ru['auc']),
              interval=ci(ru['auc_ci']),
              agents=pct(ru['agent_flag_share']),
              humans=pct(ru['human_flag_share']),
              evaluated=num(ru['median_rules_evaluated'], 0),
              total=ru['total_rules']), ""]
    fired = [p for p in ru["per_rule"] if (p["human"] or 0) > 0 or (p["agent"] or 0) > 0]
    out += table([t("col.rule"), t("col.human_rate"), t("col.agent_rate"), t("col.false")],
                 [[p["text"], t("study.evaluated", rate=pct(p['human']), count=p['human_evaluated']),
                   t("study.evaluated", rate=pct(p['agent']), count=p['agent_evaluated']), p["false_positives"]]
                  for p in sorted(fired, key=lambda p: -(p["agent"] or 0))])

    out += [t("study.arms"), ""]
    out += table([t("col.arm"), t("col.groups"), "AUC", t("col.deployed"), t("col.flagged"), t("col.declared")],
                 [[cell(a["arm"]), f"{a['sessions']} / {a['groups']}",
                   num(a["auc"]) + ci(a["auc_ci"]), pct(a["deployed_tpr"]),
                   pct(a["rule_flag_share"]), pct(a["declared_share"])] for a in r["arms"]])
    order = [*r["learned"]["combined"], "rules"]
    out += [t("study.strongest"), ""]
    out += table([t("col.arm"), *(detectors_text[k] for k in order[:-1]), t("col.rules"), t("col.highest")],
                 [[cell(a["arm"]), *(num(a["auc_by_detector"][d]) for d in order),
                   num(max(v for v in a["auc_by_detector"].values() if v is not None))]
                  for a in r["arms"]])
    out += [t("study.devices"), ""]
    out += table([t("col.device"), t("col.humans"), t("col.agents"), "AUC"],
                 [[cell(d["device_class"]), str(d["human"]), str(d["agent"]), num(d["auc"])]
                  for d in r["device_classes"]])
    for key, title in (("unseen_tool", t("study.tools")),
                       ("unseen_arm", t("study.configs"))):
        if r[key]:
            out += [t("study.subtitle", title=title), ""]
            names = list(next(iter(r[key].values()))["auc"])
            out += table([t("col.heldout"), t("col.sessions"), *(detectors_text[n] for n in names)],
                         [[cell(k), str(v["sessions"]), *(num(v["auc"][n]) for n in names)]
                          for k, v in r[key].items()])

    if r["crossover"]:
        out += [t("study.crossover"), "",
                t("study.crossover_note"), ""]
        out += table([t("col.tool"), t("col.groups"), *(sets[s] for s in r["learned"])],
                     [[c["tool"], f"{c['sessions']} / {c['groups']}",
                       *(num(c["auc_vs_human"][s]) for s in r["learned"])]
                      for c in r["crossover"]])
    out += [t("study.contrasts"), ""]
    if not r["contrasts"]:
        out += [t("study.no_contrasts"), ""]
    for c in r["contrasts"]:
        out += [t("study.change",
                  factor=cell(c['factor']),
                  start=cell(c['value_a']),
                  end=cell(c['value_b']),
                  shift=num(c['score_shift']),
                  interval=ci(c['score_shift_ci']),
                  before=c['groups_a'],
                  after=c['groups_b'])
                + (t("study.changed") + t("list").join(
                    f"{features.get(f['feature'], f['feature'])} "
                    f"{num(f['median_a'])} → {num(f['median_b'])}"
                    for f in c["changed_features"]) + t("stop")
                   if c["changed_features"] else t("study.no_change"))]
    out += [""]

    out += [t("study.raw"), ""]
    raw = r["raw_value_differences"]
    out += (table([t("col.source"), t("col.name"), t("col.context"), t("col.value"), t("col.human_share"), t("col.agent_share")],
                  [[x["source"], cell(x["name"]), x["context"], cell(x["value"]),
                    pct(x["human_share"]), pct(x["agent_share"])] for x in raw])
            if raw else [t("study.no_raw"), ""])

    c = r["controls"]
    out += [t("study.controls"), "",
            t("study.confound", auc=num(c['confound']['auc']))
            + (t("study.skew", columns=cell(t("list").join(c['confound']['columns'])))
               if c["confound"]["columns"] else "")]
    s = c["shuffled_labels"]
    out += [t("study.shuffle") + (
        t("study.shuffle_score", mean=num(s['mean_auc']), low=num(s['min']), high=num(s['max']))
        if s else t("study.skip"))]
    rejected = data["rejected_rows"]
    out += [t("study.quality",
              duplicates=data['duplicate_events_dropped'],
              events=data['sessions_without_events'],
              fingerprints=data['sessions_without_fingerprints'],
              rejected=rejected or t("none"))]
    if data["features_never_observed"]:
        out += [t("study.never") + t("list").join(
            features.get(n, n) for n in data["features_never_observed"]) + t("stop")]
    if groups["mixed"]:
        out += [t("study.mixed", count=groups['mixed'])]
    return "\n".join(out) + "\n"
