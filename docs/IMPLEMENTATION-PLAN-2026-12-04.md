# Implementation plan — 2026-12-04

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
| 5 | Home verification/integrity | H-01…H-09, H-12 | ✅ core; H-05 provenance note remains |
| 6 | Documentation sync + final gate | DOC-01…DOC-15, TVR-24 | ✅ docs; WGT rebuilt |
| 7 | Follow-up P2/P3 batch (path safety, wallpapers, icon, focus, poll, installer relocation) | TVR-20, TVR-22, TVR-27, TVR-29, TVR-31, TVR-34, TVR-35, TVR-36 | ✅ |
| 8 | Next-sprint correctness: family-catalogue sync, reorder persistence, tvwindow input path + status error state, All apps header/no-wrap, fetch/visibility robustness | TVR-08 (host), TVR-18, follow-up bugs | ✅ host-side; HDMI device proof still open |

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

### Final gate

| Check | Result |
|---|---|
| `python -m unittest discover -s tests -t .` | 162 tests, OK |
| `node tests/launcher_behavior_harness.js` | A–V all pass |
| `node --check apps/Launcher/main.js` | clean |
| `python tools/secret-scan.py` | clean |
| `python -m compileall -q home tools tests experimental` | clean |
| `tools/test-home.ps1` | all host checks passed |
| `python tools/check-package.py build/CleanHome.wgt` | clean, `34d97f68…f95bb1` |

Still deferred: **device proof** of HDMI/source switching (TVR-08), system
app-ID verification, a real device test (including resume/reload, TVR-21), the
H-05 baseline-provenance note, and the Home write path (H-10/H-11). The old
`f9d330ef…bce230` and `3c5568…d1ed4` packages must not be installed.
