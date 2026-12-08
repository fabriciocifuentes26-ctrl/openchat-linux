$ErrorActionPreference = 'Continue'
$workDir = $PSScriptRoot
$logPath = Join-Path $workDir 'tunnel_logs.txt'
$clientPath = Join-Path $workDir 'localtunnel-client.cjs'
$localHealthUrl = 'http://127.0.0.1:3000/api/health'
$publicHealthUrl = 'https://openchat.loca.lt/api/health'
$node = (Get-Command node.exe -ErrorAction Stop).Source

# Only one supervisor may own the fixed subdomain. Two clients would fight
# over openchat.loca.lt and make the 502s worse.
$pidPath = Join-Path $workDir 'tunnel-supervisor.pid'
try {
  if (Test-Path $pidPath) {
    $oldPid = [int](Get-Content $pidPath -Raw).Trim()
    $old = Get-Process -Id $oldPid -ErrorAction SilentlyContinue
    if ($old -and $old.ProcessName -eq 'powershell') { exit 0 }
  }
} catch { }
try { Set-Content -Path $pidPath -Value $PID -Encoding ASCII } catch { }

$cacheRoot = Join-Path $env:LOCALAPPDATA 'npm-cache\_npx'
$moduleDir = Get-ChildItem -LiteralPath $cacheRoot -Directory -ErrorAction SilentlyContinue |
  ForEach-Object { Join-Path $_.FullName 'node_modules\localtunnel' } |
  Where-Object { Test-Path (Join-Path $_ 'localtunnel.js') } |
  Select-Object -First 1

function Write-TunnelLog([string]$message) {
  $line = '[{0:yyyy-MM-dd HH:mm:ss}] {1}{2}' -f (Get-Date), $message, [Environment]::NewLine
  try {
    [System.IO.File]::AppendAllText($logPath, $line, (New-Object System.Text.UTF8Encoding($false)))
  } catch { }
}

function Test-LocalHealth {
  try {
    $r = Invoke-RestMethod -Uri $localHealthUrl -TimeoutSec 5
    return ($r.ok -eq $true)
  } catch { return $false }
}

function Test-PublicHealth {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Uri $publicHealthUrl `
      -Headers @{ 'bypass-tunnel-reminder' = '1'; 'User-Agent' = 'OpenChatTunnelWatchdog/1.0' } `
      -TimeoutSec 8
    return ($r.StatusCode -eq 200 -and $r.Content -match '"ok"\s*:\s*true')
  } catch { return $false }
}

if (-not $moduleDir) {
  Write-TunnelLog 'LocalTunnel package is not installed in the npm cache; cannot start the fixed tunnel.'
  exit 1
}

Write-TunnelLog 'Fixed-subdomain LocalTunnel supervisor started (public-health watchdog).'
$client = $null

while ($true) {
  if (-not (Test-LocalHealth)) {
    Write-TunnelLog 'OpenChat server is not ready; retrying in 5 seconds.'
    Start-Sleep -Seconds 5
    continue
  }

  try {
    $arguments = '"{0}" "{1}"' -f $clientPath, $moduleDir
    $client = Start-Process -FilePath $node -ArgumentList $arguments -WorkingDirectory $workDir -WindowStyle Hidden -PassThru
    Write-TunnelLog ("Tunnel client started (pid {0})." -f $client.Id)
  } catch {
    Write-TunnelLog ("Could not start the tunnel client: {0}" -f $_.Exception.Message)
    Start-Sleep -Seconds 10
    continue
  }

  # Give the client a moment to establish the socket, then verify the public
  # URL on a short cadence. A stalled socket keeps the Node process alive but
  # returns 502 from loca.lt, so process liveness alone is not enough.
  Start-Sleep -Seconds 6
  $failures = 0
  $consecutiveLocalFailures = 0

  while ($true) {
    $exited = $false
    try { $exited = $client.HasExited } catch { $exited = $true }
    if ($exited) { break }

    if (-not (Test-LocalHealth)) {
      $consecutiveLocalFailures++
      if ($consecutiveLocalFailures -ge 3) {
        Write-TunnelLog 'Local server has been unavailable; restarting tunnel after it returns.'
        break
      }
    } else {
      $consecutiveLocalFailures = 0
      if (Test-PublicHealth) {
        if ($failures -gt 0) { Write-TunnelLog 'Public health recovered.' }
        $failures = 0
      } else {
        $failures++
        Write-TunnelLog ("Public health check failed ({0}/2)." -f $failures)
        if ($failures -ge 2) {
          Write-TunnelLog 'Tunnel is reachable only as 502; recycling the client socket.'
          break
        }
      }
    }
    Start-Sleep -Seconds 12
  }

  try {
    if ($client -and -not $client.HasExited) {
      Stop-Process -Id $client.Id -Force -ErrorAction SilentlyContinue
    }
  } catch { }
  try { if ($client) { $client.WaitForExit(5000) | Out-Null } } catch { }
  Write-TunnelLog 'Tunnel client recycled; retrying the fixed subdomain in 5 seconds.'
  Start-Sleep -Seconds 5
}
