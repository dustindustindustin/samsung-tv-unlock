"""Read-only SQLite helpers for the Home routing database.

The live TV database is never opened read-write here. The transformer copies a
captured database and edits the copy.
"""
from __future__ import annotations

import hashlib
import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

SQLITE_HEADER = b"SQLite format 3\x00"


class SchemaError(ValueError):
    """The file is not a usable SQLite database or its schema is unexpected."""


def looks_like_sqlite(path: Path) -> bool:
    path = Path(path)
    try:
        with path.open("rb") as handle:
            return handle.read(len(SQLITE_HEADER)) == SQLITE_HEADER
    except OSError:
        return False


@contextmanager
def open_readonly(path: Path) -> Iterator[sqlite3.Connection]:
    """Open a captured database without creating or modifying it."""
    path = Path(path)
    if not path.is_file():
        raise SchemaError(f"database not found: {path}")
    if not looks_like_sqlite(path):
        raise SchemaError(f"not a SQLite database: {path}")
    connection = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)
    connection.row_factory = sqlite3.Row
    try:
        yield connection
    finally:
        connection.close()


def integrity_check(connection: sqlite3.Connection) -> str:
    row = connection.execute("PRAGMA integrity_check").fetchone()
    result = str(row[0]) if row else ""
    if result.lower() != "ok":
        raise SchemaError(f"SQLite integrity_check failed: {result}")
    return result


def _quote(identifier: str) -> str:
    return '"' + identifier.replace('"', '""') + '"'


def schema_fingerprint(connection: sqlite3.Connection) -> str:
    """Hash the schema objects, not the data.

    This is the drift guard: a firmware update that changes a table, index, or
    trigger must invalidate the captured baseline.
    """
    rows = connection.execute(
        "SELECT type, name, tbl_name, sql FROM sqlite_master "
        "WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name"
    ).fetchall()
    payload = [list(row) for row in rows]
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def table_names(connection: sqlite3.Connection) -> list[str]:
    rows = connection.execute(
        "SELECT name FROM sqlite_master "
        "WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    ).fetchall()
    return [str(row[0]) for row in rows]


def columns(connection: sqlite3.Connection, table: str) -> list[str]:
    rows = connection.execute(f"PRAGMA table_info({_quote(table)})").fetchall()
    return [str(row[1]) for row in rows]


def has_rowid(connection: sqlite3.Connection, table: str) -> bool:
    try:
        connection.execute(f"SELECT rowid FROM {_quote(table)} LIMIT 1").fetchone()
        return True
    except sqlite3.OperationalError:
        return False


def table_rows(connection: sqlite3.Connection, table: str) -> list[dict]:
    """Return every row as a dict in a stable order.

    Tables with a rowid include it as ``rowid``; WITHOUT ROWID tables are read
    normally. This lets the transformer prove that nothing but the intended
    rows changed.
    """
    names = columns(connection, table)
    if not names:
        return []

    quoted = ", ".join(_quote(name) for name in names)
    if has_rowid(connection, table):
        cursor = connection.execute(
            f"SELECT rowid, {quoted} FROM {_quote(table)} ORDER BY rowid"
        )
    else:
        cursor = connection.execute(
            f"SELECT {quoted} FROM {_quote(table)} "
            f"ORDER BY {quoted}"
        )
    headers = [str(item[0]) for item in cursor.description]
    return [dict(zip(headers, row)) for row in cursor.fetchall()]


def logical_snapshot(connection: sqlite3.Connection) -> dict[str, list[dict]]:
    return {table: table_rows(connection, table) for table in table_names(connection)}
