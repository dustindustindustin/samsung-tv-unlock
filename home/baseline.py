"""Build the baseline report that the transformer validates against."""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

from . import guards, schema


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
    }


def baseline_from_db(
    database: Path,
    facts: guards.DeviceFacts,
    *,
    app_id: str = guards.DEFAULT_APP_ID,
) -> dict:
    with schema.open_readonly(database) as connection:
        return build_baseline(connection, facts, app_id=app_id)


def write_baseline(path: Path, report: dict) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


def load_baseline(path: Path) -> dict:
    return json.loads(Path(path).read_text(encoding="utf-8"))
