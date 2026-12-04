"""Behavior tests for the launcher (TVR-01, TVR-02 regressions).

Runs the Node headless harness, which executes the real apps/Launcher/main.js
in a vm sandbox with stubbed DOM / Tizen / clock and drives remote-control
key sequences. Python only wraps it: one subprocess per test module run is
avoided by running the harness once in setUpClass and reading its single-line
JSON verdict from stdout.

Skipped when Node.js is not installed.
"""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HARNESS = ROOT / "tests" / "launcher_behavior_harness.js"


def run_harness():
    proc = subprocess.run(
        [shutil.which("node"), str(HARNESS)],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        timeout=120,
    )
    if proc.returncode != 0:
        raise AssertionError(
            "harness exited %d\nstdout: %s\nstderr: %s"
            % (proc.returncode, proc.stdout.strip(), proc.stderr.strip())
        )
    line = next((l for l in proc.stdout.splitlines() if l.strip()), "")
    try:
        return json.loads(line)
    except ValueError:
        raise AssertionError(
            "harness did not print a JSON verdict\nstdout: %s" % proc.stdout.strip()
        )


@unittest.skipIf(shutil.which("node") is None, "Node.js is not installed")
class LauncherBehaviorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.verdict = run_harness()

    def scenario(self, name):
        result = self.verdict.get("scenarios", {}).get(name)
        self.assertIsNotNone(result, "harness reported no result for %s" % name)
        self.assertTrue(
            result["ok"],
            "scenario %s failed: %s" % (name, "; ".join(result["failures"])),
        )

    def test_scenario_a_wallpicker_ok(self):
        # Fresh OK opens the picker; a second fresh OK activates wallpaper 0
        # ("Off") and closes it. No app launches anywhere in the sequence.
        self.scenario("A")

    def test_scenario_b_controls_settings_launch(self):
        # Controls open at index 0; Down x7 reaches Settings; OK launches
        # org.tizen.menu exactly once and closes the controls immediately.
        self.scenario("B")

    def test_scenario_c_family_hold_single_toast(self):
        # A physical hold (press + auto-repeats + one release) on the
        # family-carousel item fires exactly one toast, keeps the controls
        # open, launches nothing, and never enables the carousel.
        self.scenario("C")

    def test_scenario_d_suppressed_hold_and_self_heal(self):
        # A hold that closes the picker must not activate the screen behind it
        # (held-OK repeats on the main path do not clear suppressActivate); a
        # later fresh press clears the stale flag and activates dock[0] once.
        self.scenario("D")

    def test_scenario_e_snapshot_fresh_install_dock(self):
        # Fresh storage + the real TV's 43-app snapshot list: the dock must be
        # the Q1 preferred apps that are installed plus alphabetical consumer
        # fill — never a Browser-only stale seed. Plex is skipped (not
        # installed on this TV).
        self.scenario("E")


if __name__ == "__main__":
    unittest.main()
