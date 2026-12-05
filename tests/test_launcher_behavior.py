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
        # Fresh storage + the sanitized 43-app fixture: the dock must be the Q1
        # preferred apps that are installed plus alphabetical curated fill —
        # never a Browser-only stale seed. Apple TV/Browser/YouTube TV must be
        # visible in All apps, and every dock tile must be removable there.
        self.scenario("E")

    def test_scenario_f_edit_home_keeps_dock_hidden(self):
        # Toggling an app in Edit Home must not unhide the home dock behind the
        # grid.
        self.scenario("F")

    def test_scenario_g_hold_reorder_does_not_lock_on_repeat(self):
        # Repeats during a hold enter reorder but never lock it; a fresh OK
        # locks, and no app launches.
        self.scenario("G")

    def test_scenario_h_back_cancels_reorder_and_timer(self):
        # Back cancels reorder, clears the pending 600 ms timer, and does not
        # activate the dock when the held OK is released.
        self.scenario("H")

    def test_scenario_i_cold_boot_failure_is_retryable(self):
        # A cold getAppsInfo failure renders the utility row and the retry
        # hint; OK retries the fetch instead of doing nothing.
        self.scenario("I")

    def test_scenario_j_empty_first_boot_does_not_seed(self):
        # An empty first response must not persist an empty dock; a later boot
        # with the real list still gets the default dock.
        self.scenario("J")

    def test_scenario_k_grid_scroll_clamps(self):
        # The grid transform must not exceed the clipped viewport.
        self.scenario("K")

    def test_scenario_r_repeatless_modal_hold(self):
        # The modal guard must not depend on KeyboardEvent.repeat.
        self.scenario("R")

    def test_scenario_o_videosource_error_is_visible(self):
        # A failed VIDEOSOURCE read shows "Unavailable", not a permanent
        # "Checking…".
        self.scenario("O")

    def test_scenario_p_hdmi_status_and_tvwindow_switch(self):
        # Connected/disconnected ports are distinguished; selecting one calls
        # tvwindow.setSource and then opens Samsung's viewer.
        self.scenario("P")

    def test_scenario_q_hdmi_falls_back_to_sources(self):
        # A setSource failure opens the stock Sources picker and explains it.
        self.scenario("Q")

    def test_scenario_s_empty_list_utilities_remain_reachable(self):
        # Settings still opens when the app list is empty; only list-dependent
        # utilities retry the fetch.
        self.scenario("S")

    def test_scenario_t_visibility_retries_cacheless_boot(self):
        # Returning to the foreground retries a cold failure with no cache.
        self.scenario("T")

    def test_scenario_u_fetch_timeout_is_retryable(self):
        # A hung getAppsInfo times out and OK retries it.
        self.scenario("U")

    def test_scenario_v_grid_header_and_row_safe_focus(self):
        # The All apps header is visible and left/right stops at row edges.
        self.scenario("V")


if __name__ == "__main__":
    unittest.main()
