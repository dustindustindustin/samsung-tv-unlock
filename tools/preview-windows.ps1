<#
.SYNOPSIS
Serve the launcher locally for UI iteration on Windows.

.EXAMPLE
powershell -ExecutionPolicy Bypass -File tools/preview-windows.ps1
powershell -ExecutionPolicy Bypass -File tools/preview-windows.ps1 -Port 9000
#>
[CmdletBinding()]
param(
    [int]$Port = 8090
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$Python = (Get-Command python -ErrorAction SilentlyContinue).Source
if (-not $Python) { throw "python was not found on PATH." }

function Test-Port([int]$candidate) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $client.Connect("127.0.0.1", $candidate)
        return $true
    } catch {
        return $false
    } finally {
        $client.Dispose()
    }
}

while (Test-Port $Port) { $Port++ }

$serverScript = Join-Path $Root "tools\preview_server.py"
$launcherDir = Join-Path $Root "apps\Launcher"
if (-not (Test-Path $serverScript)) { throw "preview_server.py not found." }
if (-not (Test-Path $launcherDir)) { throw "apps\Launcher not found." }
# Keep the preview catalog in sync with local wallpaper files. The packaged
# build generates the same pair; the launcher itself never depends on fetch().
& $Python (Join-Path $Root "tools\build-wallpaper-catalog.py") --launcher $launcherDir
if ($LASTEXITCODE -ne 0) { throw "wallpaper catalog generation failed." }
# Quote each path: the checkout may live under a directory with spaces, and
# Start-Process joins an ArgumentList with spaces without quoting elements.
$arguments = '"{0}" "{1}" {2}' -f $serverScript, $launcherDir, $Port
$server = Start-Process -FilePath $Python -ArgumentList $arguments -PassThru -NoNewWindow

try {
    Start-Sleep -Milliseconds 800
    $url = "http://127.0.0.1:$Port/"
    Write-Host "Clean Home preview: $url"
    Write-Host "Edit apps\Launcher\* and refresh. Ctrl+C stops the server."
    Start-Process $url
    Wait-Process -Id $server.Id
}
finally {
    Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
}
