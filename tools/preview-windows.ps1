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

$server = Start-Process -FilePath $Python `
    -ArgumentList @((Join-Path $Root "tools\preview_server.py"), (Join-Path $Root "apps\Launcher"), $Port) `
    -PassThru -NoNewWindow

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
