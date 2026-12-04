<#
.SYNOPSIS
Check whether this computer is ready for the Home-replacement probe.

.DESCRIPTION
Read-only. It does not contact the TV. It checks Tizen Studio, sdb, Certificate
Manager, the Samsung certificate profiles, and the Python tooling, then prints
the next command.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File tools/check-home-env.ps1
#>
[CmdletBinding()]
param(
    [string]$InstallDir = (Join-Path $env:USERPROFILE "tizen-studio")
)

$ErrorActionPreference = "Stop"

$packageManager = @(
    (Join-Path $InstallDir "package-manager\package-manager-cli.bin"),
    (Join-Path $InstallDir "package-manager\package-manager-cli.exe")
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $packageManager) {
    # Report the 6.1 name so the path in the message is meaningful.
    $packageManager = Join-Path $InstallDir "package-manager\package-manager-cli.exe"
}

$certExe = Join-Path $InstallDir "tools\certificate-manager\certificate-manager.exe"
$certBat = Join-Path $InstallDir "tools\certificate-manager\certificate-manager.bat"
$certManager = if (Test-Path $certExe) { $certExe } elseif (Test-Path $certBat) { $certBat } else { $certExe }
$items = [ordered]@{
    "Tizen CLI"          = Join-Path $InstallDir "tools\ide\bin\tizen.bat"
    "sdb"                = Join-Path $InstallDir "tools\sdb.exe"
    "Package Manager"    = $packageManager
    "Certificate Manager" = $certManager
}

$missing = @()
Write-Host "Clean Home - Home-replacement environment"
Write-Host ""

foreach ($name in $items.Keys) {
    $path = $items[$name]
    if (Test-Path $path) {
        Write-Host ("  [ok]      {0}: {1}" -f $name, $path)
    } else {
        Write-Host ("  [missing] {0}: {1}" -f $name, $path)
        if ($name -notlike "*bat*") { $missing += $name }
    }
}

$python = Get-Command python -ErrorAction SilentlyContinue
if ($python) {
    Write-Host ("  [ok]      Python: {0}" -f $python.Source)
} else {
    Write-Host "  [missing] Python was not found on PATH."
    $missing += "Python"
}

$certRoot = Join-Path $env:USERPROFILE "SamsungCertificate"
$profiles = @()
if (Test-Path $certRoot) {
    $profiles = @(Get-ChildItem $certRoot -Directory -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name)
}
if ($profiles.Count -gt 0) {
    Write-Host ("  [ok]      Certificate profiles: {0}" -f ($profiles -join ", "))
} else {
    Write-Host "  [missing] No Samsung certificate profile found."
}

Write-Host ""
if ($missing.Count -gt 0) {
    Write-Host "Missing: $($missing -join ', ')"
    Write-Host "Run this from an elevated PowerShell:"
    Write-Host "  powershell -ExecutionPolicy Bypass -File tools/setup-tizen.ps1"
    exit 1
}

if ($profiles.Count -eq 0) {
    Write-Host "Tizen Studio is ready. Next, create the Samsung certificate:"
    Write-Host "  docs/CERTIFICATE.md"
    exit 0
}

Write-Host "Ready. Next, with the TV on and on this network:"
Write-Host "  python -m home probe --ip TV-IP --out snapshots\STAMP"
Write-Host "If api/v2 says the firmware is Unknown, add:"
Write-Host "  --firmware T-NKM2AKUC-2310.0"
exit 0
