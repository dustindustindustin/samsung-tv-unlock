"""Offline transformation of a captured Home routing database.

This module never talks to a TV. It takes a captured database and a baseline
report, produces a candidate copy, and proves that only the intended rows
changed.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import sqlite3
import tempfile
from dataclasses import dataclass
from pathlib import Path

from . import guards, schema

SIDECARS = ("-journal", "-wal", "-shm")
KEY_FILTER_FIELDS = frozenset({"target_selector", "args"})


class TransformError(ValueError):
    """The captured database is not safe to transform."""


@dataclass(frozen=True)
class TransformResult:
    applied: bool
    already_applied: bool
    source_sha256: str
    output_sha256: str
    diff: dict

    def as_dict(self) -> dict:
        return {
            "applied": self.applied,
            "already_applied": self.already_applied,
            "source_sha256": self.source_sha256,
            "output_sha256": self.output_sha256,
            **self.diff,
        }


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _same(left, right) -> bool:
    return (left or "") == (right or "")


def _clear_sidecars(path: Path) -> None:
    """Remove inactive sidecars from the normalized *copy* only.

    SQLite consumes a hot journal/WAL when the copy is opened. A sidecar that
    still exists afterwards is inactive (or already checkpointed), so deleting
    it from the private copy is safe. The source capture is never touched.
    """
    for suffix in SIDECARS:
        sidecar = Path(str(path) + suffix)
        if sidecar.exists():
            sidecar.unlink()


def _normalize_source(source: Path, workdir: Path) -> Path:
    """Copy the captured DB and its sidecars, then make a clean DELETE-mode copy.

    The live TV database is never touched. A WAL or hot journal is recovered on
    the copy, so the transformer always sees one consistent database.
    """
    normalized = workdir / "app-context.db"
    shutil.copy2(source, normalized)
    os.chmod(normalized, 0o600)
    for suffix in SIDECARS:
        sidecar = Path(str(source) + suffix)
        if sidecar.exists():
            shutil.copy2(sidecar, Path(str(normalized) + suffix))

    connection = sqlite3.connect(str(normalized))
    try:
        try:
            connection.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        except sqlite3.OperationalError:
            pass
        connection.execute("PRAGMA journal_mode=DELETE")
        connection.commit()
        schema.integrity_check(connection)
    except sqlite3.DatabaseError as exc:
        raise TransformError(f"cannot normalize the captured database: {exc}") from exc
    finally:
        connection.close()

    _clear_sidecars(normalized)
    with schema.open_readonly(normalized) as connection:
        schema.integrity_check(connection)
    return normalized


def _require_schema(connection: sqlite3.Connection) -> None:
    key_filter = set(schema.columns(connection, "key_filter"))
    managed_app = set(schema.columns(connection, "managed_app"))
    missing_key = {"appid", "key", "target_selector", "args"} - key_filter
    missing_app = {"appid", "ui_type", "source"} - managed_app
    if missing_key:
        raise TransformError(
            "key_filter is missing required columns: " + ", ".join(sorted(missing_key))
        )
    if missing_app:
        raise TransformError(
            "managed_app is missing required columns: "
            + ", ".join(sorted(missing_app))
        )
    if not schema.has_rowid(connection, "key_filter"):
        raise TransformError("key_filter has no rowid; this schema is not supported")
    if not schema.has_rowid(connection, "managed_app"):
        raise TransformError("managed_app has no rowid; this schema is not supported")


def _find_rule(rows: list[dict]) -> dict:
    matches = [row for row in rows if row.get("key") == guards.HOME_KEY]
    unconditional = [row for row in matches if guards.is_unconditional_home(row)]
    if len(unconditional) != 1:
        raise TransformError(
            f"expected exactly one unconditional {guards.HOME_KEY!r} row, "
            f"found {len(unconditional)} of {len(matches)}"
        )
    return unconditional[0]


def _rows_by_rowid(rows: list[dict]) -> dict[int, dict]:
    result: dict[int, dict] = {}
    for row in rows:
        rowid = row.get("rowid")
        if not isinstance(rowid, int):
            raise TransformError("table row is missing an integer rowid")
        result[rowid] = row
    return result


def _verify_key_filter(
    before: list[dict], after: list[dict], target_rowid: int, desired_target: str
) -> None:
    before_rows = _rows_by_rowid(before)
    after_rows = _rows_by_rowid(after)
    if set(before_rows) != set(after_rows):
        raise TransformError("key_filter row set changed unexpectedly")

    for rowid, old in before_rows.items():
        new = after_rows[rowid]
        if rowid != target_rowid:
            if old != new:
                raise TransformError(
                    f"unrelated key_filter row {rowid} changed unexpectedly"
                )
            continue
        for name in old:
            if name in KEY_FILTER_FIELDS:
                continue
            if old.get(name) != new.get(name):
                raise TransformError(
                    f"key_filter row {rowid} column {name!r} changed unexpectedly"
                )
        if new.get("target_selector") != desired_target:
            raise TransformError("Home rule did not receive the desired target")
        if new.get("args") not in (None, ""):
            raise TransformError("Home rule args were not cleared")


def _verify_managed_app(
    before: list[dict], after: list[dict], app_id: str, existed: bool
) -> None:
    before_rows = _rows_by_rowid(before)
    after_rows = _rows_by_rowid(after)

    if existed:
        if before_rows != after_rows:
            raise TransformError("managed_app changed unexpectedly")
        return

    added = set(after_rows) - set(before_rows)
    removed = set(before_rows) - set(after_rows)
    if removed or len(added) != 1:
        raise TransformError("managed_app row set changed unexpectedly")
    for rowid, old in before_rows.items():
        if after_rows[rowid] != old:
            raise TransformError(
                f"unrelated managed_app row {rowid} changed unexpectedly"
            )
    new_row = after_rows[next(iter(added))]
    if new_row.get("appid") != app_id:
        raise TransformError("managed_app inserted the wrong app id")
    if new_row.get("ui_type") not in (None, ""):
        raise TransformError("managed_app ui_type must be NULL for a full-screen app")


def _verify_unchanged_tables(
    before: dict[str, list[dict]], after: dict[str, list[dict]]
) -> None:
    if set(before) != set(after):
        raise TransformError("the set of database tables changed")
    for table in before:
        if table in ("key_filter", "managed_app"):
            continue
        if before[table] != after[table]:
            raise TransformError(f"unrelated table {table!r} changed unexpectedly")


def transform(
    source: Path,
    output: Path,
    baseline: dict,
    *,
    app_id: str | None = None,
    dry_run: bool = False,
    force: bool = False,
    require_verified_baseline: bool = True,
) -> TransformResult:
    """Create ``output`` from ``source`` with the Home rule pointing at ``app_id``.

    The source is never modified. On any validation failure the candidate file
    is removed and ``TransformError`` is raised. ``app_id`` defaults to the
    baseline's recorded app id; an explicit different value is refused. A
    baseline that did not come from a verified snapshot is refused unless the
    caller explicitly allows it.
    """
    source = Path(source)
    output = Path(output)
    rule = guards.check_baseline(baseline)
    guards.check_provenance(baseline, require_verified=require_verified_baseline)
    baseline_app = str(baseline.get("app_id") or "")
    if not app_id:
        app_id = baseline_app or guards.DEFAULT_APP_ID
    guards.check_app_id(app_id)
    if baseline_app and app_id != baseline_app:
        raise TransformError(
            f"app id {app_id!r} differs from the baseline app id {baseline_app!r}"
        )

    if source.resolve() == output.resolve():
        raise TransformError("source and output must be different files")
    if output.exists() and not force:
        raise TransformError(f"output already exists: {output} (use --force to replace)")
    if not schema.looks_like_sqlite(source):
        raise TransformError(f"source is not a SQLite database: {source}")
    source_hash = sha256(source)

    workdir = Path(tempfile.mkdtemp(prefix="cleanhome-transform-"))
    try:
        normalized = _normalize_source(source, workdir)

        with schema.open_readonly(normalized) as connection:
            schema.integrity_check(connection)
            actual_schema = schema.schema_fingerprint(connection)
            guards.check_schema(actual_schema, str(baseline.get("schema_hash") or ""))
            _require_schema(connection)
            before = schema.logical_snapshot(connection)

        rule_row = _find_rule(before["key_filter"])
        desired_target = f"package:{app_id}"
        already = (
            rule_row.get("target_selector") == desired_target
            and rule_row.get("args") in (None, "")
        )
        stock_match = (
            rule_row.get("appid") == rule.appid
            and rule_row.get("target_selector") == rule.target_selector
            and _same(rule_row.get("args"), rule.args)
        )
        if rule_row.get("appid") != rule.appid:
            raise TransformError(
                "current Home rule is owned by a different component; refusing to write"
            )
        if not stock_match and not already:
            raise TransformError(
                "current Home rule differs from the captured baseline; refusing to write"
            )

        existing = [row for row in before["managed_app"] if row.get("appid") == app_id]
        if len(existing) > 1:
            raise TransformError(f"managed_app contains multiple rows for {app_id}")
        if existing and existing[0].get("ui_type") is not None:
            raise TransformError("managed_app already has a non-NULL ui_type")

        no_op = already and bool(existing)
        output.parent.mkdir(parents=True, exist_ok=True)
        candidate = output.with_name(output.name + ".tmp")
        candidate.unlink(missing_ok=True)
        try:
            shutil.copy2(normalized, candidate)
        except Exception:
            candidate.unlink(missing_ok=True)
            raise

        try:
            if no_op:
                after = before
            else:
                connection = sqlite3.connect(str(candidate))
                connection.row_factory = sqlite3.Row
                try:
                    connection.execute("PRAGMA journal_mode=DELETE")
                    connection.execute("BEGIN IMMEDIATE")
                    cursor = connection.execute(
                        'UPDATE "key_filter" SET "target_selector" = ?, "args" = ? '
                        "WHERE rowid = ?",
                        (desired_target, None, rule_row["rowid"]),
                    )
                    if cursor.rowcount != 1:
                        raise TransformError("Home rule update did not affect one row")
                    if not existing:
                        connection.execute(
                            'INSERT INTO "managed_app" ("appid", "ui_type", "source") '
                            "VALUES (?, ?, ?)",
                            (app_id, None, None),
                        )
                    connection.commit()
                    schema.integrity_check(connection)
                    after = schema.logical_snapshot(connection)
                finally:
                    connection.close()
                _clear_sidecars(candidate)

            _verify_key_filter(
                before["key_filter"],
                after["key_filter"],
                rule_row["rowid"],
                desired_target,
            )
            _verify_managed_app(
                before["managed_app"], after["managed_app"], app_id, bool(existing)
            )
            _verify_unchanged_tables(before, after)

            after_rule = next(
                row
                for row in after["key_filter"]
                if row.get("rowid") == rule_row["rowid"]
            )
            after_app = next(
                (row for row in after["managed_app"] if row.get("appid") == app_id),
                None,
            )
            diff = {
                "app_id": app_id,
                "schema_hash": actual_schema,
                "key_filter": {
                    "before": rule_row,
                    "after": after_rule,
                },
                "managed_app": {
                    "before": existing[0] if existing else None,
                    "after": after_app,
                },
            }
            result = TransformResult(
                applied=not no_op,
                already_applied=no_op,
                source_sha256=source_hash,
                output_sha256=sha256(candidate),
                diff=diff,
            )

            if dry_run:
                candidate.unlink(missing_ok=True)
            else:
                os.replace(candidate, output)
            return result
        except Exception:
            candidate.unlink(missing_ok=True)
            raise
    finally:
        shutil.rmtree(workdir, ignore_errors=True)


def write_diff(path: Path, result: TransformResult) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_name(path.name + ".tmp")
    temp.write_text(json.dumps(result.as_dict(), indent=2) + "\n", encoding="utf-8")
    os.replace(temp, path)
