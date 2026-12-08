$ErrorActionPreference = 'Continue'
$workDir = $PSScriptRoot
$exe = Join-Path $workDir 'cloudflared.exe'
$outLog = Join-Path $workDir 'cloudflared.out.log'
$errLog = Join-Path $workDir 'cloudflared.err.log'
$urlFile = Join-Path $workDir 'cloudflare-url.txt'
$localHealth = 'http://127.0.0.1:3000/api/health'

function Write-Log([string]$message) {
  $line = '[{0:yyyy-MM-dd HH:mm:ss}] {1}{2}' -f (Get-Date), $message, [Environment]::NewLine
  try { [System.IO.File]::AppendAllText((Join-Path $workDir 'cloudflared-supervisor.log'), $line, (New-Object System.Text.UTF8Encoding($false))) } catch { }
}

function Get-TunnelUrl {
  if (-not (Test-Path $errLog)) { return $null }
  $m = Select-String -Path $errLog -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -AllMatches -ErrorAction SilentlyContinue |
    ForEach-Object { $_.Matches } | ForEach-Object { $_.Value } | Select-Object -Last 1
  return $m
}

function Test-Public([string]$url) {
  if (-not $url) { return $false }
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Uri ($url + '/api/health') -TimeoutSec 15
    return ($r.StatusCode -eq 200 -and $r.Content -match '"ok"\s*:\s*true')
  } catch { return $false }
}

function Test-Local {
  try { $r = Invoke-RestMethod -Uri $localHealth -TimeoutSec 5; return ($r.ok -eq $true) } catch { return $false }
}

if (-not (Test-Path $exe)) { Write-Log 'cloudflared.exe not found.'; exit 1 }

Write-Log 'Cloudflare quick-tunnel supervisor started.'
while ($true) {
  if (-not (Test-Local)) { Write-Log 'Local server not ready; waiting 5s.'; Start-Sleep -Seconds 5; continue }

  Remove-Item $errLog -ErrorAction SilentlyContinue
  Remove-Item $outLog -ErrorAction SilentlyContinue
  $proc = $null
  try {
    $proc = Start-Process -FilePath $exe -ArgumentList 'tunnel','--no-autoupdate','--url','http://localhost:3000' `
      -WorkingDirectory $workDir -WindowStyle Hidden -RedirectStandardOutput $outLog -RedirectStandardError $errLog -PassThru
    Write-Log ("cloudflared started (pid {0})." -f $proc.Id)
  } catch {
    Write-Log ("Could not start cloudflared: {0}" -f $_.Exception.Message)
    Start-Sleep -Seconds 10
    continue
  }

  # Wait for the quick-tunnel URL to appear.
  $url = $null
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 2
    $url = Get-TunnelUrl
    if ($url) { break }
  }
  if ($url) {
    try { Set-Content -Path $urlFile -Value $url -Encoding ASCII } catch { }
    Write-Log ("Tunnel URL: {0}" -f $url)
  } else {
    Write-Log 'No tunnel URL appeared; recycling.'
  }

  $fails = 0
  while ($true) {
    $exited = $false
    try { $exited = $proc.HasExited } catch { $exited = $true }
    if ($exited) { Write-Log 'cloudflared exited; restarting.'; break }

    if (-not (Test-Local)) {
      Write-Log 'Local server unavailable; recycling tunnel.'
      break
    }
    if (Test-Public $url) {
      if ($fails -gt 0) { Write-Log 'Public health recovered.' }
      $fails = 0
    } else {
      $fails++
      Write-Log ("Public health failed ({0}/3)." -f $fails)
      if ($fails -ge 3) { Write-Log 'Tunnel is not reachable; recycling cloudflared.'; break }
    }
    Start-Sleep -Seconds 10
  }

  try { if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } } catch { }
  Start-Sleep -Seconds 5
}
