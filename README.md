<h1 align="center">Clean Home</h1>
<p align="center"><em>A quiet, Apple-TV-style launcher for Samsung Tizen TVs.</em></p>

> **Default release: standalone, offline, no system changes.** The launcher is
> local-first: no telemetry, no cloud weather, no Spotify bridge, and no boot
> changes. A separate, opt-in Home-button takeover is documented in
> [`docs/HOME-REPLACEMENT.md`](docs/HOME-REPLACEMENT.md); it is gated behind a
> verified backup and has **not** made its first system write.

![Clean Home launcher](docs/launcher.png)

*Browser preview with demo apps and the default Off wallpaper. On the TV the
dock is built from the installed app list.*

## What it is

- App-card dock, **All apps**, clock, and a wallpaper picker.
- Remote-first navigation: D-pad, OK, Back, and the red/green color keys for
  wallpaper changes (registered at runtime).
- A Settings popover with network/input status. HDMI rows use Tizen's
  `tvwindow` API and fall back to Samsung's Sources picker when the API or the
  input is unavailable; the device checklist still owns the final proof.
- Locally stored preferences (dock order, theme, wallpaper).
- Local wallpapers you supply, plus an optional family-photo carousel.
- A browser preview so you can iterate without a TV.

## What it deliberately does not do

- It does **not** replace the remote Home button in the default release.
- It does **not** modify `app-context.db`, `appsvc.db`, vconf, boot settings, or
  any other system state.
- It does **not** need root, a service menu, or custom firmware.
- It does **not** run a Spotify bridge, cloud weather, analytics, or telemetry.
- It does **not** need an always-on computer.

The full-scope tooling is quarantined under
[`experimental/`](experimental/README.md) and is **not supported**.

## Current status (2026-12-05)

| Item | State |
|---|---|
| Standalone launcher | First standalone device checklist **passed** on 2026-12-05 (owner-verified: dock, app launch, modals, reorder, grid, wallpaper, Settings, HDMI/source switching, system app IDs, and resume). Keep installed; the Home takeover remains separately gated — see [`docs/TVR-FIX-PLAN.md`](docs/TVR-FIX-PLAN.md) |
| Tizen Studio 6.1 + TV extension | Installed on this PC |
| Samsung certificate | Profile `cleanhome-q70a` (Public, DUID-bound) |
| Signed package | `build/CleanHome.wgt` — rebuilt 2026-12-05 with the YouTube TV dedupe and App Store relaunch fix (v0.8.7); SHA-256 `458d4576db7b62af5f67475fd48910036105ddd466ea593b2217dc6f97857c02`; installed and launched on the Q70A. Home takeover is a separate gate |
| TV install | v0.8.7 installed on `QN85Q70AAFXZA` on 2026-12-05. v0.8.1 passed the full standalone checklist; v0.8.2 fixed the duplicate YouTube TV tile (confirmed); v0.8.6 fixed App Store reopening (confirmed) and v0.8.7 removes the temporary diagnostic trail. Not uninstalled |
| TV read-only probe | Done on `QN85Q70AAFXZA` / `T-NKM2AKUC-2310.0` |
| Recovery bundles | Four hash-checked copies: stock and post-install snapshots, each on PC + USB |
| Home takeover | H0/H1 done; post-install snapshot + two verified bundles captured 2026-12-05; H2 restore drill still blocked on the write path |

## Requirements

- A Samsung Tizen TV. This branch targets the 2021 Q70A / Tizen 6.0 family;
  confirm your model and firmware in **Settings → Support → About This TV**.
- Tizen Studio with the TV extension and the CLI on `PATH`.
- Python 3 and Node.js for the host checks (the behavior harness needs Node).
- A Samsung author/distributor certificate tied to your TV's DUID.
- Developer Mode enabled on the TV, with **Host PC IP** set to this computer.

## Build and install

1. Install Tizen Studio and create the Samsung certificate (one time). See
   [`docs/CERTIFICATE.md`](docs/CERTIFICATE.md).
2. On the TV: **Apps → App Settings** (enter `12345`) → **Developer Mode** on →
   set **Host PC IP** to this computer → restart the TV.
3. Build first. This contacts no TV and produces `build/CleanHome.wgt`:

   ```powershell
   powershell -ExecutionPolicy Bypass -File tools/build-windows.ps1 -Profile cleanhome-q70a
   ```

   The script runs `tools/check-package.py` and prints the package SHA-256.

4. Install explicitly, only after reviewing the package output:

   ```powershell
   powershell -ExecutionPolicy Bypass -File tools/build-windows.ps1 -Profile cleanhome-q70a -Install -TvIp 192.168.4.32
   ```

   Or manually:

   ```powershell
   sdb connect 192.168.4.32:26101
   tizen install -n build/CleanHome.wgt
   ```

5. Open **Clean Home** from the TV's Apps list.

On this TV's Tizen 6.1 CLI, `tizen run -p` can throw a `NullPointerException`
after a clean install. The Windows and Unix deploy paths fall back to
`sdb shell 0 was_execute tvunlock02.Launcher`. If both launch paths fail, the
app is still installed and can be opened from the TV's Apps list.

On Unix, `tools/setup.sh --tv <IP> --profile <profile>` and
`PROFILE=<profile> tools/deploy-launcher.sh` do the same job.

Read [`docs/DEVICE-TEST.md`](docs/DEVICE-TEST.md) before the first install.

### Uninstall

```bash
tizen uninstall -p tvunlock02
```

`-p` takes the 10-character **package** id, not the app id. The stock Samsung
interface is unaffected; no restore step is required for the standalone app.

## Preview without a TV

```powershell
powershell -ExecutionPolicy Bypass -File tools/preview-windows.ps1
```

```bash
tools/preview.sh
```

Serves `apps/Launcher` at `http://127.0.0.1:8090/`. The launcher detects the
missing Tizen APIs and uses demo data.

- `... preview-windows.ps1 -Port 9000` or `PORT=9000 tools/preview.sh`
- Edit `apps/Launcher/*` and refresh; no `.wgt` build needed

## Wallpapers (local, opt-in)

This edition ships **no third-party wallpaper art**. The picker shows only
**Off** until you add media you have the right to use:

```text
apps/Launcher/wallpapers/          # .mp4/.webm or .jpg/.png/.webp
apps/Launcher/wallpapers/thumbs/   # optional <same-name>.jpg thumbnail
```

The build scans those folders and generates `wallpapers.json` plus
`wallpapers.js` for the package. The launcher loads the `.js` catalog, so it
works under `file://` without a local fetch and never fetches a wallpaper from
the network. Everything under `wallpapers/` is gitignored except the tracked
`wallpapers/README.md`, so your own media (including `thumbs/` and `family/`)
stays out of Git.

## Family photo wallpapers (optional, local only)

Put photos in a directory outside the repository:

```text
~/Pictures/Clean Home/Family
```

`tools/setup.sh --family "/path/to/photos"` or
`CLEANHOME_FAMILY_DIR="/path/to/photos" tools/deploy-launcher.sh` composites
them locally with FFmpeg into the temporary package staging directory. The
family entries are written to both `wallpapers.json` and the generated
`wallpapers.js` that the TV loads, so they appear in the picker and carousel.
They are not copied into Git. Use only photos you have the right to display.

## Manage the dock

- **Add / remove:** Up → **Edit Home** → press **OK** on an app. A green dot
  means it is on the dock. The dock holds 9.
- **Reorder:** hold **OK** on a dock tile → Left/Right moves it → **OK** locks,
  **Back** cancels.

`All apps` is a curated list: Samsung's internal components stay hidden, while
viewer-facing apps (including Apple TV, Browser, and YouTube TV) are shown.
Samsung's duplicate Cobalt wrappers, such as `com.samsung.tv.cobalt-yttv`
(“YoutubeTV”), are deduped against the real package when it is installed.
Anything hidden is still installed and remains reachable from Samsung's Smart
Hub. The registry is `isCurated()` / `HIDE_IDS` / `DUPLICATE_IDS` in
`apps/Launcher/main.js`.

### App list updates

The launcher caches the TV's installed-app list for **6 hours** (stored under
`cleanhome.apps.v1`). A cold boot shows "Loading apps…" until the first fetch
completes — on this TV that can take a few seconds. The list refreshes when:

- the launcher becomes visible again and the cache is older than 5 minutes, or
- you press **OK** on the **Refresh** utility (a toast confirms the re-fetch).

A newly installed app appears after one of those updates; an uninstalled app
stays out until then.

## Documentation

| Document | Purpose |
|---|---|
| [`docs/HOME-REPLACEMENT.md`](docs/HOME-REPLACEMENT.md) | Home-takeover status, mechanism, gates, and every `home` command |
| [`docs/RECOVERY.md`](docs/RECOVERY.md) | Backup requirements, revert order, failure matrix |
| [`docs/EMERGENCY-CARD.md`](docs/EMERGENCY-CARD.md) | One printable page for use at the TV |
| [`docs/CERTIFICATE.md`](docs/CERTIFICATE.md) | Tizen Studio, DUID, and the Samsung certificate |
| [`docs/DEVICE-TEST.md`](docs/DEVICE-TEST.md) | Standalone device checklist plus the separate Home gate |
| [`docs/TVR-FIX-PLAN.md`](docs/TVR-FIX-PLAN.md) | Canonical fix tracker: current phase/finding status and remaining blockers |
| [`docs/IMPLEMENTATION-PLAN-2026-12-04.md`](docs/IMPLEMENTATION-PLAN-2026-12-04.md) | 2026-12-04 resolution plan, final host gate, and deferred items (updated 2026-12-05) |
| [`docs/LAUNCHER-DESIGN.md`](docs/LAUNCHER-DESIGN.md) | Focus model, layout, motion, and performance budget |
| [`docs/archive/`](docs/archive/README.md) | Historical reviews, the frozen hardening register, and reference data (not current guidance) |

## Verification

```bash
python -m unittest discover -s tests -t . -v
python tools/secret-scan.py
python tools/check-package.py build/CleanHome.wgt
```

Or all host checks at once:

```powershell
powershell -ExecutionPolicy Bypass -File tools/test-home.ps1
```

The suite covers the launcher offline scan, a headless behavior test (modal OK
handling, dock bootstrap, reorder persistence/cancel, Edit Home view state,
cold-boot failure and retry, fetch timeout, visibility retry, grid clamping and
row-safe left/right, icon-path allowlisting, catalog filtering/probing,
HDMI/VIDEOSOURCE status and tvwindow fallback, Settings-only device polling,
family-carousel restore/stop, empty-refresh cache safety, loading-key guards,
duplicate YouTube/YouTube TV wrapper curation, and App Store main deep-link
relaunch), package contents, wallpapers and family-catalog sync, build/deploy
tooling, installer hardening, and the `home/` probe/transform/preflight/backup
tooling. The package check fails on local config, credentials, build/editor
files, private family media, zero-byte assets, network privileges, or outbound
URLs in text and SVG payloads; it is a guardrail, not a full malware scanner.

## Home replacement (advanced, opt-in)

The default release does not change the Home button. The separate path has
completed its read-only capture and offline transformer on this TV, and has two
verified recovery copies. It has **not** proven a write path or performed the
no-op restore drill, so no system write has been made.

Start with [`docs/HOME-REPLACEMENT.md`](docs/HOME-REPLACEMENT.md). If the Home
route is ever changed, [`docs/RECOVERY.md`](docs/RECOVERY.md) and
[`docs/EMERGENCY-CARD.md`](docs/EMERGENCY-CARD.md) are mandatory reading.

## Unsupported / experimental

The old guided installer lives at
[`experimental/install.py`](experimental/install.py) with its assets in
[`experimental/installer/`](experimental/installer/). It requires a POSIX shell
(`tools/deploy-launcher.sh`) and is not Windows-ready or supported. Backup/
restore, Home-button/DB tooling, the Spotify bridge, and the TV agent are also
quarantined under [`experimental/`](experimental/README.md). Do not run them on
a household TV.

## Assets and licensing

Bundled icons and fonts are subject to their own licenses; see
[`NOTICE.md`](NOTICE.md). The public release must use assets you have the right
to redistribute. Wallpapers are user-supplied and never bundled. The original long-form
README is preserved at
[`experimental/docs/README-full.md`](experimental/docs/README-full.md).
