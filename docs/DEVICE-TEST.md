# First device test

This checklist is for the **standalone offline edition** only. It installs a
normal Tizen developer app and does not change the Home button, boot settings,
vconf, or any system database. The stock Samsung interface stays in place.

Do **not** run anything under [`experimental/`](../experimental/README.md) on a
household TV.

> **Standalone run 2026-12-05 — PASS.** The owner completed the on-device
> checklist on v0.8.1, including HDMI/source switching, system app IDs, and
> resume. v0.8.2 fixed the duplicate YouTube TV wrapper (confirmed). v0.8.6
> fixed App Store reopening after close (confirmed); v0.8.7 removes the
> temporary launch trail without changing behavior. The app remains installed;
> uninstall was not performed, so keep that step for the final rollback check
> after the Home gate.

## 1. Prerequisites

- TV model and firmware recorded from **Settings → Support → About This TV**.
- Tizen Studio with the **TV extension** installed.
- A Samsung author/distributor certificate tied to the TV's DUID.
- Developer Mode enabled on the TV:
  **Apps → App Settings** (enter `12345`) → **Developer Mode** on → set
  **Host PC IP** to this computer → restart the TV.
- The TV's LAN IP (for example `192.168.4.32`).
- The TV and this computer on the same network.

Known working values for the household TV: **`192.168.4.32`**, profile
**`cleanhome-q70a`**, package id **`tvunlock02`**.

## 2. Build only (no TV contact)

```powershell
powershell -ExecutionPolicy Bypass -File tools/build-windows.ps1 -Profile cleanhome-q70a
```

Expected:

- `build/CleanHome.wgt` exists.
- `tools/check-package.py` prints `package check: clean` and a SHA-256.
- The script prints “Nothing was sent to the TV.”

Record the hash here:

```
sha256: 458d4576db7b62af5f67475fd48910036105ddd466ea593b2217dc6f97857c02
commit:
```

## 3. Install explicitly

Only after reviewing the package output:

```powershell
powershell -ExecutionPolicy Bypass -File tools/build-windows.ps1 -Profile cleanhome-q70a -Install -TvIp 192.168.4.32
```

Expected: `sdb connect` succeeds, `tizen install` reports success, and Clean
Home launches once. On this Tizen 6.1 CLI, `tizen run -p` can throw a
`NullPointerException` after a clean install; the script falls back to
`sdb shell 0 was_execute tvunlock02.Launcher`. If both launch paths fail, the
install still succeeded — open Clean Home from the TV's Apps list.

If the TV rejects the install, stop. Capture the exact Tizen error. Do not
change the TV's system state to work around it.

### Install run log

- **2026-12-05** — `build/CleanHome.wgt` v0.8.1
  (`3d071c3a…1d2d64`) installed successfully on
  `QN85Q70AAFXZA` via `tizen install -n`. The installed row reports
  `app_tizen_id=tvunlock02.Launcher`, `app_package_name=tvunlock02`,
  `app_version=0.8.1`. `tizen run -p tvunlock02` failed with the CLI
  `NullPointerException`; `sdb shell 0 was_execute tvunlock02.Launcher`
  reported `launched`, and `vd_applist` then showed `use_count=1`.
  The owner then completed the standalone checklist: all app behaviors passed,
  including HDMI/source switching, system app IDs, and resume. The app was not
  uninstalled.
- **2026-12-05** — v0.8.2 (`bcdba0c0…c422`) installed and launched to fix the
  duplicate YouTube TV entries. The TV's raw `getAppsInfo` list reports both
  `PvWgqxV3Xa.YouTubeTV` ("YouTube TV") and the Samsung Cobalt wrapper
  `com.samsung.tv.cobalt-yttv` ("YoutubeTV"). v0.8.2 dedupes the wrapper against
  the real package. Owner confirmed one tile remains.
- **2026-12-05** — v0.8.3 (`fc810f17…8709`) installed and launched. Cold App
  Store launch now tries `org.volt.apps` first; `com.samsung.tv.coba.apps` and
  `com.samsung.tv.store` are fallbacks. The previous order used
  `com.samsung.tv.store`, which could succeed without painting unless the store
  was already running. Owner reported the first launch worked but reopening
  after closing still failed.
- **2026-12-05** — v0.8.4 (`b3545f5e…b990`) installed and launched. The store
  utility now sends the main app-control
  (`http://tizen.org/appcontrol/operation/default`) to `com.samsung.tv.store`
  before direct launching. This is the documented way to foreground the
  multi-entry store package; direct launches remain fallbacks. Reopen test
  pending.
- **2026-12-05** — v0.8.5 (`f8645e4b…7188`) installed and launched. App Store
  launch checked `getAppsContext` and chose between resume/cold direct paths.
  Owner reported reopening after close still failed.
- **2026-12-05** — v0.8.6 (`13620bb2…a5a2`) installed and launched. The store's
  own binary confirms it reads `Sub_Menu=main`; the launcher now sends the main
  app-control (`view`, then `default`) before the state-aware direct fallback.
  Owner confirmed reopening after close works.
- **2026-12-05** — v0.8.7 (`458d4576…7c02`) installed and launched. Removed the
  temporary `cleanhome.store.debug` trail; the App Store launch logic is
  unchanged from the confirmed v0.8.6 behavior.

## 4. What to verify

### First run and app list

- [ ] Clean Home appears in the TV's Apps list and launches from there.
- [ ] The clock and dock render; no blank screen.
- [ ] The first-run dock contains the expected real apps, not demo data and
      not a single Browser tile. The shelf title matches the focused tile.
- [ ] **All apps** contains Apple TV, Browser, and YouTube TV (or a documented
      intentional exclusion), and every dock tile can be added/removed in
      **Edit Home**.
- [ ] **Refresh** updates the app list; a newly installed app appears.
- [ ] A first-run empty/error response shows the retry hint and **OK** retries.

### Input and modals

- [ ] D-pad moves focus; **OK** opens exactly one app; **Back** returns.
- [ ] **Wallpaper → OK** applies and closes the picker; it does not reopen or
      launch an app, including when OK is held.
- [ ] A video wallpaper shows its poster before playback, and a catalog entry
      whose media file is missing is not listed.
- [ ] **Settings → OK** on TV, HDMI, Wi-Fi, TV settings, Theme, Family
      carousel, and Samsung Home acts once; it does not reopen or double-launch.
- [ ] Opening **Settings** shows current network/HDMI status immediately,
      without waiting for the background poll.
- [ ] HDMI 1–4 report Connected / Not connected / Unknown, and never stay on
      “Checking…” after a failed `VIDEOSOURCE` read (they should show
      “Unavailable”).
- [ ] Selecting an HDMI row switches to that input (via `tvwindow` +
      `org.tizen.tv-viewer`), or falls back to the stock Sources picker with a
      clear toast. Record which path the TV uses.
- [ ] TV, Ambient, Wi-Fi, TV settings, Samsung Home, and App Store either open
      or show a clear, non-blocking error. Record every system app ID that
      does not resolve. App Store must open from a cold state, not only when it
      is already running.
- [ ] After a build with `-FamilyDir`, family photos appear in the wallpaper
      picker and the carousel can be enabled. A relaunch restores the selected
      family photo and the carousel advances after 45 seconds; choosing Off or a
      non-family wallpaper stops it and it stays stopped.
- [ ] If the TV ever returns an empty app list during **Refresh**, the current
      dock and All apps list remain with a “keeping cached apps” toast instead
      of blanking the launcher.
- [ ] Holding OK on a dock tile enters reorder; repeats do not lock it; a fresh
      OK locks; Back cancels (including while OK is held) and the original
      order remains after relaunch.
- [ ] A first-run fetch failure shows a retry hint; OK retries, and returning
      to the app retries even when no cache exists.
- [ ] The red/green color keys change the wallpaper.
- [ ] No boot toast covers the dock.

### All apps / grid

- [ ] Open All apps with the real 36+ app set.
- [ ] **YouTube TV** appears exactly once; the Samsung “YoutubeTV” Cobalt
      wrapper does not get its own tile.
- [ ] The “All apps” header is visible; the Home caption is not painted under
      the grid.
- [ ] Left/Right stop at the row edges instead of jumping to the previous or
      next row.
- [ ] Scroll to the last row: the clock, header, and utilities are not
      covered; the first row is not cut off; the last row is reachable.
- [ ] Edit Home toggles the green dot; the dock limit is enforced; the dock
      does not appear behind the grid.
- [ ] Theme → Six columns reflows the grid; the focus ring and inactive labels
      are readable at TV distance.

### Lifecycle

- [ ] Opening a streaming app and returning to Clean Home works.
- [ ] A reboot/power cycle does not change the TV's Home behavior.
- [ ] The app can be uninstalled normally.

## 5. Network check

The launcher should make **no outbound requests**. The TV OS and any streaming
app you launch will have their own traffic; attribute only requests that appear
when Clean Home is on screen.

If you can capture traffic, record:

```
launcher requests observed:
unexpected requests:
```

## 6. Uninstall / rollback

```bash
tizen uninstall -p tvunlock02
```

Then confirm the stock UI and Home key still work. No restore step is needed
because this edition does not modify system state.

## 7. Stop conditions

Stop and report before changing anything else if:

- the app does not start because of the CSP or the removed `origin="*"`;
- the TV logs a privilege or signature error;
- the Home key no longer reaches Samsung's UI;
- any unexpected outbound request is attributable to Clean Home;
- the package check fails or the hash differs from the reviewed build.

For a start failure, capture the Tizen console log first. Prefer narrowing the
CSP over restoring broad network access.

## 8. Home replacement (advanced, separate gate)

Do **not** combine this with the first standalone test. It is a separate,
Tier-2 change with its own backup and recovery gate. Read
[`HOME-REPLACEMENT.md`](HOME-REPLACEMENT.md) and
[`RECOVERY.md`](RECOVERY.md) first, and print
[`EMERGENCY-CARD.md`](EMERGENCY-CARD.md) before touching the TV.

Already completed for this TV: stock read-only capture and `GO` preflight
(2026-12-03); post-install capture `q70a-post-install-2026-12-05` with `verify`
clean and `preflight` `GO` (2026-12-05); two verified bundles for each snapshot
(PC + USB); and a dry-run candidate. The write path is still unproven; the sdb
shell is allowlisted, so the AU8000 `appinstall` transport is unavailable.

### Read-only probe

- [ ] TV model and firmware match `QN85Q70AAFXZA` / `T-NKM2AKUC-2310.0`.
- [ ] `python -m home probe --ip <TV-IP> --out snapshots\<stamp>` completes.
- [ ] `python -m home verify --snapshot snapshots\<stamp>` prints `clean`.
- [ ] `python -m home preflight --snapshot snapshots\<stamp>` prints
      `verdict: GO`.
- [ ] `preflight` reports `key_filter` (or the reason it is `unresolved`).
- [ ] `preflight` reports whether the launcher package is in the app list.
- [ ] `baseline.json` has exactly one **unconditional** `XF86Home` rule.
- [ ] `python -m home baseline --snapshot snapshots\<stamp> --out <json>`
      records verified provenance, and preflight has no provenance warning.
- [ ] `home_appid`, `booting_appid_backup`, and `first_screen/type` are
      non-empty, or `vconf_status: unavailable` is recorded because the
      firmware closes the shell channel.
- [ ] Record whether `startup_appid` exists (the cold-boot limit).
- [ ] The snapshot is copied to a second offline location.

### Backup gate

- [ ] `python -m home backup` has produced two bundles in different locations.
- [ ] `python -m home check-backup` prints `backup: clean` for each.
- [ ] The stock DB and any sidecars are in the bundle with matching hashes.
- [ ] **The write path is proven:** a harmless test file was pushed into
      `/opt/dbspace`, confirmed, and removed. Stop if this fails.
- [ ] The **unchanged** stock DB has been pushed back and the TV power-cycled.
- [ ] The TV boots and Samsung Home still opens after that no-op restore.
- [ ] If any of the above fails, stop. Do not apply the candidate.

### Apply and revert

- [ ] `python -m home transform ... --dry-run` shows only the `XF86Home` row and
      the new `managed_app` row.
- [ ] Apply, read the DB back, and compare the rows.
- [ ] Power-cycle at the wall.
- [ ] Home from Smart Hub, from a streaming app, and from a TV input all reach
      Clean Home.
- [ ] Revert the Home rule, power-cycle, and confirm Samsung Home returns.
- [ ] Only then uninstall, if desired.

### Stop conditions

Stop immediately if the Home rule is missing, there is not exactly one
unconditional rule, the schema differs, a required vconf value is empty or
unreadable when the apply path needs it, the DB fails `integrity_check`, the
write path cannot be proven, the TV boot-loops, or `sdb` becomes unreachable. Do
not factory-reset as a first move.
