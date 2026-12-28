"""Command line entry point: `python -m range_analyzer`; `python -m range_analyzer round <folder>` for one round;
`python -m range_analyzer learn <folder>... --out <folder>` for the input of a training."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .analysis import Settings, dumps, run
from .report import render
from .schema import ContractError, load_dataset
from .signals import SignalMap
from .splits import GROUP_MODES


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="range_analyzer", description=__doc__)
    p.add_argument("--sessions", required=True)
    p.add_argument("--fingerprints", required=True)
    p.add_argument("--events", required=True)
    p.add_argument("--out", required=True, help="output directory")
    p.add_argument("--signal-map", help="JSON with extra fingerprint name aliases")
    p.add_argument("--ja4-map", help="JSON object: ja4 -> chromium|firefox|webkit")
    p.add_argument("--folds", type=int, default=5)
    p.add_argument("--seeds", type=int, default=3, help="number of repeated splits")
    p.add_argument("--fpr", type=float, nargs="+", default=[0.01, 0.05])
    p.add_argument("--bootstrap", type=int, default=500)
    p.add_argument("--group-mode", choices=GROUP_MODES, default="strict")
    return p


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if argv[:1] == ["round"]:
        from .round import main as round_main
        return round_main(argv[1:])
    if argv[:1] == ["learn"]:
        from .learn import main as learn_main
        return learn_main(argv[1:])
    if argv[:1] == ["published"]:
        from .published import main as published_main
        return published_main(argv[1:])
    args = parser().parse_args(argv)
    if args.folds < 2 or args.seeds < 1 or not all(0 < f < 1 for f in args.fpr):
        print("error: need --folds >= 2, --seeds >= 1 and 0 < --fpr < 1", file=sys.stderr)
        return 2
    try:
        dataset = load_dataset(args.sessions, args.fingerprints, args.events)
        refs = {}
        if args.ja4_map:
            refs["ja4_engine"] = json.loads(Path(args.ja4_map).read_text(encoding="utf-8"))
        result = run(dataset, SignalMap.from_file(args.signal_map), refs, Settings(
            n_splits=args.folds, seeds=tuple(range(args.seeds)), fprs=tuple(args.fpr),
            n_boot=args.bootstrap, group_mode=args.group_mode))
    except (ContractError, OSError, json.JSONDecodeError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "result.json").write_text(dumps(result), encoding="utf-8")
    (out / "report.md").write_text(render(result), encoding="utf-8")
    print(f"wrote {out / 'report.md'} and {out / 'result.json'}")
    if not result["conclusive"]:
        print("not conclusive: " + "; ".join(result["blockers"]))
    return 0
