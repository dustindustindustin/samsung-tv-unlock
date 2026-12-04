# Clean Home — TV Readiness Review

> **Historical point-in-time review.** Findings and hashes below describe the
> 2026-12-03 checkout and artifact. Current status lives in
> [`TVR-FIX-PLAN.md`](../TVR-FIX-PLAN.md) and
> [`IMPLEMENTATION-PLAN-2026-12-04.md`](../IMPLEMENTATION-PLAN-2026-12-04.md).

**Review date:** 2026-12-03  
**Reviewed commit:** `8b260c8` (`main`, clean working tree)  
**Artifact inspected:** `build/CleanHome.wgt`  
**Artifact SHA-256:** `3c5568085eb43e27f4eb0ab5ddb24321764f4eea2b0b7e121bfd74d5135d1ed4`  
**Scope:** standalone offline launcher (`apps/Launcher`), build/package/deploy tooling, launch-time behavior, docs, and tests.  
**Out of scope:** the opt-in Home-button takeover (`home/`, `experimental/`) and the quarantined Spotify/agent/installer paths, except where they affect the standalone test path.  
**TV contact:** none. This review did not connect to, install on, or change the TV.

---

## 1. Verdict

**NO-GO for the first TV test in its current state.**

The package is clean, signed, and offline, and the static hardening is in good shape. However, the current launcher has two release-blocking behavioral defects and several high-impact content/first-run defects:

1. **Pressing OK in the wallpaper picker or the controls popover also runs the underlying launcher action.** The picker/popover closes and immediately reopens, or the action fires twice. Confirmed in the browser preview.
2. **The first-run dock is seeded from demo app IDs, not the TV's real app list.** A fresh run against the target TV's 43-app snapshot produced a dock containing **only the Browser**. The intended `defaultDock()` is never reached.
3. **Installed apps are silently missing.** The same snapshot loses **Apple TV**, **Browser**, and **YouTube TV** from "All apps"; YouTube TV is incorrectly treated as a duplicate of YouTube. Apple TV cannot be launched from Clean Home at all.
4. **"All apps" scrolling paints over the clock, shelf title, and utilities.** With 36 visible apps, scrolling to later rows visibly breaks the layout.
5. **The documented install command calls `tizen run` with an app ID where the CLI requires a package ID.** The app installs, but the build/deploy scripts report a failure instead of launching it.

The remaining findings are important polish, TV-integration verification, packaging, and test-coverage issues. Fixing the two P0s and the P1 set should make the package suitable for the first supervised device test.

### Readiness scorecard

| Area | State | Notes |
|---|---|---|
| Package builds and signs | **Pass** | Signed WGT exists; package check clean; hash recorded |
| Offline/static security | **Pass** | No beacons, remote URLs, tokens, or network privileges found |
| Manifest/CSP | **Pass with verification** | Minimized privileges and CSP; Tizen acceptance still unverified |
| Preview runtime | **Fail** | Modal double-action; grid overlap; stale labels |
| First-run behavior | **Fail** | Dock seeded from demo IDs; only Browser on the target snapshot |
| App visibility | **Fail** | Apple TV/Browser/YouTube TV unreachable; "All apps" is curated, not all |
| Deployment scripts | **Fail** | `tizen run -p <app-id>` is wrong; install path reports failure |
| Device API integration | **Partial** | HDMI/source, color keys, resume, and several hard-coded app IDs unverified |
| Tests | **Partial** | 107 tests pass, but they are static; no behavior or Tizen-mock test |
| Docs | **Partial** | Several current-behavior claims are stale or overstated |
| Licensing | **Open** | Brand marks and Outfit font still need redistribution review |
| **Overall** | **NO-GO** | Fix P0/P1, rebuild, then run the device checklist |

---

## 2. What was reviewed and how

Evidence used:

| Source | Use |
|---|---|
| `apps/Launcher/main.js`, `style.css`, `index.html`, `config.xml` | Full source review |
| `build/CleanHome.wgt` | Payload inspection; hashes of `main.js`, `style.css`, `index.html`, `config.xml`, `icon.png` match the source exactly; only generated `wallpapers.json` differs |
| `python -m unittest discover -s tests -t .` | **107 tests pass** |
| `node --check apps/Launcher/main.js` | Passes |
| `tools/check-package.py build/CleanHome.wgt` | `package check: clean`; SHA-256 above |
| Browser preview on `127.0.0.1:8090` | Keyboard interaction, modal behavior, grid scrolling, screenshots |
| Temporary Tizen mock + real 43-app snapshot | Realistic `getAppsInfo` path; first-run dock and filter audit |
| `snapshots/q70a-first/tv/app-list.txt` | Actual target app IDs and titles (read-only probe) |
| Tizen 6.0 TV Web API docs | `addAppInfoEventListener` availability, key registration, `VIDEOSOURCE`, `TVWindow` |
| `tizen run --help` | Confirmed `-p/--pkgid` means package ID |
| `tizen security-profiles list` | `cleanhome-q70a` is present and active |

The package is source-consistent at the reviewed commit. The findings below are therefore source findings, not stale-artifact findings.

---

## 3. Release-blocking findings (P0)

### TVR-01 — OK in a modal also activates the screen behind it

**Severity:** P0  
**Status:** Confirmed in preview  
**Files:** `apps/Launcher/main.js:1326-1342`, `:1344-1364`, `:1375-1387`, `:378-381`, `:472-500`, `:1169-1201`

**What happens**

`onKeyDown` handles OK (`keyCode 13`) inside the wallpaper picker and controls popover:

- Wallpaper picker: calls `wallActivate()`, which applies the wallpaper and closes the picker (`:378-381`).
- Controls popover: calls `controlsActivate()`, which closes the popover and runs the selected action (`:472-500`).

`onKeyUp` has no modal guard. It clears the hold timer and calls `activate()` (`:1375-1387`). Because `closeWallPicker()`/`closeControls()` have already set their state flags to `false`, `activate()` runs against the underlying view:

- From the utilities row, OK on the wallpaper picker reopens the picker immediately after applying the wallpaper.
- From the utilities row, OK on a controls item reopens the controls popover. Selecting a control such as **TV** or **Samsung Home** therefore produces both the intended action and a re-opened popover.
- For the **Family carousel** control, the popover intentionally stays open; the key-up then calls `activate()` while `controlsOpen` is still true, which is another unintended activation path.
- Holding OK in a modal repeats the same keydown path and can also enter reorder or trigger other root behavior after the modal closes.

**Why it blocks a TV test**

This is the primary interaction for two core surfaces. On the TV, the user cannot select a wallpaper and stay on Home, and cannot use the Settings popover normally. This is not a cosmetic issue.

**Fix direction**

Pick a single activation model for OK:

- Preferred: do all OK activation on `keyup`, and use `keydown` only for hold-to-reorder detection; or
- Set a `state.suppressActivate = true` (or a dedicated `modalConsumedEnter` flag) whenever a modal consumes OK, and check it in `onKeyUp`. Do not rely on `wallOpen`/`controlsOpen`, because they are already `false` by key-up.
- Ignore `event.repeat` for OK while a modal is open.
- Add a behavior test: open each modal, press OK, assert the modal is closed and the underlying screen did not activate.

---

### TVR-02 — First-run dock is seeded from demo IDs; target gets a one-tile dock

**Severity:** P0  
**Status:** Confirmed with a Tizen mock and the target app-list snapshot  
**Files:** `apps/Launcher/main.js:31-52`, `:700-713`, `:1554-1594`, `:1614-1634`

**What happens**

On a cold start, `loadApps()` adopts `DEMO_APPS` before the real `getAppsInfo()` call:

```js
adopt(DEMO_APPS.slice());      // main.js:1632
setTimeout(fetchApps, 120);    // main.js:1633
```

`adopt()` treats the demo list as a real, user-seeded dock. Because `store` is empty, it calls `defaultDock(DEMO_APPS)`, saves `store.seeded = true` and `store.dockOrder = true`, and persists the demo IDs (`:1576-1581`).

Those demo IDs are mostly **10-character app IDs** (`3201907018807`, `111299001912`, etc.), while Tizen `getAppsInfo()` returns the **application IDs** (`org.tizen.netflix-app`, `9Ur5IzDKqV.TizenYouTube`, etc.). Only the demo entries whose IDs happen to be Tizen IDs can survive the later `resolveDock()` (`:1563-1575`).

With a mock `tizen.application.getAppsInfo()` returning the real 43-app snapshot, a clean origin produced:

- DOM dock: **one tile, "Browser"**
- `localStorage` `cleanhome.v2`: still the eight demo IDs
- shelf title: **"YouTube"** (stale; see TVR-11)
- visible "All apps": 36 of 43

On the target TV the same thing happens. The user's first impression is a nearly empty dock, not the curated default.

The fallback that was designed for this case, `defaultDock()` (`:700-713`), is only reached when `store.seeded`/`store.dockOrder` are false. The demo bootstrap makes them true first.

**Why it blocks a TV test**

A launcher whose first launch shows one unrelated tile is not testable as a launcher. The user can recover manually through **Edit Home**, but the out-of-box experience is broken, and the stale title compounds the confusion.

**Fix direction**

- Do not persist seed state from the demo bootstrap. Add an `adopt(apps, {bootstrap: true})` path that renders demo tiles without saving `store.seeded`, `store.dock`, or `dockOrder`; or
- Do not adopt demo data on Tizen at all. Render a lightweight loading state until `getAppsInfo` returns.
- After the real list arrives, run `defaultDock()` when the dock is empty, when it was only a bootstrap, or when `resolveDock()` returns zero/one tile.
- Correct `DEMO_APPS` to Tizen IDs if demo data remains for the browser preview.
- Normalize `store.dock` to `state.dock.map(a => a.id)` and save it after resolving.
- Add a test using the real app-list snapshot: fresh storage → real list → assert the dock contains the intended real apps, not only Browser.

---

## 4. High-priority findings (P1)

### TVR-03 — Installed apps are silently missing: Apple TV, Browser, and YouTube TV

**Severity:** P1  
**Status:** Confirmed by filter audit and the Tizen mock  
**Files:** `apps/Launcher/main.js:1410-1523` (`isCurated`, `dedupeBrands`, `visibleApps`)

A filter audit against the 43-app target snapshot produced 42 `isConsumer` apps, 37 `isCurated` apps, and **36 visible apps** — exactly matching the preview grid. The seven hidden apps and reasons:

| App | Tizen app ID | Reason |
|---|---|---|
| Apple TV | `com.samsung.tv.aria-video` | `isCurated` rejects all `com.samsung.` IDs unless in `SAMSUNG_KEEP`; Apple TV is not there |
| Browser | `org.tizen.browser` | `isCurated` rejects all `org.tizen.` IDs; Browser is not there |
| YouTube TV | `PvWgqxV3Xa.YouTubeTV` | `dedupeBrands` sees a name starting with "youtube" and drops it because `9Ur5IzDKqV.TizenYouTube` is present |
| Samsung Health | `com.samsung.tv.samsung-health` | `isCurated` rejects `com.samsung.` IDs |
| Chat Together | `com.samsung.tv.social-chat-app` | `isCurated` rejects `com.samsung.` IDs |
| Security Center | `J9fZJDMi1v.SecurityCenter` | Explicit `HIDE_IDS` entry |
| Samsung Promotion | `yL49PNFmjW.PromotionApp` | `isConsumer` rejects the name "promotion" |

The first three are almost certainly unintended:

- **Apple TV** is a user-facing app on the target and cannot be launched from Clean Home at all.
- **Browser** is in the default dock (`DEFAULT_IDS` includes `org.tizen.browser`) but is absent from **Edit Home** and **All apps**, so the user cannot remove it or re-add it through the UI.
- **YouTube TV** is a separate app from YouTube, but `dedupeBrands` (`:1499-1517`) drops any name starting with a brand prefix when a preferred ID is available. The same rule would drop **YouTube Kids** if installed, and could drop distinct apps named "Spotify…", "Plex…", etc.

**Fix direction**

- Add Apple TV to a keep list (`SAMSUNG_KEEP` or a new user-facing allowlist) and/or make `isCurated` honor `isKnownBrand`.
- Add Browser to the keep list, or remove it from `DEFAULT_IDS`; do not ship a dock tile the user cannot manage.
- Replace prefix-based dedupe with an explicit duplicate map (for example, drop the Cobalt YouTube wrapper only when the real Tizen YouTube app is present). Do not dedupe by a generic name prefix.
- Decide explicitly about Samsung Health, Chat Together, e-Manual, Glance, and Samsung GameBreaks; update the hide/keep lists and docs.
- Add an audit test against the real snapshot: assert the intended visible set, and fail if a user-facing app disappears without a documented reason.

---

### TVR-04 — "All apps" scrolls over the clock, shelf title, and utilities

**Severity:** P1  
**Status:** Confirmed in preview with 36 apps; visually captured  
**Files:** `apps/Launcher/style.css:68-79,110-145,239-258`, `apps/Launcher/main.js:1086-1090`

`scrollGrid()` applies a negative `translateY` directly to `#grid`:

```js
var offset = Math.max(0, (row - 2) * ROW_H);
el.grid.style.transform = offset ? "translateY(-" + offset + "px)" : "";
```

`#grid` is positioned at `top: 240px` and has no clipping (`overflow: visible`). When the user scrolls to row 3 and later, the whole grid — including its own box — moves upward. Tiles paint over the clock, the "APPS" eyebrow, the large shelf title, and the top-right utilities. The first row is cut off at the top of the TV, and the last row can extend below the stage.

In the 36-app mock, focusing index 20 produced `transform: translateY(-316px)`, with the first tile at the same vertical position as the clock. The screenshot showed:

- the clock and "GOOD EVENING" obscured by tiles,
- the large "Prime Video" title visible **between** grid rows,
- the top-right utility labels overlapped,
- the first row cut off at the top,
- a partial tile at the bottom edge.

**Why it matters**

The target TV has 36 visible apps, so scrolling is guaranteed on the real device. This is the main "All apps" surface and it will look broken at TV distance.

**Fix direction**

- Introduce a fixed grid viewport: a wrapper at a fixed position with `overflow: hidden`, and transform an inner `.grid` inside it. Do not transform the clipping container itself.
- Alternatively, hide the clock/shelf/utilities in grid mode and use a proper grid header.
- Clamp the scroll offset to `max(0, min(offset, contentHeight - viewportHeight))` so the last row does not over-scroll into blank space.
- Add a behavior/visual test at 36 apps that asserts the focused tile and the clock do not overlap.

---

### TVR-05 — Deploy scripts pass an app ID to `tizen run -p`, which expects a package ID

**Severity:** P1  
**Status:** Confirmed by CLI help  
**Files:** `tools/build-windows.ps1:141`, `tools/deploy-launcher.sh:46`, `install.py:430`

The Tizen CLI help states:

```text
-p (--pkgid) <package id>   Specify the Tizen package ID installed on the target.
```

All three scripts pass `tvunlock02.Launcher`:

```powershell
& $Tizen run -p "tvunlock02.Launcher"          # build-windows.ps1:141
tizen run -p "$APP_ID"                          # deploy-launcher.sh:46, APP_ID is the app id
[TIZEN, "run", "-p", APP_ID]                    # install.py:430
```

The correct package ID is `tvunlock02` (`config.xml:3`). Effects:

- `tools/build-windows.ps1 -Install` can install successfully and then fail to launch; it does not check the `run` exit code.
- `tools/deploy-launcher.sh` uses `set -e`; the failed `run` exits non-zero **after** a successful install, so `install.py` records the job as failed.
- `install.py`'s **Open** action always fails on a correct installation.

**Fix direction**

- Use `tizen run -p tvunlock02` in all three places (or the equivalent package-level launch command), and check its exit code.
- Keep `tvunlock02.Launcher` only where an application ID is required (for example, the Home DB work).
- Add a static test that asserts deploy commands use the package ID for `run`.

---

### TVR-06 — Color-key and media-key claims are not backed by registration

**Severity:** P1 (functional claim) / P2 (shortcut)  
**Status:** Confirmed by source and Tizen docs  
**Files:** `apps/Launcher/main.js:1671-1675`, `apps/Launcher/config.xml:12`, `README.md:15`

`main.js` handles:

- `keyCode 403` / `404` (red/green color keys) to cycle wallpapers,
- `keyCode 87` ("W") for the browser preview.

It never calls `tizen.tvinputdevice.registerKey()` or `registerKeyBatch()`. Tizen's TVInputDevice documentation states that only Arrow keys, Enter, and Back are delivered automatically; color keys and media keys must be registered first. The manifest declares the `tv.inputdevice` privilege, but that is necessary, not sufficient.

The README also claims "D-pad, OK, Back, and **media keys**", but no media key codes are handled at all (`MediaPlayPause` 10252, `MediaPlay`, `MediaPause`, etc.).

**Fix direction**

- If the color-key wallpaper shortcuts are wanted, register `ColorF0Red` and `ColorF1Green` (and any other keys) on load, inside a `try/catch`, after checking `getSupportedKeys()`.
- If media keys are not implemented, remove the README claim. If they are wanted, register and handle them explicitly.
- Add a static/behavior test that asserts every handled non-mandatory key is registered.

---

### TVR-07 — App-list auto-refresh hook does not exist on Tizen 6.0 TV

**Severity:** P1  
**Status:** Confirmed against the Tizen 6.0 TV Application API  
**Files:** `apps/Launcher/main.js:1649-1657`, `:1525-1541`, `:1659-1666`

The launcher tries to refresh the app list on install/uninstall:

```js
if (window.tizen && tizen.application &&
    tizen.application.addAppInfoEventListener) {
  tizen.application.addAppInfoEventListener(function (info) {
    if (info.eventType === "appinstalled" || ...) ...
  });
}
```

The Tizen 6.0 TV `ApplicationManager` does not expose `addAppInfoEventListener`. It exposes `addAppStatusChangeListener`, which reports whether an installed app becomes active/inactive, not install/uninstall events. The call is feature-detected, so it is a silent no-op.

Consequences:

- A newly installed app does not appear until the user presses **Refresh** or the 6-hour cache expires.
- An uninstalled app can remain in the cached list and in the dock until a refresh.
- The `getAppsInfo` cache (`6h`) makes the staleness window large.

**Fix direction**

- Remove the dead hook or replace it with a supported mechanism.
- Refresh the app list when the launcher becomes visible and the cache is older than a shorter threshold (for example, 5 minutes), or on every return from another app if the cost is acceptable.
- Keep the explicit **Refresh** control and make its state visible.
- Document the cache TTL.

---

### TVR-08 — HDMI/source switching is unproven and likely unreliable

**Severity:** P1 (if inputs are part of the test) / P2 (verification)  
**Status:** Code-level concern; device verification required  
**Files:** `apps/Launcher/main.js:392-417`, `:905-934`, `:1152-1167`, `apps/Launcher/config.xml:10-12`

The controls popover and rail advertise **HDMI 1–4** and **TV**. The code:

- reads only `info.connected` from `VIDEOSOURCE` (`:927-928`); `disconnected` and `signal` are ignored,
- reports a port as connected only if it is in `connected`,
- switches source by launching the Samsung source app with a custom application control:

```js
new tizen.ApplicationControlData("source", [name]),
new tizen.ApplicationControlData("input", [name])
tizen.application.launchAppControl(control, "com.samsung.tv.coba.source", ...)
```

Tizen's supported way to change a TV window's source is `tizen.tvwindow.setSource()` with a `SystemInfoVideoSourceInfo` object. That API requires `http://tizen.org/privilege/tv.window`, which the manifest does not declare. The current app-control payload is undocumented for this firmware and may simply open the Sources UI or fail.

Also unverified on the target app list:

- `com.samsung.tv.coba.livetv` (TV) is not present in the probe's `getAppsInfo` list.
- `com.samsung.tv.coba.source` (Sources) is not present.
- `org.tizen.ambientapp`, `org.tizen.menu`, `org.tizen.NetworkSetting-Tizen`, and `com.samsung.tv.csfs` are system-level IDs; their availability should be confirmed on the TV.

**Fix direction**

- If HDMI switching is in scope: add the `tv.window` privilege/feature, use `tizen.tvwindow.setSource()`, and read both `connected` and `disconnected` (plus `signal`) for status.
- If not, remove the HDMI controls or make them open the stock Sources UI with a documented fallback.
- Verify each hard-coded system app ID on the target and add fallbacks/toasts that name the missing capability.

---

### TVR-09 — First-run `getAppsInfo()` freeze arrives 120 ms after first paint

**Severity:** P1 (first-run UX) / P2  
**Status:** Code comment and flow; device timing to confirm  
**Files:** `apps/Launcher/main.js:1596-1634`

The code notes that `getAppsInfo()` blocks the main thread for roughly 4 seconds on this TV. On a cold start with no cache:

```js
adopt(DEMO_APPS.slice());      // first paint
setTimeout(fetchApps, 120);    // ~4 s main-thread block
```

The user gets about 120 ms of interactivity, then a freeze during the first launch. The cache path avoids this after the first successful fetch, but the first device test is exactly the cold-start case.

**Fix direction**

- Delay the real enumeration until after the first stable frame and a short idle period; at minimum, do not schedule it 120 ms after load.
- Show an explicit "Loading apps…" state rather than demo tiles that can be mistaken for real apps.
- On first run, keep the UI responsive as long as possible; the native call cannot be made asynchronous, so the delay/placement is the lever.
- Consider refreshing from the cached list first (already done after run 1) and only re-enumerating on visibility or explicit Refresh.

---

### TVR-10 — Unix deploy and installer auto-import private family photos

**Severity:** P1 (privacy)  
**Status:** Confirmed by source  
**Files:** `tools/deploy-launcher.sh:15,27-28,41-43`, `install.py:98-101,402-423`, `README.md:125-136`

The Windows build imports family photos only when `-FamilyDir` is passed (`tools/build-windows.ps1:95-102`). The Unix path does not:

```bash
FAMILY_DIR="${CLEANHOME_FAMILY_DIR:-$HOME/Pictures/Clean Home/Family}"
...
"$PYTHON" "$ROOT/tools/prepare-family-wallpapers.py" --source "$FAMILY_DIR" ...
```

`install.py` also defaults to the same directory:

```python
def family_dir_or_default(value):
    if not str(value or "").strip():
        return os.path.expanduser("~/Pictures/Clean Home/Family")
```

So if that folder exists, a Unix deploy or installer run silently composites the photos into the WGT and passes `--allow-family`. This contradicts the README's "optional, opt-in" framing and the Windows behavior. It is exactly the kind of private-media mistake the hardening plan is trying to prevent.

Related hygiene issue: `.gitignore:12-15` ignores only `wallpapers/*.mp4`, `*.jpg`, `family/`, and `thumbs/`. It does **not** ignore `*.png`, `*.jpeg`, `*.webp`, `*.webm`, or `*.m4v`, even though the catalog builder supports those formats. A user can add a PNG/WebP wallpaper and accidentally commit it.

**Fix direction**

- Only run `prepare-family-wallpapers.py` when `CLEANHOME_FAMILY_DIR` (or an explicit `--family` flag) is set. Remove the implicit default.
- Make `install.py` mirror the Windows opt-in behavior; default to no family import.
- Do not automatically add `--allow-family`; require the explicit opt-in.
- Extend `.gitignore` to all supported media extensions under `apps/Launcher/wallpapers/`.
- Add a test that a default deploy does not include `wallpapers/family/`.

---

### TVR-11 — Shelf labels are stale after an app-list refresh

**Severity:** P1/P2  
**Status:** Confirmed in the Tizen-mock run  
**Files:** `apps/Launcher/main.js:972-990`, `:1080-1083`, `:1590-1593`

`showTitle()` rebuilds the label list only when `state.titleKey` changes:

```js
if (state.titleKey !== key) {
  state.titleKey = key;
  state.titleIndex = -1;
  el.titleStack.innerHTML = "";
  labels.forEach(...);
}
```

The dock's label array changes when `adopt()` replaces the app list, but `titleKey` remains `"dock"`. The DOM still holds the labels from the demo list. In the mock, the dock had one tile ("Browser") while the shelf title displayed **"YouTube"**. The same issue can occur after reorder or after a data refresh while the same view is active.

**Fix direction**

- Include a signature of the labels (length + joined IDs/names) in the key, or always rebuild when the label array differs.
- Invalidate `state.titleKey` in `adopt()`, `renderDock()`, `renderGrid()`, and after reorder.
- Add a test that after replacing the app list, the shelf title matches the focused tile.

---

## 5. Medium and low findings (P2/P3)

| ID | Severity | Area | Finding | Evidence / recommendation |
|---|---|---|---|---|
| TVR-12 | P2 | Clock | Clock is always 24-hour, even on an `en-US` TV. The preview showed `21:01` while the locale is `en-US`. | `main.js:539,1390-1397` builds `HH:MM` from `getHours()`. Use `toLocaleTimeString` with `hour/minute`, or an explicit 12/24h setting. Align updates closer to the minute rather than 15 s. |
| TVR-13 | P2 | Empty/error UI | "No apps found. Press OK to try again." is not wired; OK on an empty list calls `launch(undefined)`/`paintFocus()` and does nothing. | `index.html:58-61`; `main.js:1169-1201`, `:1601-1605`. Wire OK to `refreshApps()` or change the hint; add a loading/error state. |
| TVR-14 | P2 | Toast | Toasts are positioned at `bottom: 120px`, the same as the dock, and `setWallpaper()` toasts on boot and on every 45-second family-carousel advance. | `style.css:301-314`; `main.js:541-546`, `:167-174`, `:198-233`, `:276-283`. Move the toast above the dock, and suppress it for boot/carousel (`setWallpaper(..., {silent:true})`). |
| TVR-15 | P2 | Focus/state | Several render paths leave visual state stale: the grid focus plate is behind opaque tiles and hidden; `movePlate()` returns early when the same tile is focused, so a theme change can leave the plate at the old position; `setChips()` returns early when `_chipIndex` matches after `renderUtils()` rebuilds the children; `state.dockIndex`/`state.gridIndex` are not clamped after the data set shrinks. | `main.js:962-970`, `:1010-1023`, `:828-850`, `:597-614`, `:1554-1594`; `style.css:212-258`. Reset `_tile`/`_chipIndex` on rebuild/theme, clamp indexes in `adopt()`/`toggleHome()`, and add a visible focus outline for grid tiles. |
| TVR-16 | P2 | Default dock | Even after fixing the bootstrap bug, `defaultDock()` fills gaps alphabetically with AMC, AMC+, Angel Studios, etc., and includes Browser from `DEFAULT_IDS`. It does not match the design's "Netflix, Prime Video, YouTube, Plex, Gallery, Spotify". | `main.js:44-52,700-713`. Define a curated default list (including Apple TV/Disney+/Gallery) and a documented fill policy; remove Browser from the defaults if it cannot be managed. |
| TVR-17 | P2 | "All apps" | "All apps" is a curated list, not all installed apps. There is no "Show all" escape hatch; `USER_IDS`, the `__toggle` tile, and `store.showAll` are dead code. This hides Apple TV, Browser, Samsung Health, etc. | `main.js:764-768,1410-1419,1519-1523`; `README.md:14`. Either add a show-all grid, rename the surface, or document the curation. Remove dead code. |
| TVR-18 | P2 | HDMI status | On a `VIDEOSOURCE` error, `state.videoSources` stays `null`, so the controls show "Checking…" forever. Only `connected` is read; `disconnected`/`signal` are ignored. | `main.js:405-417,905-934`; `renderControls` `:435-441`. Use a separate "loaded/error" flag and read the full `connected`/`disconnected` structure. |
| TVR-19 | P2 | Robustness | Corrupt/partial cached app data can throw during boot. `readAppsCache()` validates only the array, and `prepareApps()` assumes each entry has `id`/`name` strings. A `null` entry in `cleanhome.apps.v1` prevents `adopt()` and leaves a half-rendered screen. | `main.js:1528-1552,1622-1624`. Validate each entry; catch parse/prepare failures; fall back to a fresh fetch. |
| TVR-20 | P2 | Wallpaper catalog | The wallpaper catalog is fetched with `fetch("wallpapers.json")` under `file://`/CSP. It worked in desktop Chromium under `file://`, but Tizen's web engine must be verified. Video wallpapers have no poster/thumbnail fallback; a failed video leaves a black background. | `main.js:175-233,256-311`; `index.html:6`. Verify on the TV; prefer a generated local JS or inline catalog if fetch is blocked. Set `poster` or fall back to a still/black intentionally. |
| TVR-21 | P2 | Lifecycle | `background-support="disable"` may reload the launcher on resume, resetting focus and re-triggering the cold-start path. The resume behavior is explicitly unverified. | `config.xml:13`; plan §Phase 2C/4. Test return from a streaming app, long idle, and power cycle. Fix the first-run path before testing resume. |
| TVR-22 | P2 | Package hygiene | The WGT contains `.tproject`, `wallpapers/README.md`, an empty `icons/disneyplus.svg` (0 bytes), unused `icons/cd.svg`/`icons/diag.svg`, a duplicate DStv PNG, and a 1254×1254 / 390,805-byte `icon.png`. | WGT inspection. Remove unused/empty assets, decide whether to ship `.tproject`/README, and provide a TV-spec optimized icon. |
| TVR-23 | P2 | Tests | The 107 tests are static. There is no Tizen mock, no behavior test, and no test for the modal, dock bootstrap, filters, title state, or grid scroll. `tools/check-package.py` does not scan `.svg`, reject zero-byte assets, parse `config.xml`, or validate icon dimensions. `tools/test-home.ps1` does not run `node --check`. | `tests/test_launcher_offline.py:35-37`; `tools/check-package.py:37,84-106`; `tools/test-home.ps1`. Add the behavior harness and package checks listed in §8. |
| TVR-24 | P2 | Docs | Several docs describe behavior that is not implemented or not true on the target: "media keys" (README:15), "preview verified" (README:36), the `LAUNCHER-DESIGN` navigation map's Quick rail/Down behavior (172-185), "Back offers Samsung Home" (90), focus memory (88), settings two-pane (187-189), host customiser (191-223), and the default dock (130-136). | Update README/LAUNCHER-DESIGN/DEVICE-TEST after fixes; mark aspirational sections. |
| TVR-25 | P2 | Licensing | Bundled brand marks (Netflix, YouTube, Prime Video, Spotify, Plex, DStv, Apple TV, Disney letter) and the Outfit font need redistribution review/notices before a public release. | README:195-200; hardening plan Phase 3. Add a third-party notices file or replace. |
| TVR-26 | P2 | Certification/build | The current WGT predates these fixes; do not install it. The snapshot's `duid` field is empty, so the certificate's TestDevice DUID must be checked against the TV menu before install. Rebuild and record a new SHA-256. | `docs/CERTIFICATE.md:55-73,120-132`; `snapshots/q70a-first/device.json`. Verify `device-profile.xml` DUID visually; do not commit it. |
| TVR-27 | P3 | Installer | `install.py` is not Windows-ready: `TIZEN`/`SDB` paths omit `.exe`/`.bat`, and `/api/install` invokes `bash`. It is an optional developer tool but still sits in the release root. | `install.py:40-41,402-423,428-433`. Move to `experimental/`, make it cross-platform, or document the limitation prominently. |
| TVR-28 | P3 | Deploy defaults | `tools/deploy-launcher.sh` defaults to `PROFILE=peregrine-samsung` (`:11`), which may not exist; direct use fails. `tools/setup.sh` prompts, so this affects only direct deploy calls. | Change the default to fail with a clear message or use `cleanhome-q70a` only if present. |
| TVR-29 | P3 | Path safety | `safeIconPath()`/`safeLocalAsset()` reject remote schemes but allow absolute paths and `..` traversal. This is local-only, so impact is low, but the icon/wallpaper surface can reference arbitrary package-external local files. | `main.js:718-739`. Restrict to package-relative paths plus the known Tizen icon roots. |
| TVR-30 | P3 | Curation noise | On the target snapshot, e-Manual (`oKZtnuTBW8.emanual`), Glance (`HupEmjIB4I.Glance`), and Samsung GameBreaks (`jAfAs7yVDX.TheSix`) are visible; e-Manual cannot be docked (good) but can be launched from All apps. The `HIDE_IDS` entry for e-Manual uses a different ID (`jPPp4KCHp4.emanual`). | `main.js:673-681,1451-1465`. Audit the desired visible set and fix the e-Manual ID/pattern. |
| TVR-31 | P3 | Wallpaper edge cases | `availableWallpapers()` checks only thumbnail existence, not the media file; rapid still transitions can leave two images `on`; `showStill()` has no `onerror` fallback. | `main.js:175-197,256-269`. Probe both `file` and `thumb`, guard rapid changes, and add an error fallback. |
| TVR-32 | P3 | Store normalization | `adopt()` normalizes `store.dock` in memory (`:1584-1585`) but does not always save it; a kill before the next save leaves stale demo IDs in storage. | Save normalized dock after adopt; add a test. |
| TVR-33 | P3 | Dead code / lint | `setGlow()` is permanently disabled with `if (true) return;`; `setGlow`/`hexToRgba`/`brandColor` are dead; `GRID_COLS` unused; `USER_IDS`, `showAll`, `allReset`, `__toggle`, `el.shelf`, `el.utilPlate`, `el.railPlate` are unused/replaced. | Clean up after the behavior fixes to reduce the chance of future regressions. |
| TVR-34 | P3 | Accessibility/visual | Grid focus is primarily an 8px lift and a name-color change; the plate is behind opaque tiles. At TV distance this is a weak focus cue. Some inactive text (`rgba(243,245,248,0.42)`) is low contrast on bright wallpapers. | `style.css:212-258`; design doc §3/§6. Add a clear border/outline or a visible plate; re-check contrast with wallpapers. |
| TVR-35 | P3 | Background work | `readNetwork()` runs every 10 seconds even when the rail is hidden; `setInterval(tick, 15000)` updates the clock up to 15 s late. | `main.js:1640-1647`. Reduce frequency when hidden; align the clock to the next minute. |
| TVR-36 | P3 | CSS/asset details | `.tile img.appicon`/`brandcard` use `height:100%` plus a `translateY(-10px)` inherited from `.tile img`, so icons can overflow the tile. `icon.png` is 1254×1254; TV icon guidance/preview are worth checking. | `style.css:166-200,359-362`. Reset the transform for app icons and optimize the icon. |

---

## 6. What is already good

This is a strong base; the issues above are fixable without a redesign.

- **Offline posture is solid.** `tests/test_launcher_offline.py` and `tools/check-package.py` find no beacons, remote scripts, remote images, network privileges, or outbound URLs.
- **Manifest is minimal.** No `<access>`, no internet privilege, no background support; only `application.launch`, `application.info`, and `tv.inputdevice`.
- **DOM safety is good.** App names/labels use `textContent`; no untrusted `innerHTML`; app icon paths are sanitized.
- **Package is clean and signed.** `check-package.py` passes; `main.js`, `style.css`, `index.html`, `config.xml`, and `icon.png` match the source; the certificate profile is active.
- **Preview is useful.** D-pad, OK, Back, tabs, dock, grid, and wallpaper picker all render; the visual language is coherent.
- **Hardening documentation is unusually thorough.** The plan, device checklist, recovery docs, and the finding register are a good foundation.

---

## 7. First TV test plan (after fixes)

Do not use the current WGT. After fixing the P0/P1 issues, rebuild, re-run the host checks, record the new hash, and then run this checklist on the target with owner approval.

### 7.1 Build and artifact

- [ ] `python -m unittest discover -s tests -t . -v` passes.
- [ ] `node --check apps/Launcher/main.js` passes.
- [ ] `python tools/secret-scan.py` prints `secret scan: clean`.
- [ ] Build only: `tools/build-windows.ps1 -Profile cleanhome-q70a`; no TV contact.
- [ ] `tools/check-package.py build/CleanHome.wgt` prints `package check: clean`.
- [ ] Record the new SHA-256 and commit; do not reuse the old hash.
- [ ] Confirm the certificate's TestDevice DUID matches **Settings → Support → About This TV → Smart Hub Information → Unique Device ID**; do not commit the DUID.
- [ ] Confirm the WGT is the reviewed build (source hashes match).

### 7.2 First run (fresh install, no prior cache)

- [ ] The dock contains the expected real apps, not only Browser or demo data.
- [ ] The shelf title matches the focused dock tile.
- [ ] **All apps** contains Apple TV, YouTube TV, and Browser (or a documented intentional exclusion).
- [ ] **All apps** contains the expected user apps (Netflix, Prime Video, YouTube, Spotify, Gallery, Disney+, Hulu, Jellyfin, Tessel, etc.).
- [ ] Edit Home can add and remove every dock tile, including Browser.
- [ ] Reorder updates the shelf title and dock order; Back cancels; OK locks.
- [ ] No boot toast covers the dock.

### 7.3 Input and modals

- [ ] D-pad moves focus; focus is obvious at three metres.
- [ ] OK on a dock tile launches exactly one app.
- [ ] **Wallpaper → OK** applies and closes the picker; it does not reopen or launch an app.
- [ ] **Settings → OK** on TV, HDMI, Wi-Fi, TV settings, Theme, Family carousel, and Samsung Home closes/acts once; it does not reopen or double-launch.
- [ ] Back closes one level; Back at root does not trap the user (or shows the documented Samsung Home choice).
- [ ] Physical Home still reaches Samsung's stock UI.
- [ ] Color keys and media keys behave as documented (or the docs no longer claim them).

### 7.4 All apps / grid

- [ ] Open All apps with the real 36+ app set.
- [ ] Scroll to the last row: the clock, shelf title, and utilities are not covered; the first row is not cut off; the last row is reachable.
- [ ] Edit Home toggles the green dot; the dock limit is enforced correctly.
- [ ] Theme → Six columns reflows the grid; focus and scroll still work.
- [ ] Grid focus is visible on dark and light tiles.

### 7.5 Inputs and status

- [ ] Wi-Fi/ethernet status matches the TV.
- [ ] HDMI 1–4 status matches the physical ports; connected/disconnected is sensible.
- [ ] Switching to HDMI/TV works, or fails with a clear, non-blocking message.
- [ ] TV/Ambient/TV settings/Samsung Home launch the correct stock UI or show a meaningful fallback.

### 7.6 Wallpapers

- [ ] With no user media, the picker shows **Off** and the app works.
- [ ] With a supplied image/video (owned media), the picker lists it; applying it works.
- [ ] Family carousel is off by default; enabling it works; it does not show a toast every 45 seconds.
- [ ] A build without an explicit family opt-in contains no private family media.

### 7.7 Lifecycle and errors

- [ ] Launch a streaming app and return; the launcher is usable (or reloads cleanly with the correct dock).
- [ ] Long idle/resume preserves or correctly rebuilds state.
- [ ] Reboot/power cycle: the launcher starts, and stock Home is unchanged.
- [ ] With the network disconnected, the launcher still starts, navigates, changes settings/wallpaper, and launches local apps.
- [ ] Simulate/fetch an empty or failed app list: the UI offers a working retry.
- [ ] Install/uninstall an app while the launcher is running: Refresh shows the change; the auto-refresh behavior matches the docs.
- [ ] Uninstall `tvunlock02`; confirm the stock UI and Home still work; reinstall if desired.

### 7.8 Network and logs

- [ ] Capture TV traffic while Clean Home is the foreground app; only same-origin/local requests should appear.
- [ ] Check the Tizen console for CSP, privilege, or API errors.
- [ ] Confirm no unexplained outbound request is attributable to Clean Home.
- [ ] If the app fails to start, capture the console log before weakening CSP or `access`.

---

## 8. Recommended fix order

Keep the commits small and re-run the host checks after each group.

1. **Fix the modal OK path** (TVR-01). Use one activation model; add a preview/keyboard test.
2. **Fix first-run bootstrap and dock resolution** (TVR-02, TVR-11, TVR-16, TVR-32). Do not persist demo seed state; run `defaultDock()` after the real list; normalize/save the dock; rebuild title labels on data changes.
3. **Fix the app filters** (TVR-03, TVR-17, TVR-30). Add explicit keep/duplicate lists; audit against the real snapshot; decide the visible set.
4. **Fix the grid viewport** (TVR-04, TVR-15). Add a clipped viewport, clamp the scroll, hide/relocate the home chrome, reset plate/chip state, clamp indexes.
5. **Fix deploy commands** (TVR-05, TVR-27, TVR-28). Use the package ID for `tizen run`; check the exit code; make the installer/platform story explicit.
6. **Fix keys and TV integrations** (TVR-06, TVR-08, TVR-18). Register keys or remove claims; use `tvwindow` or drop HDMI; verify system app IDs.
7. **Fix privacy/opt-in** (TVR-10). Make family photos explicit-only on every path; extend `.gitignore`.
8. **Fix polish** (TVR-12, TVR-13, TVR-14, TVR-19, TVR-20, TVR-21, TVR-22, TVR-34, TVR-35, TVR-36).
9. **Add tests and package checks** (TVR-23). Headless behavior harness, Tizen mock, filter audit, grid geometry, zero-byte/SVG/XML/icon checks, `node --check`.
10. **Update docs and rebuild** (TVR-24, TVR-25, TVR-26). Re-record the hash, update the status table, then run the device checklist.

### Minimal patch sketches

**Modal fix (concept):**

```js
if (state.wallOpen || state.controlsOpen) {
  if (key === 13) {
    state.suppressActivate = true; // consumed by the modal
    // let the modal handler run
  }
}
...
function onKeyUp(event) {
  if (event.keyCode !== 13) return;
  clearTimeout(state.holdTimer);
  if (state.suppressActivate) {
    state.suppressActivate = false;
    event.preventDefault();
    return;
  }
  ...
}
```

**Dock fix (concept):**

```js
// cold start
renderLoadingState();                 // no demo seed persisted
setTimeout(fetchApps, 800);           // or after first stable frame

// after real list
function adopt(apps, opts) {
  ...
  if (!opts.bootstrap && (!state.dock.length || store.bootstrapOnly)) {
    state.dock = defaultDock(apps);
  }
  store.dock = state.dock.map(a => a.id);
  saveStore();
  ...
}
```

**Deploy fix:**

```powershell
& $Tizen run -p "tvunlock02"
if ($LASTEXITCODE -ne 0) { throw "tizen run failed." }
```

```bash
tizen run -p tvunlock02
```

```python
PACKAGE_ID = "tvunlock02"
APP_ID = "tvunlock02.Launcher"
...
[TIZEN, "run", "-p", PACKAGE_ID]
```

**Filter fix (concept):**

```js
var KEEP_IDS = [
  "com.samsung.tv.aria-video",   // Apple TV
  "org.tizen.browser",           // Browser
  "com.samsung.tv.gallery",
  "org.tizen.ambientapp",
  "com.samsung.tv.coba.livetv"
];

var DUPLICATE_IDS = {
  "9Ur5IzDKqV.TizenYouTube": ["com.samsung.tv.cobalt-yt"]
};
```

Do not use a generic "name starts with brand" rule for dedupe; use explicit package IDs.

---

## 9. Open questions for the owner

1. **Default dock:** Which apps should a fresh install show? The design doc says Netflix, Prime Video, YouTube, Plex, Gallery, Spotify; the code currently fills alphabetically and includes Browser. Confirm the intended list and fill policy.
2. **All apps visibility:** Should "All apps" show every user-facing installed app (including Apple TV, Browser, YouTube TV, Samsung Health, Chat Together), or stay curated? If curated, what is the documented rule and the "show all" escape hatch?
3. **Keys:** Keep the color-key wallpaper shortcuts and add media-key support, or remove both claims from the README?
4. **Inputs:** Is HDMI/source switching in scope for this release? If yes, use `tvwindow` and add the privilege; if no, remove or demote the controls.
5. **Family photos:** Confirm opt-in-only on every platform; should the default path be removed entirely?
6. **Clock:** 24-hour only, or follow the TV's locale/12-24h setting?
7. **Resume:** If `background-support="disable"` causes a reload, is that acceptable, or should the app stay resident?
8. **Licensing:** Confirm the right to redistribute the bundled brand marks and Outfit font, or replace them before public release.
9. **Installer:** Keep `install.py`/`installer/` as a supported tool, move them to `experimental/`, or drop them from the standalone branch?

---

## 10. Residual risks and verification caveats

These are not confirmed defects; they need device verification or an explicit decision.

- **Tizen CSP/access:** The restrictive meta CSP and the removed `<access>` work in desktop Chromium, but Tizen's web engine may reject the local `fetch`, app-icon paths, or media. Verify before weakening anything. If the app fails to start, capture the console first.
- **Wallpaper fetch:** `fetch("wallpapers.json")` succeeded under `file://` in desktop Chromium; Tizen may differ. If it fails, only wallpapers are affected, and the app falls back to Off. A generated local JS/inline catalog is the robust alternative.
- **Hardware/system app IDs:** `org.tizen.menu`, `org.tizen.NetworkSetting-Tizen`, `org.tizen.ambientapp`, `com.samsung.tv.csfs`, `com.samsung.tv.coba.source`, and `com.samsung.tv.coba.livetv` are firmware-specific. The probe snapshot did not list several of them; the target may differ from the AU8000 reference.
- **Certificate/DUID:** The snapshot's `duid` is empty; the certificate's TestDevice DUID must be checked against the TV menu. A mismatch makes installation fail; it is not a code bug.
- **Background/resume:** The deliberate `background-support="disable"` trade-off is unverified. It may reset focus or re-enter the cold-start path.
- **Package determinism:** Two clean builds are not proven to be byte-identical. The WGT includes signatures/timestamps; record the reviewed hash and verify the installed artifact matches.
- **Home takeover:** Out of scope. Do not combine the first standalone test with `home/` or `experimental/`; those remain behind their own recovery gate.

---

## Appendix A — Filter audit against the target snapshot

Input: `snapshots/q70a-first/tv/app-list.txt` (43 apps from the read-only probe).

| Stage | Count |
|---|---|
| Raw apps | 43 |
| `isConsumer()` | 42 |
| `isCurated()` | 37 |
| `dedupeBrands()` visible | **36** |

Hidden apps:

| App | ID | Reason |
|---|---|---|
| Apple TV | `com.samsung.tv.aria-video` | `isCurated` rejects `com.samsung.` unless kept |
| Samsung Health | `com.samsung.tv.samsung-health` | `isCurated` rejects `com.samsung.` unless kept |
| Browser | `org.tizen.browser` | `isCurated` rejects `org.tizen.` unless kept |
| Samsung Promotion | `yL49PNFmjW.PromotionApp` | `isConsumer` rejects "promotion" in the name |
| Security Center | `J9fZJDMi1v.SecurityCenter` | Explicit `HIDE_IDS` |
| YouTube TV | `PvWgqxV3Xa.YouTubeTV` | `dedupeBrands` brand-prefix collision with YouTube |
| Chat Together | `com.samsung.tv.social-chat-app` | `isCurated` rejects `com.samsung.` unless kept |

The audit is reproducible with a small Node/Python script that mirrors `isConsumer`, `isCurated`, and `dedupeBrands` over the snapshot. The counts matched the live mock DOM exactly, which is why TVR-02/TVR-03 are treated as confirmed rather than speculative.

---

## Appendix B — Verification commands used

```powershell
python -m unittest discover -s tests -t . -v
node --check apps/Launcher/main.js
python tools/check-package.py build/CleanHome.wgt
python tools/secret-scan.py
```

Result at the reviewed commit:

- 107 tests: **OK**
- `main.js` syntax: **OK**
- Package check: **clean**
- SHA-256: `3c5568085eb43e27f4eb0ab5ddb24321764f4eea2b0b7e121bfd74d5135d1ed4`

Preview/mock verification:

- Served `apps/Launcher` over loopback and exercised the keyboard.
- Served a temporary copy with a `tizen.application.getAppsInfo()` mock returning the 43-app snapshot; cleared storage; observed the one-tile Browser dock and the stale "YouTube" title.
- Used the same copy to scroll the 36-app grid to row 5 and captured the clock/shelf overlap.
- Did **not** connect to or install on the TV.

---

## Appendix C — Current build/deploy state

| Item | State |
|---|---|
| Commit | `8b260c8` |
| Working tree | Clean |
| WGT | `build/CleanHome.wgt` |
| SHA-256 | `3c5568085eb43e27f4eb0ab5ddb24321764f4eea2b0b7e121bfd74d5135d1ed4` |
| Package check | Clean |
| Signing profile | `cleanhome-q70a` active |
| TV install | **Not performed** |
| First device test | **Blocked by P0/P1 findings above** |

After the fixes, rebuild, record the new hash, update the hardening plan/README status, and run §7 with owner approval.
