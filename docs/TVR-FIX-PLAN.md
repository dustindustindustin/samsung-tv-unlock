# TVR Fix Plan & Progress Tracker

Phased plan to review and fix all 36 findings from
[`TV-READINESS-REVIEW-2026-12-03.md`](archive/TV-READINESS-REVIEW-2026-12-03.md).
Phase order follows the report's §8 "Recommended fix order". This file is
updated as each phase lands; the progress log at the bottom is append-only.

## Baseline

| Item | Value |
|---|---|
| Source baseline commit | `8b260c8` (clean tree); report added in `7b762cb` |
| WGT SHA-256 | `34d97f68b94e8f9568189599d7a5c865c21079c7cb3699b4f590f95c1ef95bb1` — rebuilt 2026-12-04 after the follow-up sprint (v0.8.0); earlier `f9d330ef…bce230` and `3c5568…d1ed4` must not be installed. Device test still gated. |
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
| 2 | First-run bootstrap & dock resolution — no persisted demo seed; `defaultDock()` on real list; store normalization; fresh app-list lifecycle (TVR-07/09) | TVR-02, TVR-07, TVR-09, TVR-11, TVR-16, TVR-32 | ✅ fixed & verified |
| 3 | App filters — explicit KEEP/DUPLICATE maps; no generic name-prefix dedupe; curation policy + e-Manual ID fix | TVR-03, TVR-17, TVR-30 | ✅ fixed & verified |
| 4 | Grid viewport — clipped scroll region, clamped offsets, no overlap with clock/shelf/utilities; focus-state resets | TVR-04, TVR-15 | ✅ fixed & verified |
| 5 | Deploy commands — package ID for `tizen run`, exit-code checks, installer/platform story | TVR-05, TVR-27, TVR-28 | ✅ run ID fixed; installer relocated; platform limit documented |
| 6 | Keys & TV integrations — register or remove color/media-key claims; HDMI scope decision; system app IDs | TVR-06, TVR-08, TVR-18 | 🔧 keys fixed; HDMI host path landed (`tvwindow` + privilege + Sources fallback + error state); device proof/system IDs still open |
| 7 | Family-photo privacy — explicit opt-in on every path; `.gitignore` extension | TVR-10 | ✅ fixed & verified |
| 8 | Polish — clock locale, empty-state OK, toast position, cache validation, wallpaper robustness, WGT hygiene, focus cue, background work, asset details; dead-code sweep (TVR-33) at the end | TVR-12, TVR-13, TVR-14, TVR-19, TVR-20, TVR-21, TVR-22, TVR-29, TVR-31, TVR-33, TVR-34, TVR-35, TVR-36 | ✅ lifecycle/focus/clock/toasts/wallpaper/background/asset work landed; resume is a device check |
| 9 | Tests & package checks — headless behavior harness with Tizen mock, filter audit over the real snapshot, grid geometry, zero-byte/SVG/XML/icon checks in `check-package.py`, `node --check` in `test-home.ps1` | TVR-23 | ✅ harness + package checks landed |
| 10 | Docs + rebuild — README/LAUNCHER-DESIGN/DEVICE-TEST accuracy, licensing notices, new WGT SHA-256, DUID note | TVR-24, TVR-25, TVR-26 | ✅ docs, NOTICE, and hash recorded; device test still gated |

Status legend: ⬜ not started · 🔧 in progress · ✅ fixed & host-verified (device test still required) · ⏸ blocked on owner decision

## Finding register (all 36)

| ID | Sev | Finding (one line) | Phase | Status |
|---|---|---|---|---|
| TVR-01 | P0 | OK in a modal also activates the screen behind it | 1 | ✅ fixed & verified (behavior tests A–D) |
| TVR-02 | P0 | First-run dock seeded from demo IDs → one-tile "Browser" dock on target | 2 | ✅ no Tizen demo adopt; stale-seed recovery in `adopt()`; snapshot scenario E |
| TVR-03 | P1 | Apple TV, Browser, YouTube TV silently missing from All apps | 3 | ✅ KEEP_IDS (Apple TV/Browser) + explicit duplicate map; YouTube TV visible; scenario E |
| TVR-04 | P1 | All-apps grid scrolls over clock, shelf title, and utilities | 4 | ✅ clipped viewport + clamped offsets; scenario K |
| TVR-05 | P1 | Deploy scripts pass app ID to `tizen run -p` (needs package ID) | 5 | ✅ package ID `tvunlock02` + exit-code checks; tooling test |
| TVR-06 | P1 | Color-key / media-key claims not backed by key registration | 6 | ✅ color keys registered; README media-key claim removed |
| TVR-07 | P1 | App-list auto-refresh hook does not exist on Tizen 6.0 TV | 2 | ✅ dead hook removed; 5-min visibility re-check; TTL documented in README |
| TVR-08 | P1 | HDMI/source switching unproven and likely unreliable | 6 | 🔧 host path implemented: `tizen.tvwindow.setSource` + `tv.window` privilege + viewer launch + Sources fallback; **device verification required** |
| TVR-09 | P1 | First-run `getAppsInfo()` freeze arrives 120 ms after first paint | 2 | ✅ "Loading apps…" state; double-rAF + 400 ms idle before first fetch |
| TVR-10 | P1 | Unix deploy and installer auto-import private family photos | 7 | ✅ opt-in-only family import; all wallpaper media ignored |
| TVR-11 | P1 | Shelf labels stale after an app-list refresh | 2 | ✅ `showTitle` key now includes the label set (signature) |
| TVR-12 | P2 | Clock always 24-hour, even on `en-US` TV | 8 | ✅ locale time via `toLocaleTimeString` |
| TVR-13 | P2 | Empty-list "Press OK to try again" hint not wired | 8 | ✅ OK retry wired; cold-boot error scenario I |
| TVR-14 | P2 | Toasts overlap the dock; carousel toasts every 45 s | 8 | ✅ toast above dock; boot/carousel silent |
| TVR-15 | P2 | Stale focus plate / chip / index state across render paths | 4 | ✅ index clamp, chip reset, plate re-measure; refresh scenario E/K |
| TVR-16 | P2 | `defaultDock()` fills alphabetically, not the design's list | 2 | ✅ Q1 preferred list then alphabetical curated fill, cap 9 |
| TVR-17 | P2 | "All apps" is curated, no show-all escape hatch, dead toggle code | 3 | ✅ explicit curated maps; dead toggle removed; README documents curation |
| TVR-18 | P2 | HDMI status stuck on "Checking…" after a VIDEOSOURCE error | 6 | ✅ fixed & verified (explicit ready/error state; harness O/P) |
| TVR-19 | P2 | Corrupt cached app list throws during boot | 8 | ✅ cache timestamp/entry validation |
| TVR-20 | P2 | Wallpaper catalog `fetch()` under file:// unverified; no video poster | 8 | ✅ inline `wallpapers.js` (no file:// fetch), video poster, real media probing |
| TVR-21 | P2 | Resume behavior with `background-support="disable"` unverified | 8 | ⬜ (device test) |
| TVR-22 | P2 | WGT contains `.tproject`, empty/unused icons, oversized icon.png | 8 | ✅ 512×512 / 70 KB `icon.png`; package check enforces size/dimensions |
| TVR-23 | P2 | Tests are static only; `check-package.py` misses SVG/zero-byte/XML/icon checks | 9 | ✅ behavior harness A–R, package check, node --check |
| TVR-24 | P2 | Docs describe unimplemented or untrue behavior | 10 | ✅ README/DEVICE-TEST/LAUNCHER-DESIGN/HARDENING synced |
| TVR-25 | P2 | Brand marks + Outfit font need redistribution review | 10 | ✅ NOTICE.md; owner Q8 approval recorded |
| TVR-26 | P2 | Current WGT predates fixes; new SHA-256 + DUID check required | 10 | ✅ rebuilt WGT `34d97f68…f95bb1` (v0.8.0) |
| TVR-27 | P3 | `install.py` not Windows-ready (paths, bash) | 5 | ✅ moved to `experimental/`; unsupported + non-Windows documented; tests enforce location |
| TVR-28 | P3 | `deploy-launcher.sh` defaults to a PROFILE that may not exist | 5 | ✅ direct deploy now requires PROFILE |
| TVR-29 | P3 | `safeIconPath`/`safeLocalAsset` allow absolute paths and `..` | 8 | ✅ traversal rejected; absolute only under known Tizen app roots |
| TVR-30 | P3 | Curation noise; e-Manual hidden under the wrong ID | 3 | ✅ real e-Manual id hidden |
| TVR-31 | P3 | Wallpaper edge cases: thumb-only check, double `on`, no `onerror` | 8 | ✅ media-file probe, onerror fallback, single `on` |
| TVR-32 | P3 | `adopt()` normalizes dock in memory but does not always save it | 2 | ✅ final SETTINGS filter resyncs `store.dock` + `saveStore()` unconditionally |
| TVR-33 | P3 | Dead code / unused helpers and constants | 8 (end) | ✅ rail, setGlow, USER_IDS, toggle, plates removed |
| TVR-34 | P3 | Weak grid focus cue; low-contrast inactive text | 8 | ✅ 4px focus ring + brighter inactive grid labels |
| TVR-35 | P3 | Background work: 10 s network poll, 15 s-late clock | 8 | ✅ polls only while Settings is open; refreshed on open/visibility |
| TVR-36 | P3 | App-icon overflow from inherited transform; icon size | 8 | ✅ icon transform reset; `icon.png` 512×512 |

## Open owner decisions (report §9)

| # | Question | Affects | Decision (2026-12-04) |
|---|---|---|---|
| Q1 | Default dock list + fill policy for a fresh install | Phase 2 | ✅ Design-doc list first — Netflix, Prime Video, YouTube, Plex, Gallery, Spotify in that order, skipping any not installed — then auto-fill remaining slots with top consumer apps alphabetically |
| Q2 | All-apps: show every consumer app, or stay curated (and what is the rule)? | Phase 3 | ✅ Stay curated with explicit maps: `KEEP_IDS` adds Apple TV + Browser; `DUPLICATE_IDS` keeps YouTube TV deduped against YouTube; no generic name-prefix dedupe |
| Q3 | Keep color-key shortcuts / add media keys, or remove both claims? | Phase 6 | ✅ Remove both claims from the README (no registration backs them) |
| Q4 | HDMI/source switching in scope? (`tvwindow` + privilege) or demote/remove? | Phase 6 | ✅ In scope: `tvwindow.setSource` + `tv.window` privilege implemented host-side, with Samsung TV viewer launch and stock Sources fallback; device proof remains |
| Q5 | Family photos: confirm opt-in-only on every platform; drop default path? | Phase 7 | ✅ Opt-in only on every platform; drop the default folder scan entirely |
| Q6 | Clock: 24-hour only, or follow TV locale (12/24h)? | Phase 8 | ✅ Follow the TV's locale via `Intl.DateTimeFormat` |
| Q7 | Accept launcher reload on resume (`background-support="disable"`)? | Phase 8 / device test | ✅ Acceptable for this release; verify focus/cold-start in the Phase 10 device checklist |
| Q8 | Confirm redistribution rights for brand marks + Outfit font? | Phase 10 | ✅ Rights confirmed — ship as-is |
| Q9 | Keep `install.py`/`installer/`, move to `experimental/`, or drop? | Phase 5 | ✅ Move to `experimental/`; supported path is build-windows.ps1 + deploy-launcher.sh |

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

- **2026-12-04** — Owner decisions Q1–Q9 answered in one batch (see table
  above). Notable deltas vs the report's suggested directions: Q1 adds
  auto-fill after the design-doc list; Q4 keeps source switching IN scope
  for this release (tvwindow + privilege); Q6 follows TV locale rather than
  fixed 24h. Phase 2 may begin.

- **2026-12-04** — Phase 2 complete (TVR-02, TVR-07, TVR-09, TVR-11, TVR-16,
  TVR-32). main.js: `DEMO_APPS` now carries canonical Tizen IDs;
  `DEFAULT_IDS`/`DEFAULT_NAMES` are the six Q1 apps (Netflix, Prime Video,
  YouTube, Plex, Gallery, Spotify); `defaultDock()` takes those installed
  (id-match or exact-name fallback), then fills remaining slots with
  consumer apps in alphabetical order, capped at MAX_DOCK — gear never a
  dock tile. Cold Tizen boot no longer adopts demo apps: it shows
  "Loading apps…", double-rAFs, then fetches after 400 ms idle (TVR-09);
  the browser preview path keeps `adopt(DEMO_APPS)`. `adopt()` seeded branch
  gained stale-seed recovery: if fewer than 2 pinned dock ids resolve and
  any are unresolvable, fall back to `defaultDock()` (one-tile "Browser"
  regression, TVR-02); the final SETTINGS filter now resyncs `store.dock`
  and saves unconditionally (TVR-32). `showTitle` keys on the label set, so
  shelf titles rebuild after a refresh (TVR-11). Dead
  `addAppInfoEventListener` hook removed with an explanatory comment;
  visibilitychange re-fetches when the cache is older than
  VISIBLE_REFRESH_MS (5 min) (TVR-07). Harness: boot advances past the new
  cold path, sanity expects the Q1+fill dock, scenario D launches
  dock[0]=Netflix, and new scenario E boots fresh storage with the real
  43-app snapshot (`snapshots/q70a-first/tv/app-list.txt`) and asserts the
  full 9-tile dock (Plex absent from this TV is skipped). README: "App list
  updates" section documents the 6 h cache TTL, 5-min visibility re-check,
  and Refresh utility. Gate: harness A–E green; 112/112 tests pass
  (107 static + 5 behavior); `node --check` clean; secret-scan clean. WGT
  not yet rebuilt.

- **2026-12-04** — Documentation sync pass. No code changes. README: status
  table updated to 2026-12-04 (both P0s fixed + behavior-tested, 112-test
  suite, still NO-GO until all phases close); signed-package row now flags
  that the built WGT predates the TVR fixes and must be rebuilt before any
  install; docs table adds a `TVR-FIX-PLAN.md` tracker row; Verification
  section mentions the headless behavior test. LAUNCHER-DESIGN: first-run
  default paragraph now states the implemented policy (Q1 list, skip
  not-installed, alphabetical consumer fill to nine tiles, browser preview
  keeps demo list) and the config.json example uses the canonical Tizen app
  id (`org.tizen.netflix-app`) instead of a legacy 10-char id. HARDENING-PLAN,
  DEVICE-TEST, EMERGENCY-CARD, RECOVERY, CERTIFICATE audited: no stale
  launcher-behavior claims (their test counts are historical gate records).

- **2026-12-04** — Quality-review implementation pass (no TV contact).
  Launcher: modal OK is keyup-owned with an explicit OK-down latch (independent
  of `event.repeat`); reorder ignores repeats and Back clears the hold timer;
  dock fill uses the curated set and cannot include unmanageable apps;
  Edit Home keeps the dock hidden; an empty first list no longer seeds; cold
  boot renders utilities and wires OK-retry; cache validation, fetch-in-flight
  guard, clamped indexes, guarded `play()`, and dead-code removal from the
  review landed. Tests: portable `tests/fixtures/q70a-app-list.txt`, harness
  scenarios A-R, package/tooling tests; **147 tests pass** locally. Tooling:
  `tizen run -p tvunlock02` with exit checks, opt-in-only family photos, broad
  wallpaper ignore, setup-tizen/preview fixes, stricter package check,
  secret-scan redaction/fail-closed. Home: `SHA256SUMS` verification,
  sidecar-failure recording, UID allowlist hardening, app-id binding, bundle
  cleanup. Docs updated. A build-only run with `cleanhome-q70a` produced a new
  `build/CleanHome.wgt` (`643ee583…8fd14`, package check clean). Remaining:
  HDMI/system IDs, clock/toasts/wallpaper edge cases, licensing, device test,
  and the Home write path.

- **2026-12-04** — Follow-up P2/P3 batch (TVR-20, TVR-22, TVR-27, TVR-29,
  TVR-31, TVR-34, TVR-35, TVR-36). Launcher: traversal/absolute-path
  allowlisting; generated `wallpapers.js` so the catalog loads under `file://`;
  video poster + `onerror` fallback; real media probing; 512×512 icon;
  4 px grid focus ring and brighter labels; device poll only while Settings is
  open. Installer moved to `experimental/` and marked unsupported/non-Windows.
  Harness adds scenarios L (path safety), M (catalog filtering/probing), and N
  (Settings-only poll). **153 tests pass**; rebuilt
  `build/CleanHome.wgt` (`f9d330ef…bce230`, package check clean). Still NO-GO
  for the first TV test: HDMI/system IDs, resume, and the device checklist
  remain open.

- **2026-12-04** — Next-sprint pass (host-side, no TV contact). Launcher:
  - Family photos: `prepare-family-wallpapers.py` now writes **both**
    `wallpapers.json` and `wallpapers.js` via the shared
    `tools/wallpaper_catalog.py`; previously family entries were appended only
    to the JSON and never reached the launcher under `file://`.
  - Reorder: moving a tile no longer calls `saveStore()` on every step; only
    `lockReorder()` commits. Back/cancel (and a mid-reorder reload) can no
    longer leave the moved order persisted.
  - Inputs: `config.xml` adds `http://tizen.org/privilege/tv.window`;
    `switchSource()` uses `tizen.tvwindow.setSource` with the source object
    from `VIDEOSOURCE`, launches `org.tizen.tv-viewer`, and falls back to the
    stock Sources picker. `readVideoSources()` now keeps
    connected/disconnected lists plus an explicit idle/checking/ready/error
    state with a timeout; HDMI rows show Connected, Not connected, Unknown, or
    Unavailable instead of a permanent “Checking…”.
  - All apps: dedicated “All apps / Edit Home” header, Home caption hidden in
    grid view, Left/Right no longer wrap across rows, a 14 px top inset so the
    focused row's lift/ring is not clipped, and a label scrim plus a two-tone
    focus ring for full-bleed white tiles.
  - Robustness: fetch watchdog (15 s) with retryable error, visibility retry
    when no cache exists, clock refresh on resume, and Settings/Wallpaper/
    Store remain reachable when the app list is empty.
  - Housekeeping: removed dead `#glow` markup and the unreachable
    `data-k="quick"` stack.
  - Harness adds O (VIDEOSOURCE error), P (connected/disconnected + tvwindow
    switch), Q (setSource failure → Sources), S (empty-list utilities),
    T (visibility retry), U (fetch timeout), and V (row-safe grid + header);
    G/H now assert persisted reorder order.
  - Python adds family-catalogue sync and `tvwindow`/privilege checks.
  - Gate: **162 tests pass**, harness A–V green, `node --check` clean, secret
    scan clean, package check clean. Rebuilt `build/CleanHome.wgt`
    (`34d97f68…f95bb1`, v0.8.0). Still NO-GO until the device checklist proves
    HDMI switching, system app IDs, and resume.
