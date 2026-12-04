# Tizen Studio and the Samsung certificate

This is the one-time host setup needed to **build and install** the launcher. The
read-only probe needs only `sdb`; the certificate is required when the TV must
accept a signed package.

On this PC the setup is already complete:

| Item | State |
|---|---|
| Tizen Studio 6.1 CLI | `%USERPROFILE%\tizen-studio` |
| TV packages (Certificate Manager, TV extension) | Installed |
| Certificate profile | `cleanhome-q70a` (Samsung, TV, Public) |
| Test device | The Q70A's 13-character Unique Device ID |

## 1. Install Tizen Studio + TV extension

Run **from an elevated PowerShell** (Win+X → Terminal (Admin)):

```powershell
powershell -ExecutionPolicy Bypass -File tools/setup-tizen.ps1
```

The script installs the official Tizen Studio 6.1 CLI, adds the Samsung TV
packages, and verifies `sdb.exe`, `tizen.bat`, and Certificate Manager. It does
not contact the TV. Check the result with:

```powershell
powershell -ExecutionPolicy Bypass -File tools/check-home-env.ps1
```

If you prefer to do it by hand, the installer is:

```text
https://download.tizen.org/sdk/Installer/tizen-studio_6.1/web-cli_Tizen_Studio_6.1_windows-64.exe
```

```powershell
& "$env:TEMP\web-cli_Tizen_Studio_6.1_windows-64.exe" --accept-license --no-java-check "$env:USERPROFILE\tizen-studio"
```

Tizen Studio 6.1 ships **`package-manager-cli.exe`** (older releases used
`package-manager-cli.bin`):

```powershell
& "$env:USERPROFILE\tizen-studio\package-manager\package-manager-cli.exe" install --accept-license --no-java-check Certificate-Manager cert-add-on TV-SAMSUNG-Public TV-SAMSUNG-Public-WebAppDevelopment TV-SAMSUNG-Extension-Tools TV-SAMSUNG-Extension-Resources
```

### If the install appears to hang

The elevated console can enter QuickEdit select mode; Windows suspends the
process while text is selected. If the window title starts with **Select** or the
installer sits at 0% CPU, press **Esc** in that window.

## 2. Get the TV's DUID

The DUID is the TV's unique device id. The distributor certificate is bound to it.

- On the TV: **Settings → Support → About This TV → Smart Hub Information →
  Unique Device ID**. It is 13 characters (for example `SHCEPZPTODCY6`).
- `Settings → Support → About This TV` also shows model, firmware, and MAC
  addresses.

```powershell
& "$env:USERPROFILE\tizen-studio\tools\sdb.exe" connect <TV-IP>:26101
& "$env:USERPROFILE\tizen-studio\tools\sdb.exe" shell 0 duid
```

The `sdb shell` command works only on firmware that leaves the shell open. On
this Q70A the shell is allowlisted (`vd_applist` works, `duid` does not), so use
the TV menu. **Do not** use the `duid` field from `api/v2` — that is a UUID, not
the certificate DUID. **Do not** fall back to the UID-901 `appinstall` trick;
it also needs the closed shell.

## 3. Create the certificate profile

Already created as `cleanhome-q70a`. To re-create it on another PC:

1. Open:
   ```
   C:\Users\<you>\tizen-studio\tools\certificate-manager\certificate-manager.exe
   ```
2. Click **+** → **Samsung** → **TV** → **Next**.
3. Profile name: `cleanhome-q70a` (or any name you pass to the build).
4. **Create a new author certificate**:
   - your name and email
   - a password you will keep
   - sign in with your **Samsung Developers account** when the browser opens
   - choose a backup path outside this repository
5. **Create a new distributor certificate**:
   - privilege: **Public**
   - add the TV's DUID (or click **+** next to the connected device)
6. **Finish**.

Verify it:

```powershell
tizen security-profiles list
```

Expected:

```text
[Profile Name]      [Active]
cleanhome-q70a      O
```

The profile is stored under:

```text
C:\Users\<you>\SamsungCertificate\cleanhome-q70a
```

`device-profile.xml` records the granted privilege and the test-device DUID.
Confirm the DUID there matches the TV menu before installing.

Back up that folder and the author password somewhere safe. Losing them means
you cannot update the app with the same identity.

## 4. Build with the profile

```powershell
powershell -ExecutionPolicy Bypass -File tools/build-windows.ps1 -Profile cleanhome-q70a
```

The build is offline and does not contact the TV. It prints the package path and
SHA-256, and runs `tools/check-package.py`. Installation is a separate, explicit
step:

```powershell
powershell -ExecutionPolicy Bypass -File tools/build-windows.ps1 -Profile cleanhome-q70a -Install -TvIp 192.168.4.32
```

## Notes

- Use your **own** Samsung certificate. Do not reuse
  `C:\Program Files\Apps2Samsung\Assets\Certificate\Jellyfin\...`; that is
  another app's signing identity, and updates would not be yours.
- A Samsung account is free. The author certificate is tied to the account; the
  distributor certificate is tied to the TV's DUID.
- If the DUID field is empty, stop. An empty DUID produces a certificate that
  cannot install on the TV.
- Keep `*.p12`, passwords, and `SamsungCertificate/` out of Git. They are
  already covered by `.gitignore`.
- Uninstall with the package id, not the app id: `tizen uninstall -p tvunlock02`.
