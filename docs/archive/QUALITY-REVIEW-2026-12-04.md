# Quality review — 2026-12-04

> **Resolution status:** the implementation work is tracked in
> [`IMPLEMENTATION-PLAN-2026-12-04.md`](../IMPLEMENTATION-PLAN-2026-12-04.md).
> This file remains the findings record; do not treat an item as open or closed
> from this page alone.
>
> **2026-12-04 follow-up:** the Phase 7 batch closed TVR-20, TVR-22, TVR-27,
> TVR-29, TVR-31, TVR-34, TVR-35, and TVR-36 (paths, wallpapers, icon,
> focus, background poll, installer relocation) plus DOC-13 and the icon part
> of T-05. Earlier phases closed the QR findings and most H/T/DOC items; see the
> implementation plan for the remaining H-05/H-10/H-11 and device-bound work.
> TVR-08/18 and TVR-21 remain open or device-bound.

**Reviewed:** `feature/home-replacement` @ `fa3841f` (3 commits ahead of
`origin/feature/home-replacement`; working tree clean at review start).

**Recent changes reviewed in depth:**

| Commit | Change |
|---|---|
| `24243c8` | Phase 1 (TVR-01): modal OK no longer activates the screen behind it |
| `a6b7161` | Phase 2 (TVR-02/07/09/11/16/32): first-run dock from the real app list, no demo seed |
| `fa3841f` | Docs sync for Phase 1–2 |

**Scope:** the whole supported tree (`apps/Launcher`, `tools/`, `tests/`,
`home/`, `docs/`, `README.md`). `experimental/` was inspected only for
references from supported docs. No TV was contacted; this review is host-side
only.

**Method:** full read of the launcher and the new behavior harness; `git diff`
against `7b762cb`; the unit suite and secret scan; targeted headless audits
using the new harness (results below); independent subsystem review of `home/`
and `tools/`/docs.

---

## 1. Verdict

**The Phase 1–2 direction is right, but the change set is not done.**
The local gate is green (112/112 tests, `node --check`, secret scan), the two
target P0s are addressed in the common case, and the new behavior harness is a
real improvement. However, this review found **four confirmed P1-level defects
in or around the Phase 1–2 work, two additional P1 tooling defects, two P1
Home-verification gaps, and one P1 device-verification risk**; one of the
Phase 1–2 defects breaks the test suite on a fresh clone.

The project's own release status is unchanged: **still NO-GO for the first TV
test** until the remaining TVR phases close. The findings below should be folded
into that plan before Phase 1/2 are treated as fully sealed.

### Scorecard

| Area | State | Notes |
|---|---|---|
| Phase 1 modal OK | **Pass with a dependency** | The suppression model works when `event.repeat` is delivered; it fails if it is not (QR-05). Reorder/Back still have key-state defects (QR-02, QR-06). |
| Phase 2 first-run dock | **Pass on the target, incomplete at the edges** | No demo seed on Tizen; real-list default works. Fill can add apps the user cannot manage (QR-01); an empty first list persists an empty dock (QR-07). |
| Behavior tests | **Good, not portable** | Real `main.js`, fake clock/DOM/Tizen, useful scenarios. Scenario E reads a gitignored snapshot, so a fresh clone fails all 5 behavior tests (QR-03). |
| View/focus state | **Needs Phase 4 work** | Edit Home unhides the dock behind the grid (QR-04); refresh can leave focus/index stale (QR-09). |
| Error/loading UX | **Needs work** | Cold-boot failure has no retry path and no utility row (QR-08); loading shows the retry hint (QR-08). |
| Static security | **Strong** | No outbound URLs, beacons, or network privileges; DOM uses `textContent`; CSP is tight. |
| Privacy | **Open P1** | Unix deploy/installer still auto-import family photos; `.gitignore` misses several media extensions (TVR-10). |
| Deployments | **Open P1** | `tizen run -p` still gets an app ID in three scripts (TVR-05). |
| Supported tooling | **Two fresh-machine bugs** | `setup-tizen.ps1` fails on a clean install (T-03); `preview-windows.ps1` breaks on paths with spaces (T-04, reproduced here). |
| Home tooling | **Strong read-only core; weak evidence chain** | Transformer, guards, and tests are solid; `verify` ignores `SHA256SUMS` and trusts mutable manifests (H-01/H-02); no apply/backup gate exists. |
| App visibility | **Open P1** | Apple TV, Browser, YouTube TV still hidden or deduped (TVR-03); Phase 2's dock fill now depends on this. |
| Grid | **Open P1** | Grid still transforms the unclipped container over the clock/shelf (TVR-04). |
| Docs | **Improved, still stale in places** | See §6; README still claims media keys; `DEVICE-TEST` is the pre-TVR checklist. |
| Licensing | **Open** | No LICENSE or third-party notices in the tree (TVR-25). |

---

## 2. Verification performed

| Command | Result |
|---|---|
| `python -m unittest discover -s tests -t .` | **112 tests, OK** (local checkout) |
| `node --check apps/Launcher/main.js` | **OK** |
| `node --check tests/launcher_behavior_harness.js` | **OK** |
| `node tests/launcher_behavior_harness.js` | **A–E all pass** |
| `python tools/secret-scan.py` | `secret scan: clean` |
| `python -m compileall -q home tools tests` | **OK** |
| `git diff --check` | **OK** |
| `python tools/check-package.py build/CleanHome.wgt` | clean, `3c5568…d1ed4` (predates these fixes; must not be installed) |

The suite's green result is **conditional on this working tree**. It is not
reproducible from a fresh clone; see QR-03.

### Targeted audits

Each audit ran the real `main.js` in the existing harness sandbox with a small
instrumentation change (no repository files were modified).

| Audit | Observed |
|---|---|
| Snapshot boot (43 real apps) | Dock `Netflix, Prime Video, YouTube, Gallery, Spotify…, AMC, AMC+, Angel Studios, Apple TV`; grid has **36** apps and **no Apple TV**. |
| Edit Home: OK on the first tile | `grid view: dock.hidden=true`; after toggle `dock.hidden=false` while the grid is still visible. |
| Hold OK: fresh + two repeats | After repeat 1 `reordering=true`; after repeat 2 `reordering=false` and toast `Dock order saved`. |
| Hold OK, repeat, Back, release | Back sets `reordering=false`, then the pending 600 ms timer sets `reordering=true` again; the release leaves reorder active. |
| Cold boot, no cache, `getAppsInfo` error | `empty-text` = “Could not read the app list: boom”; `#utils` has **0** children; no cache; no retry path. |
| Empty first list, then real list | First boot persists `{dock:[], seeded:true, dockOrder:true}`; the next boot with 36 apps leaves the dock empty. |
| Harness with `event.repeat` omitted | Scenario C emits **three** toasts; scenario D reopens the picker. TVR-01 returns. |
| Harness in a tree without `snapshots/` | Process exits at module load: `ENOENT … app-list.txt`; all scenarios fail. |
| `backup.verify()` after deleting `SHA256SUMS` / removing a file entry / editing a file + its `BACKUP.json` hash | Returns `[]` (“clean”) in all three cases. |
| `probe.verify_snapshot()` after deleting `SHA256SUMS` / editing a file + its `MANIFEST.json` hash | Returns `[]` in both cases. |
| `Sdb._uid("id; echo pwned${IFS}x")` with a fake shell | Accepted and interpolated; `id|id` is rejected. |

Two tooling findings were reproduced outside the harness:

- `Start-Process -ArgumentList @("<path with space>", ...)` splits the script
  path, so `preview-windows.ps1` cannot start `preview_server.py` from this
  checkout (T-04).
- `setup-tizen.ps1` computes `$PackageManager` before installation, so the
  post-install check still sees null on a clean machine (T-03; code-read).

---

## 3. New findings from the recent changes

Severity: **P0** release-blocking · **P1** high · **P2** medium · **P3** polish.
`QR-*` IDs are this review's; the canonical 36-finding register remains
[`TVR-FIX-PLAN.md`](../TVR-FIX-PLAN.md).

### QR-01 (P1) — The dock can contain apps the user cannot remove

**Where:** `apps/Launcher/main.js:698-712` (`defaultDock` fill uses
`isConsumer`), `:1430-1545` (`isCurated`/`visibleApps`), `:1129-1152`
(`toggleHome` is only reachable from the grid), `:1489-1511` (Apple TV is
deliberately excluded).

`defaultDock()` fills empty dock slots with `isConsumer(app)`, but the All
apps / Edit Home grid is built from `visibleApps()` (`isCurated`). These are
different sets. A dock app that is not in the grid has no UI path to removal:
the user can reorder it but not take it off Home.

Observed on the target snapshot: the dock ends with **Apple TV**, which is
absent from the 36-app grid. The default harness fixture has the same defect:
the dock contains **Internet** (Browser), while the grid does not. This is the
same class of bug the readiness review raised for Browser in the old default;
Phase 2 moved Browser out of `DEFAULT_IDS` but the fill puts it back.

`tests/launcher_behavior_harness.js:302-320` and `:431-446` assert the dock
contents, so the test currently **locks in** the unmanageable tile rather than
catching it.

**Recommendation**

- Fill from `visibleApps()` (or from an explicit keep list that is guaranteed
  to be visible), not from `isConsumer`.
- Add an invariant to the behavior tests: every dock id must be present in
  `visibleApps()` (or be a documented exception with a removal path).
- This should land with Phase 3 (`KEEP_IDS` for Apple TV/Browser), but the
  invariant is needed even then for other consumer apps.

### QR-02 (P1) — Hold-to-reorder locks on the first auto-repeat

**Where:** `apps/Launcher/main.js:1362-1386` (the `state.reordering` branch
takes priority over the `event.repeat` guard).

When OK is held on a dock tile, the first repeat enters reorder mode; the
**second repeat immediately runs `lockReorder()`**. A physical TV remote sends
repeats every few tens of milliseconds, so hold-to-reorder becomes
“enter and save” before the viewer can press Left/Right. The README's
“hold OK → Left/Right moves → OK locks” flow is not usable.

Worse, the state then oscillates: after locking, the next repeat re-enters
reorder, the one after that locks again. Reproduced with six repeats:

```
repeat 1: reordering=true   saved-toasts=0
repeat 2: reordering=false  saved-toasts=1
repeat 3: reordering=true   saved-toasts=1
repeat 4: reordering=false  saved-toasts=2
repeat 5: reordering=true   saved-toasts=2
repeat 6: reordering=false  saved-toasts=3
```

Holding OK therefore saves the dock repeatedly and spams “Dock order saved”.

**Recommendation**

- Ignore all repeated OK keydowns while `state.reordering` is true; only a
  fresh press may lock.
- Consider removing the repeat-based `enterReorder()` path entirely and relying
  on the 600 ms timer (or keep it, but do not let repeats lock).
- Add harness scenarios for enter, move, lock, cancel, and Back.

### QR-03 (P1) — The behavior suite depends on a gitignored snapshot

**Where:** `tests/launcher_behavior_harness.js:327-346` reads
`snapshots/q70a-first/tv/app-list.txt` **at module load**;
`.gitignore:23` ignores `snapshots/`; `tests/test_launcher_behavior.py:21-40`
runs the harness and treats a non-zero exit as an assertion failure.

The module parses the real snapshot unconditionally at load, and the Python
wrapper runs all scenarios in one subprocess. In a fresh clone, CI, or any
copy without the ignored `snapshots/` directory:

```
Error: ENOENT … snapshots\q70a-first\tv\app-list.txt
```

The harness exits non-zero, so **all five behavior tests fail**, even the four
that do not need the snapshot. The README's verification command is therefore
not reproducible from a clean checkout.

**Recommendation**

- Track a small, sanitized app-list fixture under `tests/fixtures/` (no DUID,
  device IP, or DB data), or make scenario E read the snapshot lazily and skip
  cleanly when it is absent.
- Make scenarios A–D independent of E in the runner.
- Add a `--offline`/`--fixture` path so the suite is deterministic.

### QR-04 (P1) — Editing Home (or refreshing) unhides the dock behind the grid

**Where:** `apps/Launcher/main.js:935-944` (`renderDock` sets
`el.dock.hidden = !state.dock.length` without checking the current view);
`:1206-1218` (`showGrid` hides the dock); `:1130-1152` (`toggleHome` calls
`renderDock`); `:1580-1628` (`adopt` calls `renderDock` on every refresh).

In Edit Home, pressing OK on any app calls `renderDock()`, which clears
`#dock[hidden]` while `state.view === "grid"`. The home dock then paints at the
bottom of the All apps screen over/under the grid. The same happens if a
visibility refresh or the Refresh control calls `adopt()` while the grid is
open. Reproduced: after one toggle, `dock.hidden=false` and `grid.hidden=false`.

**Recommendation**

- Make view ownership explicit: `renderDock` should only update children, and
  `showHome`/`showGrid` should own `#dock.hidden`.
- Add a harness assertion for dock/grid visibility in home, grid, and
  after-toggle states.

### QR-05 (P1 pending device proof) — The TVR-01 fix depends on `event.repeat`

**Where:** `apps/Launcher/main.js:1334-1341`, `:1349-1356`, `:1367`;
`tests/launcher_behavior_harness.js:187-192` always supplies `repeat`.

The modal guard only ignores repeats because `event.repeat` is true. If the
Tizen 6.0 web engine synthesizes repeated keydowns with `repeat: false` or
omits the property, the original P0 returns exactly as before: a held OK in a
modal activates the screen behind it.

The harness cannot detect this because it always sets `repeat`. Re-running the
current scenarios with `repeat: undefined` fails C (three toasts) and D (the
picker reopens).

**Recommendation**

- Verify `event.repeat` on the TV as a Phase 4 gate item.
- Prefer a transport-independent “OK is down” latch: set it on the first
  keydown, ignore every further OK keydown until keyup. This also removes the
  self-heal complexity.
- Add a harness mode that omits `repeat` and keep it green.

### QR-06 (P2) — Back cancels reorder, then the pending hold timer restarts it

**Where:** `apps/Launcher/main.js:1377-1385` sets `holdTimer`;
`:1388-1392` calls `cancelReorder` on Back; `:1315-1324` does not clear the
timer or `holdFired`.

Reproduced: hold OK → repeat enters reorder → Back cancels → 200 ms later the
original 600 ms timer fires, `reordering` becomes true again, and releasing OK
leaves the viewer in reorder mode. Back should end the gesture.

**Recommendation**

- `clearTimeout(state.holdTimer)` and reset `state.holdFired` on Back, cancel,
  showHome, and modal open.
- Add a hold/Back scenario to the harness.

### QR-07 (P2) — A first-run empty app list persists an empty dock forever

**Where:** `apps/Launcher/main.js:1580-1628` (`adopt` seeds even when
`apps.length === 0`), `:1591-1597` (stale recovery requires
`state.dock.length < 2 && stale`), `:1609-1615` (first-run default).

If the first `getAppsInfo()` returns an empty list (a transient firmware or
permission error), the launcher persists `{dock: [], seeded: true,
dockOrder: true}`. On later boots with the real list, `resolveDock([], …)` is
empty and `stale` is false (`[].some(...)`), so `defaultDock()` is never
applied. The dock stays empty until the viewer manually rebuilds it.

**Recommendation**

- Only mark a first-run dock as seeded when `apps.length > 0`.
- Recover when `state.dock.length === 0` as well as the stale-seed case.
- Add a two-boot harness scenario (empty first response, real second response).

### QR-08 (P2) — Cold-boot failure has no retry path, and the loading state is contradictory

**Where:** `apps/Launcher/main.js:1648-1675` (cold path never calls
`renderUtils`), `:1630-1640` (error sets only `#empty`), `:1193-1201`
(utilities are the only retry UI), `apps/Launcher/index.html:58-61` (the hint is
always visible).

On a cold boot with no cache and a failed `getAppsInfo()`:

- `#empty` shows the error;
- `#utils` has **0** children, so there is no Refresh control;
- `readAppsCache()` is null, so `visibilitychange` never re-fetches;
- the hint “Press OK to try again” is not wired to anything.

The cold **loading** state also reuses `#empty`, so it displays “Loading
apps…” above “Press OK to try again.” — telling the viewer to retry while the
app is still loading. The OK path on an empty dock is a no-op.

**Recommendation**

- Render `#utils` before the first fetch (or at least render the Refresh
  control), and wire OK/Back on the empty state to `refreshApps()`.
- Use a separate loading element, or hide the retry hint until the error state.
- On a failed re-fetch with a usable cache, show a toast instead of covering the
  cached UI with an error (see QR-10).

### QR-09 (P2) — Refresh while the grid is open can leave focus/index stale

**Where:** `apps/Launcher/main.js:1580-1628` (`adopt` replaces `state.grid`),
`:1028-1045` (`paintFocus` uses `state.gridIndex` without clamping),
`:1089-1093` (`scrollGrid`), `:1630-1640` (fetch error).

Phase 2 made mid-session refreshes common (5-minute visibility re-check,
Refresh utility). If the new list is shorter, `state.gridIndex` can exceed
`state.grid.length`; `gridNodes[index]` is undefined, so the plate/focus
disappears and the grid can stay scrolled past the content. The same gap exists
for `state.dockIndex` and `state.utilIndex`. This is TVR-15, now easier to hit.

**Recommendation**

- Clamp `gridIndex`/`dockIndex` in `adopt()` (and `toggleHome`) and reset the
  plate/chip caches after rebuilding children.
- Add a behavior scenario that shrinks the app list while the grid is open.

### QR-10 (P2) — A refresh error overlays a usable cached launcher with a dead retry prompt

**Where:** `apps/Launcher/main.js:1630-1640`.

A cached launcher can be fully usable when a background refresh fails; the
error callback still unhides `#empty` and writes a technical message + the
unwired “Press OK” hint over it. The user loses the visual state but the keys
still act on the cached app list, which is confusing.

**Recommendation:** toast the error, keep the cached UI, and offer Refresh from
the utilities. Reserve the full-screen empty state for “no data at all”.

### QR-11 (P3) — Unguarded `play().catch()` on `visibilitychange`

**Where:** `apps/Launcher/main.js:1696-1698`; compare the guarded call at
`:216-217`.

`el.wallpaper.play().catch(...)` assumes `play()` returns a Promise. The rest of
the file deliberately guards this (`if (p && p.catch)`), implying older TV
engines are a concern. On an engine where `play()` returns `undefined`, the
resume handler throws a `TypeError` and skips its remaining work.

**Recommendation:** use the same guarded helper everywhere; wrap the call in
`try/catch`.

### QR-12 (P3) — `defaultDock` can spend a slot on Settings, which is then filtered out

**Where:** `apps/Launcher/main.js:698-712` (fill accepts `isConsumer`, which
includes `com.samsung.tv.coba.setting`), `:1617-1619` (the final filter removes
`SETTINGS_APP`).

On a TV whose alphabetical fill reaches Settings, Settings consumes a dock slot
and is then dropped, so the dock can end up with fewer than `MAX_DOCK` tiles
even though another usable app was next. The target snapshot does not list
Settings, so this is latent today.

**Recommendation:** exclude `SETTINGS_APP` (and any other non-dockable id) in
`defaultDock` before the cap; assert `defaultDock(apps)` never returns Settings.
While there, replace the comparator `return a < b ? -1 : 1` with a
`localeCompare`/`Intl.Collator` comparison so equal names sort deterministically.

### QR-13 (P3) — Concurrent `fetchApps()` calls have no in-flight guard

**Where:** `apps/Launcher/main.js:1642-1646` (Refresh), `:1692-1695`
(visibility), `:1657-1661` (stale cache), `:1630-1640` (callback).

Two refreshes can overlap (Refresh + visibility, or quick app switches). Both
callbacks call `adopt()`; an older response can overwrite a newer one. There is
also no feedback while a fetch is in flight.

**Recommendation:** use a single in-flight promise or a monotonically increasing
generation token; ignore stale callbacks.

### QR-14 (P3) — Dead code and an unreachable “Quick rail”

**Where:** `apps/Launcher/main.js:22` (`GRID_COLS`), `:112-113`
(`utilPlate`/`railPlate`), `:585-593` (`setGlow` is `if (true) return`),
`:763-768`/`:818` (`__toggle`), `:956-959` (`clearFocus`), `:1432-1441`
(`USER_IDS`), `:1581-1584` (`showAll`/`allReset`), `:851-902`/`:1283-1288`
(rail zone), `apps/Launcher/style.css:391-392` (`.rail { display:none }`).

`state.zone = "rail"` is never assigned, so the entire rail focus/activate
path is unreachable; the CSS retires the rail. `setGlow`/`hexToRgba`/
`brandColor`, `GRID_COLS`, `USER_IDS`, `showAll`/`allReset`, `__toggle`,
`clearFocus`, and the two plate elements are dead. This is TVR-33, but it also
means the design doc's “Down → Quick rail” navigation does not exist.

**Recommendation:** delete the dead path now (or implement it), and update
`LAUNCHER-DESIGN.md` §7 so it describes the shipped controls popover.

### QR-15 (P3) — Input is not gated during the cold load

**Where:** `apps/Launcher/main.js:1648-1675`, `:1238-1298`, `:1206-1218`.

During “Loading apps…” the user can press Up and OK; `state.apps` is empty, so
they can open an empty grid and then `adopt()` replaces the content behind
them. The result is a confusing transition, not a crash.

**Recommendation:** ignore navigation/activation until the first adopt (or until
an error state), or make the loading state a real focusable screen.

---

## 4. Findings carried over from the TVR register

These are not new; they remain open and are the reason the release is still
NO-GO. The canonical list is [`TVR-FIX-PLAN.md`](../TVR-FIX-PLAN.md).

| ID | Sev | Finding | Still relevant to the recent work |
|---|---|---|---|
| TVR-03 | P1 | Apple TV, Browser, YouTube TV missing from All apps; prefix dedupe drops distinct apps | **Yes** — Phase 2's fill can put hidden apps in the dock (QR-01) |
| TVR-04 | P1 | Grid scrolls over the clock/shelf/utilities | **Yes** — refresh now calls `adopt()` mid-session |
| TVR-05 | P1 | Deploy scripts pass an app ID to `tizen run -p` | **Yes** — `build-windows.ps1:141`, `deploy-launcher.sh:46`, `install.py:430` |
| TVR-06 | P1 | Color/media-key claims not backed by registration | **Yes** — README still says “media keys” |
| TVR-08 | P1 | HDMI/source switching unproven; no `tv.window` privilege | **Yes** — controls copy still advertises it |
| TVR-10 | P1 | Unix/installer auto-import private family photos; `.gitignore` misses media types | **Yes** — `deploy-launcher.sh:15,28`, `install.py:98-101,410` |
| TVR-13 | P2 | Empty/error “Press OK to try again” not wired | **Worse** on cold boot (QR-08) |
| TVR-14 | P2 | Toasts overlap the dock; carousel toasts every 45 s | Unchanged |
| TVR-15 | P2 | Stale plate/chip/index state | **More likely** after refresh (QR-09) |
| TVR-19 | P2 | Corrupt cached app list not validated | Unchanged; the new visibility check trusts `c.t` |
| TVR-22 | P2 | WGT contains `.tproject`, README, zero-byte SVG, oversized icon | The current `build/CleanHome.wgt` still does |
| TVR-23 | P2 | Package check misses SVG/zero-byte/XML/icon; `test-home.ps1` misses `node --check` | Unchanged |
| TVR-24 | P2 | Docs describe unimplemented behavior | See §6 |
| TVR-25 | P2 | No redistribution review/notices | No LICENSE/notice file in the tree |
| TVR-26 | P2 | WGT predates fixes | Confirmed: hash `3c5568…d1ed4` |
| TVR-29 | P3 | `safeIconPath`/`safeLocalAsset` allow absolute/`..` paths | Unchanged |
| TVR-31 | P3 | Wallpaper thumb-only check, no `onerror`, rapid transitions | Unchanged |
| TVR-33 | P3 | Dead code | Expanded by QR-14 |
| TVR-34 | P3 | Weak grid focus cue / low contrast | Unchanged |
| TVR-35 | P3 | 10 s network poll, 15 s clock, hidden work | Unchanged |
| TVR-36 | P3 | App-icon transform overflow | Unchanged |

---

## 5. Test-suite quality

The new harness is the biggest quality improvement in this change set. It runs
the real `main.js`, stubs only the platform, advances a fake clock, and asserts
observable state. Keep it.

Gaps that let the findings above through:

1. **No reorder test.** QR-02 and QR-06 are invisible to the current suite.
2. **No view-state test.** Nothing asserts `#dock.hidden`/`#grid.hidden` in Edit
   Home, so QR-04 is invisible.
3. **No `event.repeat`-less mode.** QR-05 cannot fail the suite.
4. **Snapshot dependency.** QR-03 makes the suite non-portable.
5. **No empty/error lifecycle test.** QR-07/08 are untested.
6. **No first-run-empty test.** A two-boot scenario would catch QR-07.
7. **No “dock is manageable” invariant.** QR-01 is baked into scenario E.
8. **No cache-path test.** The 6-hour cache, 5-minute visibility refresh, and
   corrupt-cache behavior are only covered by static assertions.
9. **Test isolation.** `tests/test_package.py:71-79` zips the live
   `apps/Launcher`, so a developer's local `config.js` or
   `wallpapers/family/` can fail an otherwise clean suite. Exclude ignored
   files or build from a fixture.
10. **Gate command.** `tools/test-home.ps1` does not run `node --check` even
    though the Phase 1/2 gate does. TVR-23 covers this; it is still a gap in
    the “all host checks” command.
11. **Node is optional and silent.** `test_launcher_behavior.py:43-47` skips the
    only behavioral coverage when Node is absent, while `test-home.ps1` still
    prints “all host checks passed”. Make Node required for the release gate or
    fail loudly.
12. **No tooling tests.** There are no tests for the build/deploy/setup scripts,
    `secret-scan.py`, `preview_server.py`, `prepare-family-wallpapers.py`, or
    the package-check bypasses in T-05. The family opt-in regression (T-02) has
    no test at all.
13. **Nested assets are not scanned.** `test_launcher_offline.py:35-37` globs
    only top-level `apps/Launcher/*.{js,html,css,json,xml}`; nested `icons/*.svg`
    and other package assets can contain remote references without failing.
14. **Package test codifies the junk payload.** `test_package.py:71-79` zips the
    live launcher and expects the checker to accept `.tproject`,
    `wallpapers/README.md`, and the 0-byte SVG, so it reinforces TVR-22 instead
    of an intended allowlist.
15. **Secret-scan behavior is untested.** No test covers a real secret match,
    redaction, Git-unavailable failure, or a false positive.

---

## 6. Documentation accuracy

The docs sync improved README/LAUNCHER-DESIGN and correctly labels the signed
WGT as stale. Remaining issues:

| ID | Sev | Finding |
|---|---|---|
| DOC-01 | P2 | README:15 says “D-pad, OK, Back, and media keys”, but no media key is handled and no key is registered. Q3 already decided to remove this claim (TVR-06). |
| DOC-02 | P2 | `DEVICE-TEST.md:47-52` says `-Install` makes Clean Home “launch once”, but `build-windows.ps1:141` uses the app ID with `tizen run -p` (TVR-05). The short checklist also lacks the TVR §7 checks (first-run dock, modal OK, grid scroll, refresh, boot toast). Either fix the script or rewrite this section. |
| DOC-03 | P2 | `LAUNCHER-DESIGN.md` §3 (“focus memory persists”), §7 (“Down → Quick rail”, “Back → Stay/Samsung Home”, two-pane settings), and §8 (host customiser) are not implemented. The disclaimer at the top helps, but §12 marks “Done” and the nav map reads as current. Mark these explicitly as future intent. |
| DOC-04 | P2 | “All apps” is curated (`visibleApps`), not all installed apps. The Q2 decision is recorded in the tracker, but the README/design doc still call it All apps without the curation rule. |
| DOC-05 | P3 | `HARDENING-PLAN.md:5` says “Phase 3 mostly complete” and `:298` says the behavior test is deferred, but the TVR Phase 1/2 work has moved on. Its status line also uses different phase numbering (security phases vs TVR phases), which is easy to confuse with `TVR-FIX-PLAN.md`. |
| DOC-06 | P2 | No top-level `LICENSE` or third-party notices. The README says a public release needs redistribution rights; Q8 says rights are confirmed, but the notice file is still missing (TVR-25). |
| DOC-07 | P3 | `TV-READINESS-REVIEW-2026-12-03.md` line references are against `8b260c8`; after the Phase 1/2 edits they no longer point at the current code. Add a “baseline snapshot” note at the top. |
| DOC-08 | P2 | README's verification claim (“The suite covers…”) is not true on a clean checkout until QR-03 is fixed. |
| DOC-09 | P2 | README:117-123 says all files under `wallpapers/` and `wallpapers/thumbs/` are gitignored. The `.gitignore` covers `*.mp4`, `*.jpg`, `family/`, and `thumbs/` only; png/jpeg/webp/webm/m4v can be committed (T-02). |
| DOC-10 | P2 | README:189-190 says the package check fails on “credentials, build tooling, or any outbound URL”. It misses SVG/XML/nested paths and only recognizes three secret patterns (T-05); narrow the claim or strengthen the checker. |
| DOC-11 | P3 | `CERTIFICATE.md:143-144` says `SamsungCertificate/` is covered by `.gitignore`. It is not; only `*.p12`, `*.key`, etc. are ignored. Add the directory or correct the claim. |
| DOC-12 | P3 | Licensing is contradictory: TVR Q8 says redistribution rights are confirmed, while `HARDENING-PLAN.md:234` still leaves the license/third-party notices unchecked. Reconcile and record the actual approval. |
| DOC-13 | P3 | Q9 says to move `install.py`/`installer/` to `experimental/`; both remain in the root and the README calls the installer an optional developer tool. Either move them or revise the decision. |
| DOC-14 | P3 | `HARDENING-PLAN.md` still presents old findings as live (e.g. CH-01 shell injection, NEW-07 ~40 wallpapers, CH-07 missing family ignore) and records 107 tests. Mark it as a frozen baseline snapshot or add a current-status column. |
| DOC-15 | P2 | README:41 and `HOME-REPLACEMENT.md:262-269` call the recovery bundles “verified” and say `verify` proves the files were not altered. Until H-01/H-02 are fixed, `verify` ignores `SHA256SUMS` and trusts mutable manifests; describe the current guarantee as “matches the bundle manifest” and add the checksum-file check. |

---

## 7. Subsystem review — home and tools

### home/ (Home-replacement tooling)

The read-only posture and the transformer are strong: SQLite is opened with a
`mode=ro` URI, every local sdb subprocess is an argv list (no `shell=True`),
vconf keys and DB paths are allowlisted, staging names are generated from a
hash, the transformer works on a private copy and proves that only the intended
rows changed, and the tests cover idempotence, drift, duplicate rules, WAL
normalization, tampering, and sidecars.

The **verification/evidence chain is weaker than the docs claim**, however. The
recovery bundle is the last line of defense; it should be tamper-evident.

| ID | Sev | Finding |
|---|---|---|
| H-01 | P1 | `home/probe.verify_snapshot()` (`probe.py:201-233`) never reads `SHA256SUMS`; it trusts the mutable `MANIFEST.json`. Deleting `SHA256SUMS`, removing a file entry from the manifest, or editing a file **and** its manifest hash all return `[]` (“clean”). Reproduced with the test fixtures. `HOME-REPLACEMENT.md:224` says “verify proves the files were not altered”, which is not true for a coordinated or manifest-level edit. Verify `SHA256SUMS` and bind the manifest hash. |
| H-02 | P1 | `home/backup.verify()` (`backup.py:149-183`) also never reads `SHA256SUMS`; it trusts `BACKUP.json["files"]`. `_file_hashes()` (`:51-58`) excludes `BACKUP.json`, so `SHA256SUMS` cannot cover the manifest either. Reproduced: deleting `SHA256SUMS` or removing the `baseline.json` entry from `BACKUP.json` still returns `[]`. A bundle that is missing its checksum file is reported as clean. Include `BACKUP.json` in `SHA256SUMS` (write it last) and verify both. |
| H-03 | P2 | `probe.collect()` (`probe.py:109-117`) swallows every sidecar pull error (`except Exception: continue`) without recording it. A live `-wal`/`-journal` can be missing from the capture; `preflight`’s sidecar warning then has no idea. Record failed sidecars and block when the DB is WAL-mode or a journal exists. |
| H-04 | P2 | The `_uid()` allowlist (`sdb.py:166-176`) is latent-injectable: it accepts **any** command containing `${IFS}` and only rejects backticks/newlines/NUL. Current callers pass fixed or allowlisted strings, so there is no reachable path today, but this is the intended shell boundary. Public `Sdb.shell()`/`Sdb.push()` (`:154-163`) are unguarded and contradict `HOME-REPLACEMENT.md:401-402` (“only fixed operations … never accepts a command string”). Harden before any H3 write path. |
| H-05 | P2 | Baseline/app-id provenance is not bound: `home/cli.py:28-39` accepts operator `--model`/`--firmware`, and `transform` (`transform.py:219-230`) does not compare `--app-id` with `baseline["app_id"]`. A baseline from any same-schema DB can be declared the supported device. Prefer building baselines from a verified probe manifest and require an explicit override. |
| H-06 | P2 | `backup.create()` (`backup.py:94-146`) only compares the copied DB with the source manifest; baseline/vconf/device/api-v2/sidecars are re-hashed for the bundle but not compared with the source manifest. A TOCTOU change or an unlisted sidecar is accepted. Compare every copied file to the source manifest. |
| H-07 | P2 | Partial artifacts are written in place: `backup.create()` leaves the destination after most failures (`:94-146`; only the DB-hash mismatch cleans up), `probe.collect()` leaves a partial snapshot and refuses to reuse the directory (`probe.py:80-82,103`), and `transform` copies the candidate before the inner `try` (`transform.py:271-275`). Use temp-dir/atomic-rename and clean up on failure. Retries currently need manual deletion. |
| H-08 | P3 | Transformer edge cases: a foreign-owned `XF86Home` row that already points at the app is accepted as “already applied” (`transform.py:249-263`); `ui_type=""` is treated as NULL (`:265-271`); an existing `--output` is overwritten (`:349`); `--app-id` is not checked against the baseline; and `check_drift()` (`guards.py:196-234`) is fully tested but **not called** by preflight or transform. |
| H-09 | P3 | `--app-id`/`STAGE_RE` validation uses `re.match` with `$` (`guards.py:18`, `sdb.py:21`), which accepts a trailing newline (and `STAGE_RE` allows `.`/`..`). Use `fullmatch`/`\Z` and reject control characters. |
| H-10 | P3 | Privacy/permissions: the whole `api/v2` response is persisted (`probe.py:152`), not an allowlisted subset; the snapshot contains the DUID; `chmod(0o600)` is mostly a no-op on Windows; and probe snapshots are not hardened at all (`probe.py`), while `HOME-REPLACEMENT.md:220` says only device facts are collected. Persist an allowlist and document the DUID. |
| H-11 | P3 | Verification claims in `HOME-REPLACEMENT.md`/`RECOVERY.md` are stronger than the code: `verify` proves integrity (`:224`), `sdb.py` exposes only fixed operations (`:401-402`), `home/apply.py` is described in present tense (`:329`) although no apply path exists, “read-only” is used while UID-901 staging performs `cp`/`rm` on the TV (`sdb.py:205-217`), and “deterministic” (`:295`) overclaims byte-for-byte stability across SQLite builds. Correct the wording or implement the gate. |
| H-12 | P3 | `open_readonly()` (`schema.py:31-44`) uses `mode=ro`, which can still create/write `-shm` for a WAL database; verify could see sidecar hash drift. Prefer a private copy or `immutable=1` for fixed snapshots. `preflight` also trusts manifest/baseline values rather than recomputing them from the DB (`preflight.py:109-121`). |
| H-13 | P3 | Test gaps: no argv/`_uid` injection test, no source-hash immutability assertion, no backup `SHA256SUMS`/manifest tamper test, no sidecar-failure test, no preflight branch isolation, no `--diff-out` assertion, and no `python -m home` smoke test. The `FakeAdapter` always fails sidecar pulls (`tests/home_fixtures.py`), so probe sidecar behavior is not exercised. |

The docs correctly state that no `home` write path has been proven, vconf is
unreadable on this firmware, and the no-op restore drill is still the gate.
Keep that honesty; just make the **verification** claims match the code above.

### tools/ (build, deploy, package, preview)

| ID | Sev | Finding |
|---|---|---|
| T-01 | P1 | (TVR-05) All three deploy paths pass the **app** id to `tizen run -p`, which takes a **package** id: `build-windows.ps1:141`, `deploy-launcher.sh:12,46`, `install.py:430`. `build-windows.ps1` also ignores the `run` exit code. `-Install` can install successfully and then report a failure; `DEVICE-TEST.md:51-52` still says it launches once. |
| T-02 | P1 | (TVR-10) `deploy-launcher.sh:15,28` and `install.py:98-101,410` default to `~/Pictures/Clean Home/Family` and auto-import it. `setup.sh` without `--family` inherits that default. `.gitignore:12-15` ignores `wallpapers/*.mp4`, `*.jpg`, `family/`, and `thumbs/` but misses `*.png`, `*.jpeg`, `*.webp`, `*.webm`, and `*.m4v`, which the catalog supports (`build-wallpaper-catalog.py:16-17`). Make family import explicit on every path and ignore all supported media. |
| T-03 | P1 | `tools/setup-tizen.ps1:32-35,56-58` computes `$PackageManager` **before** installing Tizen Studio, then still tests the stale null after the installer runs. On a clean machine it always throws “package-manager-cli was not installed.” Recompute the path after installation and add a fresh-install test. |
| T-04 | P1 | `tools/preview-windows.ps1:33-35` passes paths through `Start-Process -ArgumentList`, which joins arguments without quoting. The documented checkout path contains a space (`Application Development`), so Python receives `C:\...\Application` and exits with “can't open file”. Reproduced locally with a tiny argv printer. Quote the arguments or invoke the process directly. |
| T-05 | P2 | (TVR-22/23) `check-package.py` is a string/prefix guard: `<access\n…>` bypasses the `"<access "` test, CSP is only checked for presence, `.svg` is not scanned for URLs/secrets, nested `foo/tools/...` bypasses the prefix list, and zero-byte files/icon dimensions are not checked. Its forbidden-prefix list also omits `home/`, `installer/`, `tests/`, and `snapshots/`. The current WGT still contains `.tproject`, `wallpapers/README.md`, a 0-byte `disneyplus.svg`, and a 390 KB `icon.png`. Parse the manifest and use a payload allowlist. |
| T-06 | P2 | `secret-scan.py:65-67` prints up to 160 characters of the matching line, so a real secret is echoed to the terminal/CI log. Print the path/line/label and redact the value. |
| T-07 | P2 | `secret-scan.py:31-43` fails open: if `git ls-files` cannot run (Git absent, not a repo, permissions), it silently scans only `config.js` and prints “secret scan: clean” with exit 0. Treat Git failure as an error or add a filesystem fallback. |
| T-08 | P2 | `build-windows.ps1:75,104-113` never clears `OutDir` or proves the `.wgt` it copies was produced by this run; it picks the newest file in the directory. A stale signed artifact can be copied and still pass the package check. Clear the output directory or capture a pre-run file list. |
| T-09 | P2 | Most supported tooling has no tests: `deploy-launcher.sh`, `build-windows.ps1`, `setup.sh`, `setup-tizen.ps1`, `preview-windows.ps1`, `preview_server.py`, `prepare-family-wallpapers.py`, `secret-scan.py`, and `check-home-env.ps1`. The family opt-in regression in particular has no test. |
| T-10 | P3 | Address validation is inconsistent: `setup.sh:34` accepts any dotted quad (including `999.999.999.999`), `build-windows.ps1:128-133` rejects CGNAT, and `install.py:71-73` accepts CGNAT. Use one shared private/LAN policy or document the difference. |
| T-11 | P3 | `install.py:311-329` returns without a response when `_file()` is false, so `/bg` hangs if `BG` is empty (no local wallpaper) and a missing `/installer/*` asset hangs. Send a 404. This is an optional developer tool, but it is still shipped in the root. |
| T-12 | P3 | (TVR-27) `install.py` is still not Windows-ready (`TIZEN`/`SDB` omit `.exe`/`.bat`, and `/api/install` invokes `bash`). Q9/Phase 5 plans to move it under `experimental/`; either do that or make the limitation explicit at the top of the file and revise the README. |
| T-13 | P3 | The supported `tools/` directory contains many one-off probes (`analyze-apps.py`, `bloat-report.py`, `categorize-apps.py`, `count-origin.py`, `curated-preview.py`, `name-bloat.py`, `split-report.py`, `find-*.py`, `build-catalog.py`). They hard-code `/tmp` (not Windows-ready) and `build-catalog.py` writes a `docs/app-catalog.md` that is not present. Move them under `tools/dev/` or `experimental/`. |
| T-14 | P3 | `check-home-env.ps1:33-50` adds “Certificate Manager” to `$missing` when only the `.bat` wrapper exists, even though it also adds a separate bat key. A machine using `certificate-manager.bat` is reported as missing. |
| T-15 | P3 | `preview_server.py:17-20` serves any caller-supplied directory and inherits directory listings/dotfile behavior from `SimpleHTTPRequestHandler`. Restrict it to `apps/Launcher`, disable listings, and reject symlinks outside the preview root. |
| T-16 | P3 | `preview.sh:12,19` assumes `python3` and macOS `open`; there is no `python` fallback and no `xdg-open` path. `preview-windows.ps1` has the quoting bug in T-04. |
| T-17 | P3 | `build-wallpaper-catalog.py:54-67` can emit duplicate IDs when two files share a stem (`clip.jpg` + `clip.mp4`) and carries `category`/`name` forward from a previous catalog without checking file identity. A stale `category:"family"` can misclassify local media. |
| T-18 | P3 | `build-windows.ps1:71-73,105` does not validate `-Profile`; a leading-dash or malformed value is passed to Tizen, which may parse it as an option. Validate against `tizen security-profiles list` or a strict pattern. |

What is already good in `tools/`: the current package check and secret scan run
clean on this tree; the Windows build stages only `apps/Launcher` and verifies
the package before install; the Tizen installer download is SHA-256 pinned; the
preview server binds loopback only; family composites are generated in a staging
directory, not in Git; and `deploy-launcher.sh` removes local config/cert files
before packaging.

---

## 8. What is already good

- **The Phase 1 activation model is mostly sound.** Setting a suppression flag
  on a modal's fresh OK keydown and consuming it on keyup fixes the double
  action in the normal case, and the fresh-key self-heal handles a dropped
  keyup. The comment explains why repeats must not clear it.
- **Phase 2 removes the demo seed from the Tizen path.** The cold boot shows a
  loading state and fetches from the real list; the browser preview keeps demo
  data. The stale-seed recovery does fix the target's one-tile Browser dock.
- **`showTitle` now keys on the label set**, so the shelf title follows a
  refresh/reorder instead of showing a stale app name.
- **The cache TTL and visibility policy are documented** in the README and the
  plan, and the dead `addAppInfoEventListener` hook is gone with a clear
  explanation.
- **The behavior harness is a real asset:** real source, fake clock, no
  network, observable assertions, and a Python wrapper that skips cleanly when
  Node is absent.
- **Static security remains strong:** no outbound URLs, beacons, WebSocket, or
  network grants; app names use `textContent`; the CSP is narrow; the package
  check and secret scan are clean on this tree.
- **The Home tooling's read-only core is strong:** argv-only sdb calls,
  allowlisted vconf/DB paths, read-only SQLite, schema fingerprints, a
  copy-and-prove transformer, and offline tests for idempotence/drift/tamper.
  Treat H-01/H-02 as the remaining integrity work, not a reason to discard it.
- **The docs are unusually candid** about the no-go state and the unproven
  recovery path.

---

## 9. Recommended order

1. **QR-02, QR-06** — fix key state before anyone tests reorder on the TV.
   Ignore repeats while reordering; clear the hold timer on Back/cancel.
2. **QR-01 + TVR-03** — make the dock fill use the visible set (or add the
   keep-list now) and add the dock⊆grid invariant. This is a Phase 2/3
   boundary fix.
3. **QR-04, QR-09** — make view visibility and index clamping explicit; add
   view-state tests. This belongs with Phase 4.
4. **QR-03** — make the behavior suite portable (fixture or skip), then add the
   missing scenarios above.
5. **QR-05** — verify `event.repeat` on the TV and add the repeat-less harness
   mode; if it cannot be verified, switch to an explicit key-down latch.
6. **QR-07, QR-08, QR-10** — finish the cold-boot/error lifecycle and the
   loading state.
7. **T-03, T-04** — fix the fresh-machine setup and the path-with-spaces preview;
   both block the documented workflow on this checkout.
8. **TVR-05, TVR-10** — fix the deploy/run package ID and make family photos
   opt-in on every path before any device test.
9. **T-05, T-06, T-07** — strengthen the package check and secret scan (payload
   allowlist, redaction, fail-closed), then add the tooling regression tests
   (T-09).
10. **H-01, H-02** — before any Home use, make snapshot/bundle verification read
    `SHA256SUMS` and cover the manifest; add a test that deleting the checksum
    file or editing the manifest fails closed. Then H-03…H-06.
11. **TVR-04, TVR-03 UI, TVR-06/08** — continue the existing plan.
12. Only after all standalone P0/P1 and QR-01…QR-05 are closed: rebuild the WGT,
    record the new SHA-256, and run the expanded device checklist. Any Home
    write path additionally requires H-01/H-02 and the no-op restore drill.

Do not use the existing `build/CleanHome.wgt`; it is the pre-fix artifact
(`3c5568…d1ed4`).

---

## Appendix A — Snapshot filter/dock audit

Input: `snapshots/q70a-first/tv/app-list.txt` (43 apps, read-only capture).

- Dock produced by the current first-run code:
  `Netflix · Prime Video · YouTube · Gallery · Spotify - Music and Podcasts ·
  AMC · AMC+ · Angel Studios · Apple TV`
- All-apps grid: 36 apps; **Apple TV is not one of them**.
- Persisted `cleanhome.v2.dock` matches the nine tiles above.
- Consequence: the Apple TV tile is visible on Home but cannot be removed
  through Edit Home (QR-01).

The same audit on the 8-app harness fixture produces a dock that includes
`Internet` (Browser), which is also absent from the grid.

## Appendix B — Reproducing the audits

All commands below are host-side and do not contact a TV.

```powershell
# Base gate
python -m unittest discover -s tests -t . -v
node --check apps/Launcher/main.js
node tests/launcher_behavior_harness.js
python tools/secret-scan.py

# Fresh-clone behaviour-test failure (QR-03): run the harness from a copy
# without snapshots/, or temporarily move snapshots/ aside.

# Repeat-less modal failure (QR-05): copy the harness and replace
#   repeat: !!repeat,
# with
#   repeat: undefined,
# then run it. Scenarios C and D fail.

# Edit Home dock visibility (QR-04): boot the harness, press Up, Right x2,
# OK, then OK on the first grid tile; assert #dock.hidden is still true.

# Reorder lock (QR-02): press OK fresh on the dock, advance 500 ms, send two
# repeat OK keydowns; observe the "Dock order saved" toast.

# Back timer (QR-06): add a repeat, press Back (10009), advance 200 ms, and
# inspect state.reordering / the reorder eyebrow.
```

---

*This review is host-side only. No TV was connected, installed to, or modified.*
