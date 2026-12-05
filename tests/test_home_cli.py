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

    def test_baseline_transform_and_verify(self):
        code, out, err = self.run_cli(
            [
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
        )
        self.assertEqual(code, 0, err)
        self.assertEqual(json.loads(out)["model"], "QN85Q70AAFXZA")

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

        snapshot = self.root / "snapshot"
        probe.collect(FakeAdapter(self.database), snapshot)
        code, out, err = self.run_cli(["verify", "--snapshot", str(snapshot)])
        self.assertEqual(code, 0, err)
        self.assertIn("snapshot: clean", out)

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
