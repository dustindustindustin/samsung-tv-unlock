"""Validation that must pass before the Home database is touched."""
from __future__ import annotations

import json
import re
from dataclasses import dataclass

HOME_KEY = "XF86Home"
STOCK_HOME_APPID = "com.samsung.tv.csfs"
DEFAULT_APP_ID = "tvunlock02.Launcher"

# The only device this plan is written for. H0 may record a different device in
# non-strict mode, but an apply must refuse it.
SUPPORTED_MODELS = frozenset({"QN85Q70AAFXZA"})
SUPPORTED_FIRMWARES = frozenset({"T-NKM2AKUC-2310.0"})

# Tizen app id: a 10-character package id, a dot, then the app name.
APP_ID_RE = re.compile(r"[A-Za-z0-9]{10}\.[A-Za-z0-9_.-]+\Z")


class GuardError(ValueError):
    """A safety precondition failed."""


@dataclass(frozen=True)
class DeviceFacts:
    model: str
    firmware: str
    duid: str = ""
    tizen: str = ""
    sdb_version: str = ""


@dataclass(frozen=True)
class HomeRule:
    appid: str
    key: str
    request: str | None
    target_selector: str
    args: str | None
    rowid: int | None = None
    on_selector: str | None = None
    longpress: str | None = None


def check_app_id(app_id: str) -> str:
    if not isinstance(app_id, str) or not APP_ID_RE.match(app_id):
        raise GuardError(
            "app id must look like a 10-character Tizen package plus '.' and an "
            f"app name (got {app_id!r})"
        )
    if ".." in app_id or "/" in app_id or "\\" in app_id:
        raise GuardError(f"unsafe app id: {app_id!r}")
    return app_id


def check_device(facts: DeviceFacts, *, strict: bool = True) -> DeviceFacts:
    if not facts.model:
        raise GuardError("device model is empty")
    if not facts.firmware:
        raise GuardError("firmware is empty; read it from the TV menu")
    if strict:
        if facts.model not in SUPPORTED_MODELS:
            raise GuardError(
                f"unsupported model {facts.model!r}; expected one of "
                f"{sorted(SUPPORTED_MODELS)}"
            )
        if facts.firmware not in SUPPORTED_FIRMWARES:
            raise GuardError(
                f"unsupported firmware {facts.firmware!r}; expected one of "
                f"{sorted(SUPPORTED_FIRMWARES)}"
            )
    return facts


def check_schema(actual: str, expected: str | None) -> str:
    if not expected:
        raise GuardError("baseline has no schema fingerprint")
    if actual != expected:
        raise GuardError(
            "database schema differs from the captured baseline; "
            "re-run the read-only probe on this firmware"
        )
    return actual


def _row(report: dict, table: str) -> list[dict]:
    value = report.get(table)
    if not isinstance(value, list):
        raise GuardError(f"baseline is missing the {table} table")
    if not all(isinstance(item, dict) for item in value):
        raise GuardError(f"baseline {table} must be a list of objects")
    return value


def home_rows(report: dict) -> list[dict]:
    """Every ``XF86Home`` row in a captured key_filter table."""
    rows = report.get("key_filter")
    if not isinstance(rows, list):
        return []
    return [
        row
        for row in rows
        if isinstance(row, dict) and row.get("key") == HOME_KEY
    ]


def is_unconditional_home(row: dict) -> bool:
    """A plain Home rule: no selector and no long-press qualifier.

    Stock firmware also ships conditional Home rules, such as a long-press
    handler scoped to one package. Those are not the normal Home route.
    """
    return not str(row.get("on_selector") or "").strip() and not str(
        row.get("longpress") or ""
    ).strip()


def select_home_rule(report: dict) -> dict | None:
    """Return the single unconditional Home rule, or None if ambiguous."""
    matches = [row for row in home_rows(report) if is_unconditional_home(row)]
    return matches[0] if len(matches) == 1 else None


def check_provenance(report: dict, *, require_verified: bool = False) -> dict | None:
    """Validate how a baseline was produced.

    A verified baseline comes from a checksummed probe snapshot. Missing
    provenance is tolerated for older captures unless the caller requires it.
    """
    provenance = report.get("provenance")
    if provenance is None:
        if require_verified:
            raise GuardError(
                "baseline has no provenance; rebuild it with "
                "`home baseline --snapshot <dir>`"
            )
        return None
    if not isinstance(provenance, dict):
        raise GuardError("baseline provenance must be an object")
    source = provenance.get("source")
    if not isinstance(source, str) or source not in {
        "probe",
        "snapshot",
        "manual",
        "unverified",
    }:
        raise GuardError(f"unknown baseline provenance source {source!r}")
    verified = provenance.get("verified")
    if not isinstance(verified, bool):
        raise GuardError("baseline provenance.verified must be true or false")
    for key in ("database_sha256", "manifest_sha256", "schema_hash"):
        value = provenance.get(key)
        if value and (
            not isinstance(value, str)
            or not re.fullmatch(r"[0-9a-f]{64}", value)
        ):
            raise GuardError(
                f"baseline provenance.{key} must be a 64-character hex digest"
            )
    if require_verified and not verified:
        raise GuardError(
            "baseline was not built from a verified snapshot; rebuild it with "
            "`home baseline --snapshot <dir>`"
        )
    return provenance


def check_baseline(report: dict) -> HomeRule:
    """Validate a captured baseline and return its stock Home rule."""
    if not isinstance(report, dict):
        raise GuardError("baseline must be an object")
    for key in ("schema_version", "model", "firmware", "schema_hash"):
        if not report.get(key):
            raise GuardError(f"baseline is missing {key}")

    check_device(
        DeviceFacts(str(report["model"]), str(report["firmware"])), strict=True
    )
    check_provenance(report)
    if not isinstance(report["schema_hash"], str) or not re.fullmatch(
        r"[0-9a-f]{64}", report["schema_hash"]
    ):
        raise GuardError("baseline schema_hash must be a 64-character hex digest")
    app_id = report.get("app_id")
    if app_id:
        check_app_id(str(app_id))

    key_filter = _row(report, "key_filter")
    matches = [row for row in key_filter if row.get("key") == HOME_KEY]
    unconditional = [row for row in matches if is_unconditional_home(row)]
    if len(unconditional) != 1:
        raise GuardError(
            f"expected exactly one unconditional {HOME_KEY!r} row in key_filter, "
            f"found {len(unconditional)} of {len(matches)} {HOME_KEY} rows"
        )
    row = unconditional[0]
    if row.get("appid") != STOCK_HOME_APPID:
        raise GuardError(
            f"{HOME_KEY!r} belongs to {row.get('appid')!r}, not "
            f"{STOCK_HOME_APPID!r}; refusing to touch an unknown rule"
        )
    target = row.get("target_selector")
    if not isinstance(target, str) or not target.startswith("package:"):
        raise GuardError(
            f"{HOME_KEY!r} target_selector is not a package selector: {target!r}"
        )
    rowid = row.get("rowid")
    if rowid is not None and not isinstance(rowid, int):
        raise GuardError(f"{HOME_KEY!r} rowid is not an integer: {rowid!r}")

    return HomeRule(
        appid=str(row["appid"]),
        key=HOME_KEY,
        request=row.get("request"),
        target_selector=target,
        args=row.get("args"),
        rowid=rowid,
        on_selector=row.get("on_selector"),
        longpress=row.get("longpress"),
    )


def check_managed_app(report: dict, app_id: str) -> dict | None:
    """Return the existing managed_app row for our app, if any."""
    check_app_id(app_id)
    rows = _row(report, "managed_app")
    matches = [row for row in rows if row.get("appid") == app_id]
    if len(matches) > 1:
        raise GuardError(f"managed_app contains {len(matches)} rows for {app_id}")
    return matches[0] if matches else None


def _home_signature(report: dict):
    rows = _row(report, "key_filter")
    matches = [row for row in rows if row.get("key") == HOME_KEY]
    if not matches:
        return "no XF86Home rows"
    fields = ("appid", "target_selector", "args", "on_selector", "longpress")
    return sorted(
        json.dumps({field: row.get(field) for field in fields}, sort_keys=True)
        for row in matches
    )


def check_drift(captured: dict, current: dict) -> list[str]:
    """Return every difference that invalidates a captured baseline.

    An empty list means ``current`` still describes the same device, schema, and
    stock Home rule. Callers must stop when the list is non-empty; a drifted
    baseline is not a licence to write.
    """
    problems: list[str] = []
    for key in ("model", "firmware", "schema_hash", "app_id"):
        if captured.get(key) != current.get(key):
            problems.append(
                f"{key} drifted: captured {captured.get(key)!r}, "
                f"current {current.get(key)!r}"
            )

    try:
        before = _home_signature(captured)
        after = _home_signature(current)
    except GuardError as exc:
        problems.append(str(exc))
    else:
        if before != after:
            problems.append(
                f"the {HOME_KEY} rule drifted: captured {before!r}, current {after!r}"
            )

    app_id = str(captured.get("app_id") or DEFAULT_APP_ID)
    try:
        before_app = check_managed_app(captured, app_id)
        after_app = check_managed_app(current, app_id)
    except GuardError as exc:
        problems.append(str(exc))
    else:
        if before_app != after_app:
            problems.append(
                f"managed_app {app_id} drifted: captured {before_app!r}, "
                f"current {after_app!r}"
            )
    return problems
