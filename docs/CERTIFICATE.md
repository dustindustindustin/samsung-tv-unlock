# Tizen Studio and the Samsung certificate

This is the setup needed before the read-only probe can run. It is a one-time
job on this computer, not a TV modification.

## 1. Install Tizen Studio + TV extension

Run **from an elevated PowerShell** (Win+X → Terminal (Admin)):

```powershell
powershell -ExecutionPolicy Bypass -File tools/setup-tizen.ps1
```

The script installs the official Tizen Studio 6.1 CLI to
`C:\Users\<you>\tizen-studio`, adds the Samsung TV packages, and verifies
`sdb.exe`, `tizen.bat`, and Certificate Manager. It does not contact the TV.

If you prefer to do it by hand, the installer is:

```text
https://download.tizen.org/sdk/Installer/tizen-studio_6.1/web-cli_Tizen_Studio_6.1_windows-64.exe
```

Run it with:

```powershell
& "$env:TEMP\web-cli_Tizen_Studio_6.1_windows-64.exe" --accept-license --no-java-check "$env:USERPROFILE\tizen-studio"
```

Then install the packages. Tizen Studio 6.1 ships `package-manager-cli.exe`
(older releases used `package-manager-cli.bin`):

```powershell
& "$env:USERPROFILE\tizen-studio\package-manager\package-manager-cli.exe" install --accept-license --no-java-check Certificate-Manager cert-add-on TV-SAMSUNG-Public TV-SAMSUNG-Public-WebAppDevelopment TV-SAMSUNG-Extension-Tools TV-SAMSUNG-Extension-Resources
```

## 2. Get the TV's DUID

The DUID is the TV's unique device id. The certificate is bound to it.

- On the TV: **Support → Contact Samsung → Unique Device ID**, or
- With the TV on and developer mode enabled:

```powershell
& "$env:USERPROFILE\tizen-studio\tools\sdb.exe" connect <TV-IP>:26101
& "$env:USERPROFILE\tizen-studio\tools\sdb.exe" shell 0 duid
```

If `sdb shell` is closed on this firmware, the read-only probe uses the UID-901
helper instead; do not try random shell commands.

## 3. Create the certificate profile

1. Open:
   ```
   C:\Users\<you>\tizen-studio\tools\certificate-manager\certificate-manager.exe
   ```
2. Click **+** → **Samsung** → **TV** → **Next**.
3. Profile name: `cleanhome-q70a` (or any name you will pass to the build).
4. **Create a new author certificate**:
   - your name and email
   - a password you will keep
   - sign in with your **Samsung Developers account** when the browser opens
   - choose a backup path outside this repository
5. **Create a new distributor certificate**:
   - privilege: **Public**
   - add the TV's DUID (or click **+** next to the connected device)
6. **Finish**.

The profile is stored under:

```text
C:\Users\<you>\SamsungCertificate\cleanhome-q70a
```

Back up that folder and the author password somewhere safe. Losing them means
you cannot update the app with the same identity.

## 4. Build with the profile

```powershell
powershell -ExecutionPolicy Bypass -File tools/build-windows.ps1 -Profile cleanhome-q70a
```

The build is still offline and does not contact the TV. Installation remains a
separate, explicit `-Install -TvIp <TV-IP>` step.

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
