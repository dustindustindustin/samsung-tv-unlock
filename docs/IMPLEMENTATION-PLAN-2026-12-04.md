# Implementation plan — 2026-12-04 (updated 2026-12-05)

Plan for the findings in
[`QUALITY-REVIEW-2026-12-04.md`](archive/QUALITY-REVIEW-2026-12-04.md). Work is
host-side only; no TV contact. Each phase must leave the host gate green.

## Gate

```powershell
python -m unittest discover -s tests -t . -v
node --check apps/Launcher/main.js
node --check tests/launcher_behavior_harness.js
python tools/secret-scan.py
python -m compileall -q home tools tests
```

Only rebuild/inspect a `.wgt` when the phase is complete.

## Phases

| # | Phase | Review IDs | Status |
|---|---|---|---|
| 1 | Portable behavior harness + new scenarios | QR-03, QR-05, test gaps | ✅ |
| 2 | Launcher key/view/lifecycle fixes | QR-01, QR-02, QR-04…QR-13, QR-15 | ✅ |
| 3 | Curation, grid viewport, key registration | TVR-03, TVR-04, TVR-06, TVR-30 | ✅ |
| 4 | Build/deploy/secret-scan tooling | T-01…T-08, T-10, T-14, T-16 | ✅ T-01…T-08, T-10, T-14, T-16; T-11/T-12/T-15 remain experimental-only |
| 5 | Home verification/integrity | H-01…H-09, H-12 | ✅ core; H-05 provenance binding done |
| 6 | Documentation sync + final gate | DOC-01…DOC-15, TVR-24 | ✅ docs; WGT rebuilt |
| 7 | Follow-up P2/P3 batch (path safety, wallpapers, icon, focus, poll, installer relocation) | TVR-20, TVR-22, TVR-27, TVR-29, TVR-31, TVR-34, TVR-35, TVR-36 | ✅ |
| 8 | Next-sprint correctness: family-catalogue sync, reorder persistence, tvwindow input path + status error state, All apps header/no-wrap, fetch/visibility robustness | TVR-08 (host), TVR-18, follow-up bugs | ✅ host-side; HDMI device proof still open |
| 9 | Lifecycle follow-ups: carousel restore order, empty-refresh cache safety, loading-key guard, complete harness coverage | follow-up bugs; test gaps | ✅ host-side |

Deferred deliberately: **device proof** of HDMI/source switching and the
system app-IDs still needs the TV (TVR-08), the resume/reload check (TVR-21)
needs the device, and the Home write path (H-10/H-11) remains gated. The
`tvwindow` host path is implemented and harness-covered; it is not called
“fixed” until the checklist proves it. These are documented as open rather
than silently closed.

## Phase 1 — test foundation

- Move the 43-app fixture out of the gitignored `snapshots/` tree into
  `tests/fixtures/` (app titles + Tizen IDs only; no DUID/IP/DB data).
- Make the harness skip scenario E cleanly if the fixture is absent, and keep
  A–D independent.
- Add scenarios:
  - modal hold/release with `event.repeat` omitted;
  - reorder enter/move/lock and Back-cancel;
  - Edit Home dock visibility;
  - cold-boot `getAppsInfo` failure (utilities present, retry reachable);
  - empty first boot then a real list (default dock applied);
  - grid scroll clamp using a 39-app fixture;
  - dock ⊆ grid invariant.

## Phase 2 — launcher correctness

- `defaultDock()` fills from the curated/visible set and never from Settings.
- `resolveDock()` drops apps that cannot be managed in Edit Home.
- Replace the OK/repeat model with a keyup-owned modal action plus an explicit
  “OK is down” latch, independent of `event.repeat`.
- While reordering, only a fresh OK may lock; ignore all repeats.
- Clear the hold timer on Back/cancel/showHome/modal open.
- Do not unhide the dock while the grid is open.
- Do not persist a first-run dock for an empty app list.
- Render the utilities before the first fetch; wire the empty/error OK retry;
  hide the “Press OK” hint during loading.
- Guard `play()` promises; add an in-flight fetch guard; clamp indexes after an
  app-list refresh; toast refresh errors instead of covering a usable cache.
- Remove the dead rail/`USER_IDS`/`__toggle`/`setGlow`/plate code.

## Phase 3 — curation, grid, keys

- `KEEP_IDS`: Apple TV + Browser; explicit duplicate map for the Cobalt YouTube
  wrapper; keep YouTube TV visible; add the real e-Manual ID to `HIDE_IDS`.
- Add a filter-audit assertion against the fixture: the intended visible set,
  including Apple TV/Browser/YouTube TV.
- Wrap the grid in a clipping viewport and clamp the scroll offset.
- Register color keys before use; remove the README media-key claim.

## Phase 4 — tooling

- `tizen run -p tvunlock02` in all three deploy paths, with exit-code checks.
- Family photos: opt-in only on Unix/installer; extend `.gitignore` to all
  supported wallpaper types.
- `setup-tizen.ps1`: compute the package manager after installation.
- `preview-windows.ps1`: quote arguments containing spaces.
- `check-package.py`: add SVG/XML/zero-byte/`.tproject` checks and the missing
  forbidden prefixes; remove junk from staging.
- `secret-scan.py`: redact matches and fail closed if Git is unavailable.
- `build-windows.ps1`: clear stale `.wgt` output and validate the profile.
- Add tooling regression tests (package check, deploy IDs, family opt-in).

## Phase 5 — Home verification

- Verify `SHA256SUMS` in `probe.verify_snapshot()` and `backup.verify()`;
  include `BACKUP.json` in the bundle checksum file.
- Record sidecar pull failures and block a WAL capture that is missing its WAL.
- Exact/structured allowlist for UID commands; remove the public arbitrary
  `shell`/`push` primitives.
- Bind `--app-id` to the baseline, reject foreign-owner “already applied”, and
  reject `ui_type=""`.
- Compare every bundle file with the source manifest; clean up partial bundles.
- Add tamper/integrity/sidecar/argv tests and docs caveats (no signature).

## Phase 6 — documentation

- README: media keys, wallpaper ignore coverage, package-check wording, verified
  copies caveat.
- `DEVICE-TEST`: use the TVR §7 checklist; remove the false “launches once”
  claim unless the run path is fixed.
- `LAUNCHER-DESIGN`: mark unimplemented navigation/settings/customiser sections
  as aspirational.
- `HARDENING-PLAN`: mark as a frozen baseline record or update its statuses.
- `HOME-REPLACEMENT`/`RECOVERY`: clarify verify semantics, staging, and the
  unimplemented apply path.
- Record the final test count and any remaining deferred items in the progress
  log below.

## Phase 7 — follow-up P2/P3 batch (2026-12-04)

- `safeIconPath`/`safeLocalAsset`: reject `..` and encoded traversal; absolute
  icon paths are allowed only under the known Tizen app roots.
- Wallpapers: generate `wallpapers.js` so the catalog loads under `file://`
  without `fetch()`; add a video poster and an error fallback; probe the real
  media file instead of a thumbnail.
- `icon.png`: 1254×1254 / 390 KB → 512×512 / 70 KB. `check-package.py` now
  enforces PNG validity, square dimensions, ≤512 px, and ≤256 KB.
- Grid: 4 px focus ring and brighter inactive labels.
- Device status: poll only while the Settings panel is open; refresh on open
  and on visibility.
- Installer: `install.py` + `installer/` moved to `experimental/` (Q9); repo
  root resolution fixed; documented as unsupported and non-Windows.

## Phase 8 — next-sprint correctness (2026-12-04)

- Add `tools/wallpaper_catalog.py` and make both catalog writers use it, so
  family entries reach `wallpapers.json` **and** `wallpapers.js`.
- Commit dock reorder only on lock; Back/cancel must leave storage untouched.
- Implement the Q4 input path: `tv.window` privilege, `tvwindow.setSource`,
  `org.tizen.tv-viewer`, and a Sources-picker fallback. Track
  connected/disconnected sources and show Unavailable on `VIDEOSOURCE` error.
- Add the All apps header, hide the Home caption in grid view, and stop
  left/right wrapping across grid rows. Add a top inset for the focus ring and
  a label scrim/two-tone ring for full-bleed white tiles.
- Add fetch watchdog, visibility retry, empty-state utility access, and a
  clock refresh on resume; remove dead `#glow`/`quick` markup.
- Extend the harness with O–V and persisted-order assertions in G/H; add
  Python family-catalogue and tvwindow/privilege tests.
- Rebuild `build/CleanHome.wgt` and record the new SHA-256.

## Phase 9 — lifecycle follow-ups (2026-12-04)

- Restore the saved wallpaper **before** starting the family carousel. The old
  order let `restoreFamilyCarousel()` overwrite `tv-wallpaper` with the first
  family photo, so a reboot always forgot the selected photo. Silent restores
  no longer clear the carousel preference; only an explicit non-family choice
  does.
- A refresh that returns an empty list while apps are already on screen now
  keeps the current dock/grid and the app cache, with an explanatory toast. A
  genuinely empty cold boot still shows the retryable empty state.
- Ignore the OK keyup while the cold-boot list is still loading, and add a
  `fetch`-existence guard to the wallpaper-catalog fallback.
- Add a `sdb shell 0 was_execute tvunlock02.Launcher` launch fallback to both
  supported deploy paths. On this TV's Tizen 6.1 CLI, `tizen run -p` throws a
  `NullPointerException` even after a clean install; the install itself is
  unaffected.
- Harness adds W (carousel restore order), X (explicit stop), Y (empty refresh
  keeps cached apps), and Z (OK during loading is inert), and the Python wrapper
  now asserts L/M/N plus the new scenarios and the harness-wide verdict.
- Rebuild `build/CleanHome.wgt` (v0.8.1) and record the new SHA-256.

## Progress log

- **2026-12-04** — Plan created from the quality review. No code changes yet.
- **2026-12-04** — Phases 1–4 implemented. Harness now uses a tracked sanitized
  fixture and covers A–R; launcher key/view/dock/lifecycle fixes landed;
  curation, grid viewport, color-key registration, package-ID deploy,
  family-photo opt-in, package-check and secret-scan hardening landed. Gate:
  147 tests pass.
- **2026-12-04** — Phase 5 landed: snapshot/bundle verification now reads
  `SHA256SUMS`; new bundles cover `BACKUP.json`; sidecar failures are recorded
  (WAL missing sidecar is fatal); UID commands use exact templates; app-id is
  bound to the baseline; partial bundles are cleaned up; api/v2 is filtered.
- **2026-12-04** — Phase 6 docs updated (README, DEVICE-TEST,
  LAUNCHER-DESIGN, HARDENING-PLAN, HOME-REPLACEMENT, RECOVERY,
  TVR-FIX-PLAN). A build-only run with `cleanhome-q70a` produced
  `build/CleanHome.wgt` SHA-256
  `643ee583f62120d6023f0eb696130a120b02ad730a10c936b9919f950fe8fd14`;
  package check clean.
- **2026-12-04** — Phase 7 follow-up landed (TVR-20, TVR-22, TVR-27, TVR-29,
  TVR-31, TVR-34, TVR-35, TVR-36). The harness now covers path safety (L),
  inline-catalog filtering/probing (M), and the Settings-only device poll (N).
  153 tests pass; package rebuilt: `f9d330ef…bce230`. No TV was contacted.
- **2026-12-04** — Phase 8 next-sprint pass landed (host-side, no TV contact).
  Fixed the family-catalogue sync bug (both JSON and JS now written); reorder
  persistence now commits only on lock; implemented the `tvwindow` input path
  with `tv.window`, viewer launch, and Sources fallback; added explicit
  VIDEOSOURCE ready/error states; added the All apps header and row-safe
  left/right; added fetch timeout, visibility retry, empty-state utility
  access, clock refresh, and dead-markup cleanup. Harness O–V plus persisted
  order in G/H; Python family-sync and tvwindow/privilege tests. Gate: 162
  tests, harness A–V green, secret scan and package check clean. Rebuilt
  `build/CleanHome.wgt` (`34d97f68…f95bb1`, v0.8.0).
- **2026-12-04** — Phase 9 lifecycle follow-ups landed (host-side, no TV
  contact). Fixed the family-carousel boot order (saved family wallpaper is
  applied before the carousel starts, and silent restores no longer clear the
  preference), kept the cached app list when a refresh returns an empty list,
  ignored OK keyup during the cold-boot load, and guarded the catalog fallback
  when `fetch` is unavailable. Harness adds W–Z (carousel restore/stop, empty
  refresh, loading keys); the Python wrapper now covers L/M/N and the new
  scenarios and fails if any harness scenario fails. Gate: **171 tests, A–Z
  green**, `node --check`, secret scan, compile, and package check clean.
  Rebuilt `build/CleanHome.wgt` (`3d071c3a…1d2d64`, v0.8.1).
- **2026-12-05** — First standalone device install. `build/CleanHome.wgt`
  (`3d071c3a…1d2d64`, v0.8.1) installed on `QN85Q70AAFXZA` successfully;
  `vd_applist` reports `tvunlock02.Launcher` / `app_version=0.8.1`.
  `tizen run -p tvunlock02` failed with a Tizen CLI `NullPointerException`,
  so launch used the TV's fixed `sdb shell 0 was_execute tvunlock02.Launcher`
  path (`launched`; `use_count=1`). Both supported deploy scripts now try that
  fallback. **Owner completed the standalone checklist: all app behaviors
  passed, including HDMI/source switching, system app IDs, and resume.** The
  app remains installed; no system routing state was changed.
- **2026-12-05** — Home-gate prep completed. After a TV power cycle, the
  post-install snapshot `snapshots/q70a-post-install-2026-12-05` captured
  cleanly (`verify: clean`; `preflight: GO for the backup gate`). The main DB
  hash is unchanged (`5a5fdb1c…ec44`) and the launcher is in the app list;
  the transformer will insert its `managed_app` row. Warnings: active journal,
  missing `-wal`/`-shm`, and unreadable vconf. Two bundles were created and
  checked clean: `%USERPROFILE%\Backups\cleanhome\q70a-post-install-2026-12-05-a`
  and `E:\cleanhome-backups\q70a-post-install-2026-12-05-b`. The offline
  transformer dry-run also reproduced the one-row update + one-insert candidate
  (`33cfc810…1e92`). No system write.
- **2026-12-05** — Duplicate YouTube TV fix (v0.8.2). The TV's `getAppsInfo`
  list contains both `PvWgqxV3Xa.YouTubeTV` ("YouTube TV") and the Samsung
  Cobalt wrapper `com.samsung.tv.cobalt-yttv` ("YoutubeTV"); both open the same
  service. Added the wrapper to `DUPLICATE_IDS` so it disappears when the real
  package is present. Harness scenario AA covers the real cache shape, including
  the duplicate YouTube and test-suite entries. Gate: **172 tests, A–AA green**;
  rebuilt `build/CleanHome.wgt` (`bcdba0c0…c422`, v0.8.2), installed, and
  launched on the Q70A. Owner confirmed one tile remains.
- **2026-12-05** — Cold App Store launch fix (v0.8.3). The previous order tried
  `com.samsung.tv.store` first; that component can accept `launch()` without
  painting unless the store is already running. The store utility now tries
  `org.volt.apps` (the launchable Apps UI) first, with
  `com.samsung.tv.coba.apps` and `com.samsung.tv.store` as fallbacks. Harness
  scenarios AB/AC cover the order and fallback. Gate: **174 tests, A–AC green**;
  rebuilt `build/CleanHome.wgt` (`fc810f17…8709`, v0.8.3), installed, and
  launched. Owner reported reopening after close still failed.
- **2026-12-05** — App Store relaunch fix (v0.8.4). The store package has both
  `com.samsung.tv.store` and `org.volt.apps` entries for the same single-instance
  app. Direct launch got the first cold open but did not foreground the store
  after it had been closed. The utility now sends the main app-control
  (`http://tizen.org/appcontrol/operation/default`) to `com.samsung.tv.store`
  first; direct launches remain fallbacks. Harness AB/AC cover it. Gate:
  **174 tests, A–AC green**; rebuilt `build/CleanHome.wgt`
  (`b3545f5e…b990`, v0.8.4), installed, and launched. Reopen confirmation
  pending.
- **2026-12-05** — App Store state-aware launch (v0.8.5). The store is a
  single-instance package with a UI id (`org.volt.apps`) and package id
  (`com.samsung.tv.store`). A cold store needs the app-control/UI path; a store
  that is still in the running context list must be resumed through the package
  id. `launchStore()` now reads `getAppsContext` and chooses the matching path,
  which combines the two behaviors that each worked in only one state. Harness
  AD covers the running-store path. Gate: **175 tests, A–AD green**; rebuilt
  `build/CleanHome.wgt` (`f8645e4b…7188`, v0.8.5), installed, and launched.
  Owner reported reopening after close still failed.
- **2026-12-05** — App Store main deep-link fix (v0.8.6). Inspecting the store
  binary showed its `OnAppControlReceived` handler reads `Sub_Menu` and
  recognizes `main`. The launcher now sends the main app-control (`view`, then
  `default`) with `Sub_Menu=main` before the state-aware direct fallback.
  Harness AB–AD cover the app-control shape and fallback. **Owner confirmed
  reopening after close works.** Rebuilt `build/CleanHome.wgt`
  (`13620bb2…a5a2`, v0.8.6).
- **2026-12-05** — v0.8.7 removes the temporary `cleanhome.store.debug` trail.
  App Store behavior is unchanged from the confirmed v0.8.6 path. Rebuilt
  `build/CleanHome.wgt` (`458d4576…7c02`, v0.8.7), installed, and launched.
- **2026-12-05** — H-05 baseline provenance bound (host-only, no TV contact).
  `home baseline --snapshot` rebuilds the report from a verified, checksummed
  probe capture and records provenance (database and manifest SHA-256);
  `home transform` refuses an unverified baseline unless
  `--allow-unverified-baseline` is explicit. Preflight now cross-checks the
  baseline's model, firmware, schema hash, provenance hashes, and
  `key_filter`/`managed_app` rows against the captured database. Gate:
  **192 tests, A–AD green**; the real post-install snapshot is still GO and the
  dry-run candidate hash is unchanged (`33cfc810…1e92`).

### Final gate

| Check | Result |
|---|---|
| `python -m unittest discover -s tests -t .` | 192 tests, OK |
| `node tests/launcher_behavior_harness.js` | A–AD all pass |
| `node --check apps/Launcher/main.js` | clean |
| `python tools/secret-scan.py` | clean |
| `python -m compileall -q home tools tests experimental` | clean |
| `tools/test-home.ps1` | all host checks passed |
| `python tools/check-package.py build/CleanHome.wgt` | clean, `458d4576…7c02` |

Still deferred: the H2 no-op restore drill and the Home write path (H-10/H-11).
The standalone device checklist passed on 2026-12-05; the post-install snapshot
and both recovery copies are now in place.
Earlier `34d97f68…f95bb1`, `f9d330ef…bce230`, and `3c5568…d1ed4` packages are
superseded and must not be installed.
