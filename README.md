<p align="center"><img src="docs/launcher-icon.png" width="92" alt="Clean Home"></p>
<h1 align="center">Clean Home</h1>
<p align="center"><em>A quiet, Apple-TV-style launcher for Samsung Tizen TVs.</em></p>

> **Standalone offline edition.** This branch is being hardened before household
> use. The launcher is local-first: no telemetry, no cloud weather, no Spotify
> bridge, no Home-button takeover, and no system-database or boot changes.
> Read [`HARDENING-PLAN.md`](HARDENING-PLAN.md) and
> [`CLEAN_HOME_SECURITY_REVIEW.md`](CLEAN_HOME_SECURITY_REVIEW.md) before installing.

![Clean Home launcher](docs/launcher.png)

## What it is

- App-card dock, **All apps**, clock, and a wallpaper picker.
- Remote-first navigation: D-pad, OK, Back, and media keys.
- Locally stored preferences (dock order, theme, wallpaper).
- Local wallpapers you supply, plus an optional family-photo carousel.
- A browser preview so you can iterate without a TV.

## What it deliberately does not do

- It does **not** replace the remote Home button.
- It does **not** modify `app-context.db`, `appsvc.db`, vconf, boot settings, or
  any other system state.
- It does **not** need root, a service menu, or custom firmware.
- It does **not** run a Spotify bridge, cloud weather, analytics, or telemetry.
- It does **not** need an always-on computer.

The original full-scope tooling is quarantined under
[`experimental/`](experimental/README.md) and is **not supported**.

## Requirements

- A Samsung Tizen TV. This branch targets the 2021 Q70A / Tizen 6.0 family;
  confirm your model and firmware in **Settings → Support → About This TV**.
- Tizen Studio with the TV extension and the CLI on `PATH`.
- A Samsung author/distributor certificate tied to your TV's DUID.
- Developer Mode enabled on the TV, with **Host PC IP** set to this computer.

## Build and install

1. Install Tizen Studio and create the Samsung certificate (one time).
2. On the TV: **Apps → App Settings** (enter `12345`) → **Developer Mode** on →
   set **Host PC IP** to this computer → restart the TV.
3. Connect, build, and install:

   ```bash
   tools/setup.sh --tv 192.168.1.20 --profile my-cert
   ```

   Or the manual path:

   ```bash
   sdb connect 192.168.1.20:26101
   PROFILE=my-cert tools/deploy-launcher.sh
   ```

   **On Windows (PowerShell), build without a shell and install only when you
   ask for it:**

   ```powershell
   powershell -ExecutionPolicy Bypass -File tools/build-windows.ps1 -Profile my-cert
   powershell -ExecutionPolicy Bypass -File tools/build-windows.ps1 -Profile my-cert -Install -TvIp 192.168.1.20
   ```

   The first command only produces `build/CleanHome.wgt` and checks its contents.
   It does not contact the TV. `-Install` connects over `sdb`, installs the WGT,
   and launches it; omit it until you have read `HARDENING-PLAN.md`.

4. Open **Clean Home** from the TV's Apps list.

Before the first install, read [`docs/DEVICE-TEST.md`](docs/DEVICE-TEST.md) for
the package hash, expected behavior, network check, and uninstall steps.

`tools/setup.sh` only installs a normal developer app. It does not change the
Home button, boot configuration, or any system database.

### Uninstall

```bash
tizen uninstall -p tvunlock02.Launcher
```

The stock Samsung interface is unaffected. No restore step is required.

## Preview without a TV

```bash
tools/preview.sh
```

On Windows:

```powershell
powershell -ExecutionPolicy Bypass -File tools/preview-windows.ps1
```

Serves `apps/Launcher` at `http://127.0.0.1:8090/`. The launcher detects the
missing Tizen APIs and uses demo data.

- `PORT=9000 tools/preview.sh` — different port (Unix)
- `... preview-windows.ps1 -Port 9000` — different port (Windows)
- Edit `apps/Launcher/*` and refresh; no `.wgt` build needed

## Wallpapers (local, opt-in)

This edition ships **no third-party wallpaper art**. The picker shows only
**Off** until you add media you have the right to use:

```text
apps/Launcher/wallpapers/          # .mp4/.webm or .jpg/.png/.webp
apps/Launcher/wallpapers/thumbs/   # optional <same-name>.jpg thumbnail
```

The build scans those folders and generates `wallpapers.json` for the package;
it never fetches a wallpaper from the network. Files in `wallpapers/` and
`wallpapers/thumbs/` are gitignored, so your own media stays out of Git.

## Family photo wallpapers (optional, local only)

Put photos in a directory outside the repository:

```text
~/Pictures/Clean Home/Family
```

`tools/setup.sh --family "/path/to/photos"` or
`CLEANHOME_FAMILY_DIR="/path/to/photos" tools/deploy-launcher.sh` composites
them locally with FFmpeg into the temporary package staging directory. They are
not copied into Git. Use only photos you have the right to display.

## Manage the dock

- **Add / remove:** Up → **Edit Home** → press **OK** on an app. A green dot
  means it is on the dock. The dock holds 9.
- **Reorder:** hold **OK** on a dock tile → Left/Right moves it → **OK** locks,
  **Back** cancels.

## Verification

```bash
python -m unittest discover -s tests -t . -v
python tools/secret-scan.py
```

After a build, inspect the package before installing it:

```bash
python tools/check-package.py build/CleanHome.wgt
```

The check fails on local config, credentials, build tooling, private family
media, network privileges, or any outbound URL. Both build scripts run it
automatically.

Release gates and the finding-to-file mapping are in
[`HARDENING-PLAN.md`](HARDENING-PLAN.md).

## Home replacement (advanced, opt-in)

The default release does **not** change the Home button. A separate, gated path
for a specific TV is documented in:

- [`HOME-REPLACEMENT-PLAN.md`](HOME-REPLACEMENT-PLAN.md) — scope, risks, phases
- [`docs/HOME-REPLACEMENT.md`](docs/HOME-REPLACEMENT.md) — read-only probe,
  preflight, offline backup bundle, and transformer
- [`docs/CERTIFICATE.md`](docs/CERTIFICATE.md) — Tizen Studio and Samsung
  certificate setup
- [`docs/RECOVERY.md`](docs/RECOVERY.md) — backup, revert order, failure matrix
- [`docs/EMERGENCY-CARD.md`](docs/EMERGENCY-CARD.md) — one-page card for the TV

This path is host-side/offline so far. It does not write to the TV until a
verified backup and a no-op restore drill have passed.

## Unsupported / experimental

The old guided installer is kept as an optional developer tool, but it is not
part of the trusted release. Backup/restore, Home-button/DB tooling, the Spotify
bridge, and the TV agent are quarantined under
[`experimental/`](experimental/README.md). Do not run them on a household TV.

## Assets and licensing

Bundled icons and fonts are subject to their own licenses. The public release
must use assets you have the right to redistribute; see the hardening plan's
Phase 3. Wallpapers are user-supplied and never bundled. The original long-form
README is preserved at
[`experimental/docs/README-full.md`](experimental/docs/README-full.md).
