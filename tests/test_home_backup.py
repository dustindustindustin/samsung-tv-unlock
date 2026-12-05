"""Tests for the offline recovery bundle. No TV required."""
import json
import tempfile
import unittest
from pathlib import Path

from home import backup, probe
from tests.home_fixtures import FakeAdapter, make_db


class BackupTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.database = make_db(self.root / "app-context.db")
        self.snapshot = self.root / "snapshot"
        probe.collect(FakeAdapter(self.database), self.snapshot)

    def tearDown(self):
        self._tmp.cleanup()

    def test_creates_a_verifiable_bundle(self):
        destination = self.root / "backup"
        manifest = backup.create(self.snapshot, destination, note="first copy")

        self.assertTrue((destination / "BACKUP.json").is_file())
        self.assertTrue((destination / "SHA256SUMS").is_file())
        self.assertTrue((destination / "db" / "app-context.db").is_file())
        self.assertTrue((destination / "baseline.json").is_file())
        self.assertTrue((destination / "vconf.json").is_file())
        self.assertEqual(manifest["note"], "first copy")
        self.assertEqual(
            manifest["database"]["sha256"],
            manifest["database"]["source_sha256"],
        )
        self.assertEqual(backup.verify(destination), [])

    def test_refuses_an_existing_destination(self):
        destination = self.root / "backup"
        backup.create(self.snapshot, destination)
        with self.assertRaises(backup.BackupError):
            backup.create(self.snapshot, destination)

    def test_refuses_an_unverified_snapshot(self):
        (self.snapshot / "db" / "app-context.db").write_bytes(b"not sqlite")
        with self.assertRaises(backup.BackupError):
            backup.create(self.snapshot, self.root / "backup")

    def test_detects_a_tampered_bundle(self):
        destination = self.root / "backup"
        backup.create(self.snapshot, destination)
        (destination / "baseline.json").write_text("{}\n", encoding="utf-8")
        errors = backup.verify(destination)
        self.assertTrue(any("baseline.json" in error for error in errors))

    def test_detects_a_tampered_database(self):
        destination = self.root / "backup"
        backup.create(self.snapshot, destination)
        (destination / "db" / "app-context.db").write_bytes(b"SQLite format 3\x00")
        errors = backup.verify(destination)
        self.assertTrue(
            any("app-context.db" in error or "database" in error for error in errors)
        )

    def test_bundle_does_not_copy_secrets(self):
        destination = self.root / "backup"
        backup.create(self.snapshot, destination)
        names = {path.name for path in destination.rglob("*") if path.is_file()}
        self.assertFalse(any(name.endswith(".p12") for name in names))
        self.assertNotIn("token.json", names)

    def test_copies_sidecars_when_present(self):
        (self.snapshot / "db" / "app-context.db-wal").write_bytes(b"wal")
        (self.snapshot / "db" / "app-context.db-shm").write_bytes(b"shm")
        destination = self.root / "backup"
        manifest = backup.create(self.snapshot, destination)
        self.assertEqual(manifest["database"]["sidecars"], ["-wal", "-shm"])
        self.assertTrue((destination / "db" / "app-context.db-wal").is_file())
        self.assertTrue((destination / "db" / "app-context.db-shm").is_file())
        self.assertEqual(backup.verify(destination), [])

    def test_missing_sidecar_is_reported(self):
        (self.snapshot / "db" / "app-context.db-wal").write_bytes(b"wal")
        destination = self.root / "backup"
        backup.create(self.snapshot, destination)
        (destination / "db" / "app-context.db-wal").unlink()
        errors = backup.verify(destination)
        self.assertTrue(any("app-context.db-wal" in error for error in errors))

    def test_verify_rejects_missing_sha256sums(self):
        destination = self.root / "backup"
        backup.create(self.snapshot, destination)
        (destination / "SHA256SUMS").unlink()
        errors = backup.verify(destination)
        self.assertTrue(any("SHA256SUMS" in error for error in errors))

    def test_verify_rejects_a_manifest_only_edit(self):
        destination = self.root / "backup"
        backup.create(self.snapshot, destination)
        manifest = json.loads((destination / "BACKUP.json").read_text(encoding="utf-8"))
        manifest["note"] = "edited"
        (destination / "BACKUP.json").write_text(json.dumps(manifest), encoding="utf-8")
        errors = backup.verify(destination)
        self.assertTrue(any("BACKUP.json" in error or "hash mismatch" in error for error in errors))

    def test_manifest_records_the_source_snapshot(self):
        destination = self.root / "backup"
        backup.create(self.snapshot, destination)
        manifest = json.loads(
            (destination / "BACKUP.json").read_text(encoding="utf-8")
        )
        self.assertEqual(manifest["source_snapshot"], str(self.snapshot))
        self.assertEqual(manifest["database"]["integrity"], "ok")


if __name__ == "__main__":
    unittest.main()
