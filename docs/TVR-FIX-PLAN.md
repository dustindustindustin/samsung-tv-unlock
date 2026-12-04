# TVR Fix Plan & Progress Tracker

Phased plan to review and fix all 36 findings from
[`TV-READINESS-REVIEW-2026-12-03.md`](TV-READINESS-REVIEW-2026-12-03.md).
Phase order follows the report's §8 "Recommended fix order". This file is
updated as each phase lands; the progress log at the bottom is append-only.

## Baseline

| Item | Value |
|---|---|
| Source baseline commit | `8b260c8` (clean tree); report added in `7b762cb` |
| Current WGT SHA-256 | `3c5568085eb43e27f4eb0ab5ddb24321764f4eea2b0b7e121bfd74d5135d1ed4` — **must not be installed** (predates fixes) |
| Filter audit baseline | 43 raw → 42 isConsumer → 37 isCurated → 36 visible (report Appendix A) |
| Tests at baseline | `python -m unittest discover -s tests -t .` — 107 pass, all static |

After Phase 10: rebuild with `tools/build-windows.ps1 -Profile cleanhome-q70a`
(build only), record the new SHA-256 in this file, then run the device
checklist (report §7) with owner approval.

## Scope

- **In:** `apps/Launcher/`, `tools/`, `tests/`, `docs/`
- **Out:** `home/`, `experimental/`, quarantined Spotify/agent/installer paths
- **No TV contact.** Host-side verification only until Phase 10.

## Verification gate (after every phase)

```powershell
python -m unittest discover -s tests -t .
node --check apps/Launcher/main.js
python tools/secret-scan.py
# only when the WGT is rebuilt:
python tools/check-package.py build/CleanHome.wgt
```

## Phases

| # | Phase | Findings | Status |
|---|---|---|---|
| 1 | Modal OK path — one activation model, no activate-behind-modal | TVR-01 | ✅ fixed & verified |
| 2 | First-run bootstrap & dock resolution — no persisted demo seed; `defaultDock()` on real list; store normalization; fresh app-list lifecycle (TVR-07/09) | TVR-02, TVR-07, TVR-09, TVR-11, TVR-16, TVR-32 | ⬜ not started |
| 3 | App filters — explicit KEEP/DUPLICATE maps; no generic name-prefix dedupe; curation policy + e-Manual ID fix | TVR-03, TVR-17, TVR-30 | ⬜ not started |
| 4 | Grid viewport — clipped scroll region, clamped offsets, no overlap with clock/shelf/utilities; focus-state resets | TVR-04, TVR-15 | ⬜ not started |
| 5 | Deploy commands — package ID for `tizen run`, exit-code checks, installer/platform story | TVR-05, TVR-27, TVR-28 | ⬜ not started |
| 6 | Keys & TV integrations — register or remove color/media-key claims; HDMI scope decision; system app IDs | TVR-06, TVR-08, TVR-18 | ⬜ not started |
| 7 | Family-photo privacy — explicit opt-in on every path; `.gitignore` extension | TVR-10 | ⬜ not started |
| 8 | Polish — clock locale, empty-state OK, toast position, cache validation, wallpaper robustness, WGT hygiene, focus cue, background work, asset details; dead-code sweep (TVR-33) at the end | TVR-12, TVR-13, TVR-14, TVR-19, TVR-20, TVR-21, TVR-22, TVR-29, TVR-31, TVR-33, TVR-34, TVR-35, TVR-36 | ⬜ not started |
| 9 | Tests & package checks — headless behavior harness with Tizen mock, filter audit over the real snapshot, grid geometry, zero-byte/SVG/XML/icon checks in `check-package.py`, `node --check` in `test-home.ps1` | TVR-23 | ⬜ not started |
| 10 | Docs + rebuild — README/LAUNCHER-DESIGN/DEVICE-TEST accuracy, licensing notices, new WGT SHA-256, DUID note | TVR-24, TVR-25, TVR-26 | ⬜ not started |

Status legend: ⬜ not started · 🔧 in progress · ✅ fixed & verified · ⏸ blocked on owner decision

## Finding register (all 36)

| ID | Sev | Finding (one line) | Phase | Status |
|---|---|---|---|---|
| TVR-01 | P0 | OK in a modal also activates the screen behind it | 1 | ✅ fixed & verified (behavior tests A–D) |
| TVR-02 | P0 | First-run dock seeded from demo IDs → one-tile "Browser" dock on target | 2 | ⬜ |
| TVR-03 | P1 | Apple TV, Browser, YouTube TV silently missing from All apps | 3 | ⬜ |
| TVR-04 | P1 | All-apps grid scrolls over clock, shelf title, and utilities | 4 | ⬜ |
| TVR-05 | P1 | Deploy scripts pass app ID to `tizen run -p` (needs package ID) | 5 | ⬜ |
| TVR-06 | P1 | Color-key / media-key claims not backed by key registration | 6 | ⬜ |
| TVR-07 | P1 | App-list auto-refresh hook does not exist on Tizen 6.0 TV | 2 | ⬜ |
| TVR-08 | P1 | HDMI/source switching unproven and likely unreliable | 6 | ⬜ |
| TVR-09 | P1 | First-run `getAppsInfo()` freeze arrives 120 ms after first paint | 2 | ⬜ |
| TVR-10 | P1 | Unix deploy and installer auto-import private family photos | 7 | ⬜ |
| TVR-11 | P1 | Shelf labels stale after an app-list refresh | 2 | ⬜ |
| TVR-12 | P2 | Clock always 24-hour, even on `en-US` TV | 8 | ⬜ |
| TVR-13 | P2 | Empty-list "Press OK to try again" hint not wired | 8 | ⬜ |
| TVR-14 | P2 | Toasts overlap the dock; carousel toasts every 45 s | 8 | ⬜ |
| TVR-15 | P2 | Stale focus plate / chip / index state across render paths | 4 | ⬜ |
| TVR-16 | P2 | `defaultDock()` fills alphabetically, not the design's list | 2 | ⬜ |
| TVR-17 | P2 | "All apps" is curated, no show-all escape hatch, dead toggle code | 3 | ⬜ |
| TVR-18 | P2 | HDMI status stuck on "Checking…" after a VIDEOSOURCE error | 6 | ⬜ |
| TVR-19 | P2 | Corrupt cached app list throws during boot | 8 | ⬜ |
| TVR-20 | P2 | Wallpaper catalog `fetch()` under file:// unverified; no video poster | 8 | ⬜ |
| TVR-21 | P2 | Resume behavior with `background-support="disable"` unverified | 8 | ⬜ (device test) |
| TVR-22 | P2 | WGT contains `.tproject`, empty/unused icons, oversized icon.png | 8 | ⬜ |
| TVR-23 | P2 | Tests are static only; `check-package.py` misses SVG/zero-byte/XML/icon checks | 9 | ⬜ |
| TVR-24 | P2 | Docs describe unimplemented or untrue behavior | 10 | ⬜ |
| TVR-25 | P2 | Brand marks + Outfit font need redistribution review | 10 | ⬜ |
| TVR-26 | P2 | Current WGT predates fixes; new SHA-256 + DUID check required | 10 | ⬜ |
| TVR-27 | P3 | `install.py` not Windows-ready (paths, bash) | 5 | ⬜ |
| TVR-28 | P3 | `deploy-launcher.sh` defaults to a PROFILE that may not exist | 5 | ⬜ |
| TVR-29 | P3 | `safeIconPath`/`safeLocalAsset` allow absolute paths and `..` | 8 | ⬜ |
| TVR-30 | P3 | Curation noise; e-Manual hidden under the wrong ID | 3 | ⬜ |
| TVR-31 | P3 | Wallpaper edge cases: thumb-only check, double `on`, no `onerror` | 8 | ⬜ |
| TVR-32 | P3 | `adopt()` normalizes dock in memory but does not always save it | 2 | ⬜ |
| TVR-33 | P3 | Dead code / unused helpers and constants | 8 (end) | ⬜ |
| TVR-34 | P3 | Weak grid focus cue; low-contrast inactive text | 8 | ⬜ |
| TVR-35 | P3 | Background work: 10 s network poll, 15 s-late clock | 8 | ⬜ |
| TVR-36 | P3 | App-icon overflow from inherited transform; icon size | 8 | ⬜ |

## Open owner decisions (report §9)

| # | Question | Affects | Status |
|---|---|---|---|
| Q1 | Default dock list + fill policy for a fresh install | Phase 2 | ⬜ ask |
| Q2 | All-apps: show every consumer app, or stay curated (and what is the rule)? | Phase 3 | ⬜ ask |
| Q3 | Keep color-key shortcuts / add media keys, or remove both claims? | Phase 6 | ⬜ ask |
| Q4 | HDMI/source switching in scope? (`tvwindow` + privilege) or demote/remove? | Phase 6 | ⬜ ask |
| Q5 | Family photos: confirm opt-in-only on every platform; drop default path? | Phase 7 | ⬜ ask (report direction is clear: explicit-only) |
| Q6 | Clock: 24-hour only, or follow TV locale (12/24h)? | Phase 8 | ⬜ ask |
| Q7 | Accept launcher reload on resume (`background-support="disable"`)? | Phase 8 / device test | ⬜ note for device phase |
| Q8 | Confirm redistribution rights for brand marks + Outfit font? | Phase 10 | ⬜ ask |
| Q9 | Keep `install.py`/`installer/`, move to `experimental/`, or drop? | Phase 5 | ⬜ ask |

Decisions are asked in one batch before Phase 2; until answered, phases proceed
on the report's suggested fix directions and assumptions are flagged here.

## Progress log

- **2026-12-03** — Tracker created. Baseline verified: source at `8b260c8`
  (report commit `7b762cb` on top), clean tree, 107/107 static tests pass,
  `node --check apps/Launcher/main.js` clean. No files modified yet.

- **2026-12-04** — Phase 1 (TVR-01) fixed & verified. main.js: modal OK
  paths (wallOpen :1331-1338, controlsOpen :1346-1354) now set
  `state.suppressActivate` on a fresh press only (`!event.repeat`) before
  activating; main-path key 13 clears the stale flag on a fresh press
  (:1364) so held-OK repeats can't clear it, and the flag is consumed by
  the matching keyup (:1397-1400). New headless behavior harness
  `tests/launcher_behavior_harness.js` (Node vm sandbox, fake clock, stubbed
  DOM/Tizen) + Python wrapper `tests/test_launcher_behavior.py`; scenarios
  A–D cover fresh-OK-in-picker, controls launch, family hold single-toast,
  and suppressed-hold + self-heal. Gate: 111/111 tests pass (107 static +
  4 behavior), `node --check` clean, secret-scan clean. WGT not yet rebuilt.
