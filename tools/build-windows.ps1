<#
.SYNOPSIS
Build (and optionally install) Clean Home on Windows without a shell.

.DESCRIPTION
Stages apps/Launcher, removes local secrets, signs a .wgt with Tizen Studio,
checks the package contents, and only installs when -Install is passed.
Nothing is sent to the TV by default.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File tools/build-windows.ps1 -Profile my-cert

.EXAMPLE
powershell -ExecutionPolicy Bypass -File tools/build-windows.ps1 -Profile my-cert -Install -TvIp 192.168.1.20
#>
[CmdletBinding()]
param(
    [string]$Profile = "",
    [string]$TvIp = "",
    [string]$FamilyDir = "",
    [string]$OutDir = "",
    [switch]$Install,
    [switch]$KeepStage
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)

function Find-Tizen {
    $roots = @()
    if ($env:TIZEN_HOME) { $roots += $env:TIZEN_HOME }
    $roots += (Join-Path $env:USERPROFILE "tizen-studio")
    $roots += "C:\tizen-studio"
    foreach ($root in $roots) {
        $candidate = Join-Path $root "tools\ide\bin\tizen.bat"
        if (Test-Path $candidate) { return $candidate }
    }
    $command = Get-Command tizen.bat -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }
    return $null
}

function Find-Sdb {
    $roots = @()
    if ($env:TIZEN_HOME) { $roots += $env:TIZEN_HOME }
    $roots += (Join-Path $env:USERPROFILE "tizen-studio")
    $roots += "C:\tizen-studio"
    foreach ($root in $roots) {
        $candidate = Join-Path $root "tools\sdb.exe"
        if (Test-Path $candidate) { return $candidate }
    }
    $command = Get-Command sdb.exe -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }
    return $null
}

$Tizen = Find-Tizen
$Sdb = Find-Sdb
$Python = (Get-Command python -ErrorAction SilentlyContinue).Source
if (-not $Python) { throw "python was not found on PATH." }
if (-not $Tizen) {
    throw "Tizen Studio CLI was not found. Install Tizen Studio and the TV extension, or set TIZEN_HOME."
}

# Tizen's CLI expects sdb and the IDE tools on PATH.
$TizenBin = Split-Path -Parent $Tizen
$TizenHome = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $TizenBin))
$env:PATH = (Join-Path $TizenHome "tools") + ";" +
            (Join-Path $TizenHome "tools\ide\bin") + ";" + $env:PATH

if (-not $Profile) {
    throw "A signing profile is required. List profiles with: tizen security-profiles list"
}
if ($Profile -notmatch '^[A-Za-z0-9._-]{1,64}$') {
    throw "Invalid profile name. Use a profile returned by: tizen security-profiles list"
}

$OutDir = if ($OutDir) { $OutDir } else { Join-Path $Root "build\launcher" }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
# Never let a stale signed artifact masquerade as this run's build.
Get-ChildItem -Path $OutDir -Filter *.wgt -Recurse -File | Remove-Item -Force

$Stage = Join-Path $env:TEMP ("cleanhome-" + [guid]::NewGuid().ToString("N"))
$StageLauncher = Join-Path $Stage "Launcher"
New-Item -ItemType Directory -Force -Path $Stage | Out-Null

try {
    Copy-Item -Path (Join-Path $Root "apps\Launcher") -Destination $StageLauncher -Recurse -Force

    # Do not ship local config, backups, certificates, editor junk, or the
    # wallpaper source README.
    $forbiddenNames = @("config.js", "config.example.js", ".DS_Store", ".tproject")
    $forbiddenExtensions = @(".bak", ".pem", ".p12", ".key", ".jks", ".keystore")
    Get-ChildItem -Path $StageLauncher -Recurse -File | Where-Object {
        $forbiddenNames -contains $_.Name -or $forbiddenExtensions -contains $_.Extension
    } | Remove-Item -Force
    $wallpaperReadme = Join-Path $StageLauncher "wallpapers\README.md"
    if (Test-Path $wallpaperReadme) { Remove-Item $wallpaperReadme -Force }

    & $Python (Join-Path $Root "tools\build-wallpaper-catalog.py") --launcher $StageLauncher
    if ($LASTEXITCODE -ne 0) { throw "wallpaper catalog generation failed." }

    $allowFamily = $false
    if ($FamilyDir) {
        $resolvedFamily = (Resolve-Path $FamilyDir -ErrorAction Stop).Path
        & $Python (Join-Path $Root "tools\prepare-family-wallpapers.py") `
            --source $resolvedFamily --launcher $StageLauncher
        if ($LASTEXITCODE -ne 0) { throw "family wallpaper preparation failed." }
        $allowFamily = $true
    }

    Write-Host "Packaging with profile $Profile..."
    & $Tizen package -t wgt -s $Profile -o $OutDir -- $StageLauncher
    if ($LASTEXITCODE -ne 0) { throw "tizen package failed." }

    $built = Get-ChildItem -Path $OutDir -Filter *.wgt -Recurse -File |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $built) { throw "tizen package produced no .wgt." }

    $Safe = Join-Path $Root "build\CleanHome.wgt"
    Copy-Item -Path $built.FullName -Destination $Safe -Force
    Write-Host "package: $Safe"

    $checkArgs = @((Join-Path $Root "tools\check-package.py"), $Safe)
    if ($allowFamily) { $checkArgs += "--allow-family" }
    & $Python @checkArgs
    if ($LASTEXITCODE -ne 0) { throw "package check failed; not installing." }

    if ($Install) {
        if (-not $TvIp) { throw "-Install requires -TvIp." }
        $parsed = $null
        if (-not [System.Net.IPAddress]::TryParse($TvIp, [ref]$parsed)) { throw "Invalid TV IP: $TvIp" }
        if ($parsed.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) {
            throw "An IPv4 address is required."
        }
        $bytes = $parsed.GetAddressBytes()
        $isPrivate = ($bytes[0] -eq 10) -or
            ($bytes[0] -eq 172 -and $bytes[1] -ge 16 -and $bytes[1] -le 31) -or
            ($bytes[0] -eq 192 -and $bytes[1] -eq 168) -or
            ($bytes[0] -eq 127)
        if (-not $isPrivate) { throw "The TV address must be on the local network." }
        if (-not $Sdb) { throw "sdb.exe was not found; install the Tizen TV tools." }

        Write-Host "Connecting to $TvIp`:26101..."
        & $Sdb connect "$TvIp`:26101"
        if ($LASTEXITCODE -ne 0) { throw "sdb connect failed." }
        & $Tizen install -n $Safe
        if ($LASTEXITCODE -ne 0) { throw "tizen install failed." }
        # tizen run -p takes the package id, not the application id. On this
        # Tizen 6.1 CLI the run command can throw a NullPointerException even
        # after a clean install, so fall back to the TV's fixed was_execute
        # command. The fallback uses the application id.
        & $Tizen run -p "tvunlock02"
        if ($LASTEXITCODE -ne 0) {
            Write-Warning "tizen run failed; trying sdb shell 0 was_execute."
            $launchOutput = (& $Sdb shell 0 was_execute "tvunlock02.Launcher" 2>&1 | Out-String)
            if ($launchOutput.Trim()) { Write-Host $launchOutput.Trim() }
            if ($launchOutput -notmatch "launched|launch app") {
                throw "tizen run failed and the sdb fallback did not launch the app. Install succeeded; open Clean Home from the TV's Apps list."
            }
        }
    } else {
        Write-Host "Build complete. Nothing was sent to the TV."
        Write-Host "Install explicitly with: $($MyInvocation.MyCommand.Name) -Profile $Profile -Install -TvIp <TV-IP>"
    }
}
finally {
    if ($KeepStage) {
        Write-Host "stage kept: $Stage"
    } else {
        Remove-Item -Path $Stage -Recurse -Force -ErrorAction SilentlyContinue
    }
}
