"""Offline tests for the Home-rule transformer. No TV or Tizen tools needed."""
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from home import baseline as baseline_mod
from home import guards, schema, transform

APP = "tvunlock02.Launcher"
MODEL = "QN85Q70AAFXZA"
FIRMWARE = "T-NKM2AKUC-2310.0"


def make_db(path: Path, *, home_target="package:com.samsung.tv.csfs", home_args="entry_point:smarthub_key"):
    connection = sqlite3.connect(path)
    connection.executescript(
        """
        CREATE TABLE key_filter (
            appid TEXT NOT NULL,
            key TEXT NOT NULL,
            request TEXT,
            target_selector TEXT,
            args TEXT
        );
        CREATE TABLE managed_app (
            appid TEXT NOT NULL,
            ui_type TEXT,
            source TEXT
        );
        CREATE TABLE other (
            id INTEGER PRIMARY KEY,
            value TEXT
        );
        """
    )
    connection.execute(
        "INSERT INTO key_filter (appid, key, request, target_selector, args) "
        "VALUES (?, ?, ?, ?, ?)",
        ("com.samsung.tv.csfs", "XF86Home", "launch", home_target, home_args),
    )
    connection.execute(
        "INSERT INTO key_filter (appid, key, request, target_selector, args) "
        "VALUES (?, ?, ?, ?, ?)",
        ("com.samsung.tv.csfs", "XF86Back", "launch", "package:com.samsung.tv.csfs", None),
    )
    connection.execute(
        "INSERT INTO managed_app (appid, ui_type, source) VALUES (?, ?, ?)",
        ("com.samsung.tv.csfs", "partial", None),
    )
    connection.execute("INSERT INTO other (id, value) VALUES (1, 'keep me')")
    connection.commit()
    connection.close()


def make_baseline(database: Path) -> dict:
    facts = guards.DeviceFacts(MODEL, FIRMWARE, duid="TESTDUID")
    report = baseline_mod.baseline_from_db(database, facts)
    return baseline_mod.set_provenance(
        report, source="snapshot", verified=True
    )


class TransformTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.source = self.root / "app-context.db"
        make_db(self.source)
        self.baseline = make_baseline(self.source)

    def tearDown(self):
        self._tmp.cleanup()

    def output(self) -> Path:
        return self.root / "candidate.db"

    def test_applies_only_the_intended_rows(self):
        result = transform.transform(self.source, self.output(), self.baseline)
        self.assertTrue(result.applied)
        self.assertFalse(result.already_applied)
        self.assertEqual(result.source_sha256, transform.sha256(self.source))
        self.assertEqual(result.output_sha256, transform.sha256(self.output()))

        with schema.open_readonly(self.source) as connection:
            original = schema.logical_snapshot(connection)
        with schema.open_readonly(self.output()) as connection:
            changed = schema.logical_snapshot(connection)

        self.assertEqual(original["other"], changed["other"])
        home = [row for row in changed["key_filter"] if row["key"] == "XF86Home"][0]
        self.assertEqual(home["target_selector"], f"package:{APP}")
        self.assertIsNone(home["args"])
        back = [row for row in changed["key_filter"] if row["key"] == "XF86Back"][0]
        self.assertEqual(back["target_selector"], "package:com.samsung.tv.csfs")

        added = [row for row in changed["managed_app"] if row["appid"] == APP]
        self.assertEqual(len(added), 1)
        self.assertIsNone(added[0]["ui_type"])

        diff = json.loads(json.dumps(result.as_dict()))
        self.assertEqual(diff["key_filter"]["after"]["target_selector"], f"package:{APP}")

    def test_applies_with_a_conditional_home_rule(self):
        connection = sqlite3.connect(self.source)
        connection.execute("ALTER TABLE key_filter ADD COLUMN on_selector TEXT")
        connection.execute("ALTER TABLE key_filter ADD COLUMN longpress TEXT")
        connection.execute(
            "INSERT INTO key_filter "
            "(appid, key, request, target_selector, args, on_selector, longpress) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            (
                "org.tizen.remote-management",
                "XF86Home",
                "launch",
                "package:org.tizen.remote-management",
                None,
                "~with-package:org.tizen.remote-management",
                "5300",
            ),
        )
        connection.commit()
        connection.close()
        self.baseline = make_baseline(self.source)

        result = transform.transform(self.source, self.output(), self.baseline)
        self.assertTrue(result.applied)

        with schema.open_readonly(self.output()) as connection:
            rows = schema.table_rows(connection, "key_filter")
        rules = [row for row in rows if row["key"] == "XF86Home"]
        self.assertEqual(len(rules), 2)
        normal = [row for row in rules if not row["on_selector"]][0]
        conditional = [row for row in rules if row["on_selector"]][0]
        self.assertEqual(normal["target_selector"], f"package:{APP}")
        self.assertEqual(
            conditional["target_selector"], "package:org.tizen.remote-management"
        )

    def test_ignores_an_inactive_journal_on_the_copy(self):
        sidecar = Path(str(self.source) + "-journal")
        sidecar.write_bytes(b"\x00" * 512)
        result = transform.transform(self.source, self.output(), self.baseline)
        self.assertTrue(result.applied)
        self.assertTrue(sidecar.exists(), "the source capture must not be modified")

    def test_is_idempotent(self):
        first = transform.transform(self.source, self.output(), self.baseline)
        second = transform.transform(self.output(), self.root / "second.db", self.baseline)
        self.assertTrue(first.applied)
        self.assertTrue(second.already_applied)
        self.assertFalse(second.applied)
        self.assertEqual(second.source_sha256, second.output_sha256)
        self.assertEqual(
            transform.sha256(self.output()), transform.sha256(self.root / "second.db")
        )

    def test_rejects_missing_home_rule(self):
        connection = sqlite3.connect(self.source)
        connection.execute("DELETE FROM key_filter WHERE key = 'XF86Home'")
        connection.commit()
        connection.close()
        with self.assertRaises(transform.TransformError):
            transform.transform(self.source, self.output(), self.baseline)

    def test_rejects_duplicate_home_rule(self):
        connection = sqlite3.connect(self.source)
        connection.execute(
            "INSERT INTO key_filter (appid, key, request, target_selector, args) "
            "VALUES (?, ?, ?, ?, ?)",
            ("com.samsung.tv.csfs", "XF86Home", "launch", "package:com.samsung.tv.csfs", None),
        )
        connection.commit()
        connection.close()
        with self.assertRaises(transform.TransformError):
            transform.transform(self.source, self.output(), self.baseline)

    def test_rejects_a_changed_baseline(self):
        connection = sqlite3.connect(self.source)
        connection.execute(
            "UPDATE key_filter SET target_selector = 'package:someone.else' "
            "WHERE key = 'XF86Home'"
        )
        connection.commit()
        connection.close()
        with self.assertRaises(transform.TransformError):
            transform.transform(self.source, self.output(), self.baseline)

    def test_rejects_schema_drift(self):
        baseline = dict(self.baseline)
        baseline["schema_hash"] = "0" * 64
        with self.assertRaises(guards.GuardError):
            transform.transform(self.source, self.output(), baseline)

    def test_normalizes_a_wal_database(self):
        connection = sqlite3.connect(self.source)
        connection.execute("PRAGMA journal_mode=WAL")
        connection.close()
        result = transform.transform(self.source, self.output(), self.baseline)
        self.assertTrue(result.applied)
        with schema.open_readonly(self.output()) as connection:
            mode = connection.execute("PRAGMA journal_mode").fetchone()[0]
        self.assertEqual(mode, "delete")

    def test_rejects_an_app_id_that_differs_from_the_baseline(self):
        with self.assertRaises(transform.TransformError):
            transform.transform(self.source, self.output(), self.baseline,
                                 app_id="tvunlock09.Launcher")

    def test_rejects_an_unverified_baseline_by_default(self):
        baseline = baseline_mod.baseline_from_db(
            self.source, guards.DeviceFacts(MODEL, FIRMWARE, duid="TESTDUID")
        )
        with self.assertRaises(guards.GuardError):
            transform.transform(self.source, self.output(), baseline)
        self.assertFalse(self.output().exists())

    def test_allows_an_unverified_baseline_only_on_request(self):
        baseline = baseline_mod.baseline_from_db(
            self.source, guards.DeviceFacts(MODEL, FIRMWARE, duid="TESTDUID")
        )
        result = transform.transform(
            self.source,
            self.output(),
            baseline,
            require_verified_baseline=False,
        )
        self.assertTrue(result.applied)

    def test_rejects_a_foreign_owner_even_when_already_applied(self):
        connection = sqlite3.connect(self.source)
        connection.execute(
            "UPDATE key_filter SET appid = 'org.tizen.remote-management', "
            "target_selector = ? WHERE key = 'XF86Home'",
            (f"package:{APP}",),
        )
        connection.commit()
        connection.close()
        with self.assertRaises(transform.TransformError):
            transform.transform(self.source, self.output(), self.baseline)

    def test_rejects_an_empty_ui_type(self):
        connection = sqlite3.connect(self.source)
        connection.execute(
            "INSERT INTO managed_app (appid, ui_type, source) VALUES (?, ?, ?)",
            (APP, "", None),
        )
        connection.commit()
        connection.close()
        self.baseline = make_baseline(self.source)
        with self.assertRaises(transform.TransformError):
            transform.transform(self.source, self.output(), self.baseline)

    def test_refuses_to_overwrite_output_without_force(self):
        self.output().write_bytes(b"existing")
        with self.assertRaises(transform.TransformError):
            transform.transform(self.source, self.output(), self.baseline)
        result = transform.transform(
            self.source, self.output(), self.baseline, force=True
        )
        self.assertTrue(result.applied)

    def test_rejects_unknown_app_id(self):
        with self.assertRaises(guards.GuardError):
            transform.transform(self.source, self.output(), self.baseline, app_id="bad;rm")

    def test_rejects_unsupported_device(self):
        baseline = dict(self.baseline)
        baseline["model"] = "UA65AU8000UXKE"
        with self.assertRaises(guards.GuardError):
            transform.transform(self.source, self.output(), baseline)

    def test_dry_run_leaves_no_output(self):
        result = transform.transform(
            self.source, self.output(), self.baseline, dry_run=True
        )
        self.assertTrue(result.applied)
        self.assertFalse(self.output().exists())
        self.assertFalse(self.output().with_name(self.output().name + ".tmp").exists())

    def test_preserves_extra_columns(self):
        connection = sqlite3.connect(self.source)
        connection.execute("ALTER TABLE key_filter ADD COLUMN note TEXT")
        connection.execute("UPDATE key_filter SET note = 'keep' WHERE key = 'XF86Home'")
        connection.commit()
        connection.close()
        self.baseline = make_baseline(self.source)
        transform.transform(self.source, self.output(), self.baseline)
        with schema.open_readonly(self.output()) as connection:
            row = connection.execute(
                "SELECT note FROM key_filter WHERE key = 'XF86Home'"
            ).fetchone()
        self.assertEqual(row[0], "keep")

    def test_existing_managed_app_is_accepted(self):
        connection = sqlite3.connect(self.source)
        connection.execute(
            "INSERT INTO managed_app (appid, ui_type, source) VALUES (?, ?, ?)",
            (APP, None, None),
        )
        connection.commit()
        connection.close()
        self.baseline = make_baseline(self.source)
        result = transform.transform(self.source, self.output(), self.baseline)
        self.assertTrue(result.applied)
        with schema.open_readonly(self.output()) as connection:
            rows = connection.execute(
                "SELECT appid, ui_type FROM managed_app WHERE appid = ?", (APP,)
            ).fetchall()
        self.assertEqual([tuple(row) for row in rows], [(APP, None)])


if __name__ == "__main__":
    unittest.main()
