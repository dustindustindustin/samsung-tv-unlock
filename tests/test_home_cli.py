"""End-to-end tests for the host-side CLI. No TV required."""
import json
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
from pathlib import Path

from home import baseline as baseline_mod
from home import cli, guards, probe
from tests.home_fixtures import FakeAdapter, make_db


class CliTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.database = make_db(self.root / "app-context.db")
        self.baseline = self.root / "baseline.json"
        self.candidate = self.root / "candidate.db"

    def tearDown(self):
        self._tmp.cleanup()

    def run_cli(self, argv):
        out, err = StringIO(), StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            code = cli.main(argv)
        return code, out.getvalue(), err.getvalue()

    def test_snapshot_baseline_transform_and_verify(self):
        snapshot = self.root / "snapshot"
        probe.collect(FakeAdapter(self.database), snapshot)

        code, out, err = self.run_cli(
            [
                "baseline",
                "--snapshot",
                str(snapshot),
                "--out",
                str(self.baseline),
            ]
        )
        self.assertEqual(code, 0, err)
        report = json.loads(out)
        self.assertEqual(report["model"], "QN85Q70AAFXZA")
        self.assertEqual(report["provenance"]["source"], "snapshot")
        self.assertTrue(report["provenance"]["verified"])
        self.assertEqual(
            report["provenance"]["database_sha256"],
            json.loads((snapshot / "MANIFEST.json").read_text(encoding="utf-8"))[
                "database"
            ]["sha256"],
        )

        code, out, err = self.run_cli(
            [
                "transform",
                "--source",
                str(self.database),
                "--output",
                str(self.candidate),
                "--baseline",
                str(self.baseline),
                "--diff-out",
                str(self.root / "diff.json"),
            ]
        )
        self.assertEqual(code, 0, err)
        self.assertTrue(self.candidate.is_file())

        code, out, err = self.run_cli(["verify", "--snapshot", str(snapshot)])
        self.assertEqual(code, 0, err)
        self.assertIn("snapshot: clean", out)

    def test_manual_baseline_requires_an_explicit_override(self):
        argv = [
            "baseline",
            "--db",
            str(self.database),
            "--out",
            str(self.baseline),
            "--model",
            "QN85Q70AAFXZA",
            "--firmware",
            "T-NKM2AKUC-2310.0",
        ]
        code, out, err = self.run_cli(argv)
        self.assertEqual(code, 2)
        self.assertIn("unverified baseline", err)

        code, out, err = self.run_cli([*argv, "--allow-unverified"])
        self.assertEqual(code, 0, err)
        report = json.loads(out)
        self.assertEqual(report["provenance"]["source"], "manual")
        self.assertFalse(report["provenance"]["verified"])

    def test_snapshot_baseline_refuses_a_different_app_id(self):
        snapshot = self.root / "snapshot"
        probe.collect(FakeAdapter(self.database), snapshot)
        code, out, err = self.run_cli(
            [
                "baseline",
                "--snapshot",
                str(snapshot),
                "--out",
                str(self.baseline),
                "--app-id",
                "otherpkg01.Launcher",
            ]
        )
        self.assertEqual(code, 2)
        self.assertIn("differs from the snapshot app id", err)

    def test_transform_refuses_an_unverified_baseline(self):
        facts = guards.DeviceFacts("QN85Q70AAFXZA", "T-NKM2AKUC-2310.0")
        baseline_mod.write_baseline(
            self.baseline, baseline_mod.baseline_from_db(self.database, facts)
        )
        code, out, err = self.run_cli(
            [
                "transform",
                "--source",
                str(self.database),
                "--output",
                str(self.candidate),
                "--baseline",
                str(self.baseline),
            ]
        )
        self.assertEqual(code, 2)
        self.assertIn("verified snapshot", err)

        code, out, err = self.run_cli(
            [
                "transform",
                "--source",
                str(self.database),
                "--output",
                str(self.candidate),
                "--baseline",
                str(self.baseline),
                "--allow-unverified-baseline",
            ]
        )
        self.assertEqual(code, 0, err)
        self.assertTrue(self.candidate.is_file())

    def test_guard_failure_returns_two(self):
        facts = guards.DeviceFacts("QN85Q70AAFXZA", "T-NKM2AKUC-2310.0")
        baseline_mod.write_baseline(
            self.baseline, baseline_mod.baseline_from_db(self.database, facts)
        )
        code, out, err = self.run_cli(
            [
                "transform",
                "--source",
                str(self.database),
                "--output",
                str(self.candidate),
                "--baseline",
                str(self.baseline),
                "--app-id",
                "bad;rm",
                "--allow-unverified-baseline",
            ]
        )
        self.assertEqual(code, 2)
        self.assertIn("error:", err)

    def test_verify_reports_tampering(self):
        snapshot = self.root / "snapshot"
        probe.collect(FakeAdapter(self.database), snapshot)
        (snapshot / "device.json").write_text("{}", encoding="utf-8")
        code, out, err = self.run_cli(["verify", "--snapshot", str(snapshot)])
        self.assertEqual(code, 1)
        self.assertIn("hash mismatch", err)

    def test_preflight_and_backup_round_trip(self):
        snapshot = self.root / "snapshot"
        probe.collect(FakeAdapter(self.database), snapshot)

        code, out, err = self.run_cli(
            [
                "preflight",
                "--snapshot",
                str(snapshot),
                "--json-out",
                str(self.root / "preflight.json"),
            ]
        )
        self.assertEqual(code, 0, err)
        self.assertIn("verdict: GO", out)
        self.assertTrue((self.root / "preflight.json").is_file())

        bundle = self.root / "bundle"
        code, out, err = self.run_cli(
            ["backup", "--snapshot", str(snapshot), "--out", str(bundle)]
        )
        self.assertEqual(code, 0, err)
        self.assertTrue((bundle / "BACKUP.json").is_file())

        code, out, err = self.run_cli(["check-backup", "--backup", str(bundle)])
        self.assertEqual(code, 0, err)
        self.assertIn("backup: clean", out)

    def test_preflight_returns_two_for_the_wrong_device(self):
        snapshot = self.root / "snapshot"
        probe.collect(FakeAdapter(self.database, model="UA65AU8000UXKE"), snapshot)
        code, out, err = self.run_cli(["preflight", "--snapshot", str(snapshot)])
        self.assertEqual(code, 2)
        self.assertIn("verdict: NO-GO", out)
        self.assertIn("unsupported model", out)


if __name__ == "__main__":
    unittest.main()
