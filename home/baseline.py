"""Build the baseline report that the transformer validates against."""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

from . import guards, schema


def set_provenance(
    report: dict,
    *,
    source: str,
    verified: bool,
    database_sha256: str = "",
    manifest_sha256: str = "",
) -> dict:
    """Record how a baseline was produced.

    ``verified`` means the report was derived from a captured, checksummed
    snapshot (or a direct probe capture included in one), not from operator
    flags typed alongside an arbitrary database file.
    """
    report["provenance"] = {
        "source": source,
        "verified": bool(verified),
        "database_sha256": database_sha256,
        "manifest_sha256": manifest_sha256,
        "schema_hash": str(report.get("schema_hash") or ""),
        "app_id": str(report.get("app_id") or ""),
        "captured_utc": str(report.get("captured_utc") or ""),
    }
    return report


def build_baseline(
    connection,
    facts: guards.DeviceFacts,
    *,
    app_id: str = guards.DEFAULT_APP_ID,
    captured_utc: str | None = None,
) -> dict:
    guards.check_device(facts, strict=False)
    guards.check_app_id(app_id)
    schema.integrity_check(connection)
    required = {
        "key_filter": {"appid", "key", "target_selector", "args"},
        "managed_app": {"appid", "ui_type", "source"},
    }
    for table, columns in required.items():
        missing = columns - set(schema.columns(connection, table))
        if missing:
            raise schema.SchemaError(
                f"{table} is missing required columns: {', '.join(sorted(missing))}"
            )

    return {
        "schema_version": 1,
        "tool": "cleanhome-home",
        "captured_utc": captured_utc or datetime.now(timezone.utc).isoformat(),
        "model": facts.model,
        "firmware": facts.firmware,
        "duid": facts.duid,
        "tizen": facts.tizen,
        "sdb_version": facts.sdb_version,
        "app_id": app_id,
        "schema_hash": schema.schema_fingerprint(connection),
        "columns": {
            "key_filter": schema.columns(connection, "key_filter"),
            "managed_app": schema.columns(connection, "managed_app"),
        },
        "key_filter": schema.table_rows(connection, "key_filter"),
        "managed_app": schema.table_rows(connection, "managed_app"),
        "provenance": {
            "source": "unverified",
            "verified": False,
        },
    }


def baseline_from_db(
    database: Path,
    facts: guards.DeviceFacts,
    *,
    app_id: str = guards.DEFAULT_APP_ID,
) -> dict:
    with schema.open_readonly(database) as connection:
        return build_baseline(connection, facts, app_id=app_id)


def baseline_from_snapshot(snapshot: Path, *, app_id: str | None = None) -> dict:
    """Build a baseline bound to a verified probe snapshot.

    The device facts and database come from the snapshot's checksummed manifest
    and files. Operator flags cannot claim a supported model for an unrelated
    database.
    """
    from . import probe  # local import avoids a probe/baseline import cycle

    snapshot = Path(snapshot)
    problems = probe.verify_snapshot(snapshot)
    if problems:
        raise guards.GuardError(
            "snapshot is not verified: " + "; ".join(problems)
        )

    manifest_path = snapshot / "MANIFEST.json"
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        recorded = json.loads(
            (snapshot / "baseline.json").read_text(encoding="utf-8")
        )
    except (OSError, ValueError) as exc:
        raise guards.GuardError(f"cannot read snapshot metadata: {exc}") from exc
    if not isinstance(manifest, dict) or not isinstance(recorded, dict):
        raise guards.GuardError("snapshot metadata is not an object")

    device = manifest.get("device") or {}
    if not isinstance(device, dict):
        raise guards.GuardError("snapshot manifest device is not an object")
    facts = guards.DeviceFacts(
        model=str(device.get("model") or ""),
        firmware=str(device.get("firmware") or ""),
        duid=str(device.get("duid") or ""),
        tizen=str(device.get("tizen") or ""),
        sdb_version=str(device.get("sdb_version") or ""),
    )

    database = snapshot / "db" / "app-context.db"
    database_hash = str((manifest.get("database") or {}).get("sha256") or "")
    if not database.is_file():
        raise guards.GuardError(f"snapshot has no database: {database}")
    if not database_hash or probe.sha256(database) != database_hash:
        raise guards.GuardError(
            "snapshot database does not match the manifest database hash"
        )

    recorded_app = str(recorded.get("app_id") or guards.DEFAULT_APP_ID)
    if app_id and app_id != recorded_app:
        raise guards.GuardError(
            f"app id {app_id!r} differs from the snapshot app id {recorded_app!r}"
        )
    app_id = recorded_app

    with schema.open_readonly(database) as connection:
        report = build_baseline(connection, facts, app_id=app_id)

    for key in ("model", "firmware", "schema_hash", "app_id"):
        if recorded.get(key) != report.get(key):
            raise guards.GuardError(
                f"snapshot baseline {key} differs from the captured database"
            )
    for table in ("key_filter", "managed_app"):
        if recorded.get(table) != report.get(table):
            raise guards.GuardError(
                f"snapshot baseline {table} rows differ from the captured database"
            )

    return set_provenance(
        report,
        source="snapshot",
        verified=True,
        database_sha256=database_hash,
        manifest_sha256=probe.sha256(manifest_path),
    )


def write_baseline(path: Path, report: dict) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


def load_baseline(path: Path) -> dict:
    return json.loads(Path(path).read_text(encoding="utf-8"))
