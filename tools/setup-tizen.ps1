<#
.SYNOPSIS
Install Tizen Studio, the Samsung TV extension, and Certificate Manager.

.DESCRIPTION
Run this from an elevated PowerShell window. It downloads the official Tizen
Studio 6.1 CLI installer, installs it under your user profile, and adds the TV
packages. It does not connect to or change the TV.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File tools/setup-tizen.ps1
#>
[CmdletBinding()]
param(
    [string]$InstallDir = (Join-Path $env:USERPROFILE "tizen-studio"),
    [switch]$SkipDownload
)

$ErrorActionPreference = "Stop"

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Run this script from an elevated PowerShell window (Run as Administrator)."
}

$Url = "https://download.tizen.org/sdk/Installer/tizen-studio_6.1/web-cli_Tizen_Studio_6.1_windows-64.exe"
$Sha256 = "4055F0E4A30F34FD60B66B85AAD4179D563B852419A8BDAEA7CB924A040D0043"
$Installer = Join-Path $env:TEMP "web-cli_Tizen_Studio_6.1_windows-64.exe"
$Tizen = Join-Path $InstallDir "tools\ide\bin\tizen.bat"
$Sdb = Join-Path $InstallDir "tools\sdb.exe"

if (-not (Test-Path $Tizen)) {
    if (-not $SkipDownload -and -not (Test-Path $Installer)) {
        Write-Host "Downloading Tizen Studio 6.1 CLI..."
        & curl.exe -L --fail --retry 3 -o $Installer $Url
        if ($LASTEXITCODE -ne 0) { throw "Tizen Studio download failed." }
    }
    if (-not (Test-Path $Installer)) {
        throw "Installer not found at $Installer. Run without -SkipDownload."
    }
    $actual = (Get-FileHash $Installer -Algorithm SHA256).Hash.ToUpperInvariant()
    if ($actual -ne $Sha256) {
        throw "Installer hash mismatch. Expected $Sha256, got $actual."
    }
    Write-Host "Installing Tizen Studio to $InstallDir ..."
    & $Installer --accept-license --no-java-check $InstallDir
    if ($LASTEXITCODE -ne 0) { throw "Tizen Studio installer exited with $LASTEXITCODE." }
}

if (-not (Test-Path $Sdb)) { throw "sdb.exe was not installed under $InstallDir." }
# Detect this after the installer has run: on a clean machine the path does not
# exist before the install, and caching null here made the script always fail.
$PackageManager = @(
    (Join-Path $InstallDir "package-manager\package-manager-cli.bin"),
    (Join-Path $InstallDir "package-manager\package-manager-cli.exe")
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $PackageManager) {
    throw "package-manager-cli was not installed under $InstallDir."
}

$env:TIZEN_HOME = $InstallDir
$env:PATH = (Join-Path $InstallDir "tools") + ";" +
            (Join-Path $InstallDir "tools\ide\bin") + ";" + $env:PATH

Write-Host "Installing Samsung TV packages..."
$packages = @(
    "Certificate-Manager",
    "cert-add-on",
    "TV-SAMSUNG-Public",
    "TV-SAMSUNG-Public-WebAppDevelopment",
    "TV-SAMSUNG-Extension-Tools",
    "TV-SAMSUNG-Extension-Resources"
)
& $PackageManager install --accept-license --no-java-check @packages
if ($LASTEXITCODE -ne 0) { throw "TV package installation exited with $LASTEXITCODE." }

$certManager = Join-Path $InstallDir "tools\certificate-manager\certificate-manager.exe"
$certBat = Join-Path $InstallDir "tools\certificate-manager\certificate-manager.bat"
if (-not (Test-Path $certManager) -and -not (Test-Path $certBat)) {
    throw "Certificate Manager was not installed. Check the package-manager output."
}

Write-Host ""
Write-Host "Installed:"
Write-Host "  tizen:  $Tizen"
Write-Host "  sdb:    $Sdb"
Write-Host "  cert:   $certManager"
Write-Host ""
Write-Host "Next:"
Write-Host "  1. Turn the TV on and connect it to this network."
Write-Host "  2. Run: sdb connect <TV-IP>:26101"
Write-Host "  3. Run: sdb shell 0 duid"
Write-Host "  4. Open Certificate Manager and create a Samsung/TV profile."
Write-Host "     See docs/CERTIFICATE.md."
Write-Host ""
Write-Host "The TV was not contacted or changed by this script."
