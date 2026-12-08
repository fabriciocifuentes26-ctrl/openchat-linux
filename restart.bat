@echo off
setlocal
cd /d "%~dp0"
set "OC_WORKDIR=%~dp0"
set "OPENCHAT_OWNER_ID=acct-1796422342407-55aedcd0"
set "ALLOW_PUBLIC_REGISTRATION=true"
rem SECURITY: set OPENCHAT_OWNER_ID to the trusted account id copied from accounts.json.
rem Example (replace the value; do not share it publicly): set "OPENCHAT_OWNER_ID=acct-..."
rem Set ALLOW_PUBLIC_REGISTRATION=false to disable sign-up.

echo Restarting OpenChat. The Node server will run without a console window.
where node.exe >nul 2>&1
if errorlevel 1 (
  echo ERROR: Node.js was not found on PATH.
  pause
  exit /b 1
)

powershell -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $wd=$env:OC_WORKDIR; $script=Join-Path $wd 'server.js'; if(-not (Test-Path -LiteralPath $script)){ Write-Error 'server.js was not found beside restart.bat'; exit 2 }; $listener=Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue; foreach($entry in $listener){ $proc=Get-CimInstance Win32_Process -Filter ('ProcessId='+$entry.OwningProcess) -ErrorAction SilentlyContinue; if($proc -and $proc.Name -ieq 'node.exe' -and $proc.CommandLine -and $proc.CommandLine.IndexOf($script,[System.StringComparison]::OrdinalIgnoreCase) -ge 0){ Stop-Process -Id $entry.OwningProcess -Force -ErrorAction SilentlyContinue } elseif($proc){ Write-Error ('Port 3000 is being used by another process ('+$proc.Name+', PID '+$proc.ProcessId+'). It was not stopped.'); exit 3 } }; Start-Sleep -Seconds 2; $remaining=Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue; if($remaining){ Write-Error 'Port 3000 is still occupied. Stop the other application or change PORT.'; exit 4 }; $node=(Get-Command node.exe).Source; $out=Join-Path $wd 'server.log'; $err=Join-Path $wd 'server-error.log'; $p=Start-Process -FilePath $node -ArgumentList ('"'+$script+'"') -WorkingDirectory $wd -WindowStyle Hidden -RedirectStandardOutput $out -RedirectStandardError $err -PassThru; Set-Content -LiteralPath (Join-Path $wd 'server.pid') -Value $p.Id -NoNewline; Write-Output ('Started hidden OpenChat server PID '+$p.Id)"
if errorlevel 1 (
  echo ERROR: OpenChat did not start. Check server-error.log.
  pause
  exit /b 1
)

timeout /t 3 >nul
netstat -ano | findstr /R /C:"127.0.0.1:3000 .*LISTENING" >nul
if errorlevel 1 (
  echo WARNING: OpenChat is not listening yet. Check server-error.log.
) else (
  echo OpenChat is listening on 127.0.0.1:3000.
)

tasklist /FI "IMAGENAME eq cloudflared.exe" 2>nul | find /I "cloudflared.exe" >nul
if errorlevel 1 (
  if exist "%~dp0cloudflared.exe" (
    echo No Cloudflare tunnel is running. Starting one in its own window.
    start "oc-tunnel" cmd /k ""%~dp0cloudflared.exe" tunnel --url http://127.0.0.1:3000"
  ) else (
    echo cloudflared.exe was not found beside restart.bat. Start your tunnel separately:
    echo cloudflared tunnel --url http://127.0.0.1:3000
  )
) else (
  echo A Cloudflare tunnel is already running; leaving it untouched.
  echo If it still points to localhost or reports 502, restart it with http://127.0.0.1:3000.
)

echo.
echo Server console is hidden. Logs: server.log and server-error.log
endlocal
