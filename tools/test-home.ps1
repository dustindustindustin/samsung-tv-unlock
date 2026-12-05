<#
.SYNOPSIS
Run the host-side checks. No TV and no device writes (compileall writes local
__pycache__ directories).

.DESCRIPTION
Runs the full unit suite, the secret scan, a Python compile check (including
the quarantined `experimental/` tools), and a PowerShell syntax check for every
script under tools/. Use this before every commit that touches home/ or docs.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File tools/test-home.ps1
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    Write-Host "== unit tests =="
    python -m unittest discover -s tests -t . -q
    if ($LASTEXITCODE -ne 0) { throw "unit tests failed" }

    Write-Host "== secret scan =="
    python tools/secret-scan.py
    if ($LASTEXITCODE -ne 0) { throw "secret scan failed" }

    Write-Host "== compile =="
    python -m compileall -q home tools experimental
    if ($LASTEXITCODE -ne 0) { throw "compile failed" }

    Write-Host "== JavaScript syntax =="
    node --check apps/Launcher/main.js
    if ($LASTEXITCODE -ne 0) { throw "launcher JavaScript syntax check failed" }
    node --check tests/launcher_behavior_harness.js
    if ($LASTEXITCODE -ne 0) { throw "behavior harness syntax check failed" }

    Write-Host "== PowerShell syntax =="
    $failed = $false
    Get-ChildItem -Path (Join-Path $root "tools") -Filter *.ps1 | ForEach-Object {
        $errors = $null
        [System.Management.Automation.Language.Parser]::ParseFile(
            $_.FullName, [ref]$null, [ref]$errors
        ) | Out-Null
        if ($errors) {
            $failed = $true
            foreach ($errorItem in $errors) {
                Write-Host ("  {0}: {1}" -f $_.Name, $errorItem.Message)
            }
        }
    }
    if ($failed) { throw "PowerShell syntax check failed" }

    Write-Host "all host checks passed"
}
finally {
    Pop-Location
}
