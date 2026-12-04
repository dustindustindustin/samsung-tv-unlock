"""Command-line entry point for the Home-replacement tooling."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from . import baseline as baseline_mod
from . import backup, guards, preflight, probe, transform


def _probe(args) -> int:
    from .sdb import TvProbeAdapter

    adapter = TvProbeAdapter(args.ip)
    manifest = probe.collect(
        adapter,
        Path(args.out),
        app_id=args.app_id,
        firmware_override=args.firmware,
    )
    print(json.dumps(manifest, indent=2))
    print(f"snapshot: {args.out}", file=sys.stderr)
    return 0


def _baseline(args) -> int:
    facts = guards.DeviceFacts(
        model=args.model,
        firmware=args.firmware,
        duid=args.duid,
        tizen=args.tizen,
    )
    report = baseline_mod.baseline_from_db(
        Path(args.db), facts, app_id=args.app_id
    )
    baseline_mod.write_baseline(Path(args.out), report)
    print(json.dumps(report, indent=2))
    return 0


def _transform(args) -> int:
    report = baseline_mod.load_baseline(Path(args.baseline))
    result = transform.transform(
        Path(args.source),
        Path(args.output),
        report,
        app_id=args.app_id or None,
        dry_run=args.dry_run,
        force=args.force,
    )
    if args.diff_out:
        transform.write_diff(Path(args.diff_out), result)
    print(json.dumps(result.as_dict(), indent=2))
    return 0


def _verify(args) -> int:
    errors = probe.verify_snapshot(Path(args.snapshot))
    if errors:
        for error in errors:
            print(f"error: {error}", file=sys.stderr)
        return 1
    print("snapshot: clean")
    return 0


def _preflight(args) -> int:
    report = preflight.build(Path(args.snapshot))
    if args.json_out:
        path = Path(args.json_out)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(
            json.dumps(report.as_dict(), indent=2) + "\n", encoding="utf-8"
        )
    print(preflight.format_report(report))
    return 0 if report.allowed else 2


def _backup(args) -> int:
    manifest = backup.create(Path(args.snapshot), Path(args.out), note=args.note)
    print(json.dumps(manifest, indent=2))
    return 0


def _check_backup(args) -> int:
    errors = backup.verify(Path(args.backup))
    if errors:
        for error in errors:
            print(f"error: {error}", file=sys.stderr)
        return 1
    print("backup: clean")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="python -m home")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("probe", help="read-only snapshot of a TV")
    p.add_argument("--ip", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--app-id", default=guards.DEFAULT_APP_ID)
    p.add_argument(
        "--firmware",
        default="",
        help="firmware string from the TV menu when api/v2 reports Unknown",
    )
    p.set_defaults(func=_probe)

    b = sub.add_parser("baseline", help="build a baseline from a captured database")
    b.add_argument("--db", required=True)
    b.add_argument("--out", required=True)
    b.add_argument("--model", required=True)
    b.add_argument("--firmware", required=True)
    b.add_argument("--duid", default="")
    b.add_argument("--tizen", default="")
    b.add_argument("--app-id", default=guards.DEFAULT_APP_ID)
    b.set_defaults(func=_baseline)

    t = sub.add_parser("transform", help="produce a candidate database offline")
    t.add_argument("--source", required=True)
    t.add_argument("--output", required=True)
    t.add_argument("--baseline", required=True)
    t.add_argument("--app-id", default="", help="must match the baseline app id")
    t.add_argument("--dry-run", action="store_true")
    t.add_argument("--force", action="store_true", help="replace an existing output")
    t.add_argument("--diff-out", default="")
    t.set_defaults(func=_transform)

    v = sub.add_parser("verify", help="verify a captured snapshot")
    v.add_argument("--snapshot", required=True)
    v.set_defaults(func=_verify)

    f = sub.add_parser("preflight", help="go/no-go analysis of a captured snapshot")
    f.add_argument("--snapshot", required=True)
    f.add_argument("--json-out", default="")
    f.set_defaults(func=_preflight)

    k = sub.add_parser("backup", help="create an offline recovery bundle")
    k.add_argument("--snapshot", required=True)
    k.add_argument("--out", required=True)
    k.add_argument("--note", default="")
    k.set_defaults(func=_backup)

    c = sub.add_parser("check-backup", help="verify an offline recovery bundle")
    c.add_argument("--backup", required=True)
    c.set_defaults(func=_check_backup)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        return args.func(args)
    except (
        guards.GuardError,
        probe.ProbeError,
        transform.TransformError,
        preflight.PreflightError,
        backup.BackupError,
    ) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    except Exception as exc:  # sdb/network errors are reported without a traceback
        print(f"error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
