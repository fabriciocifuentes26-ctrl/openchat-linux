#!/usr/bin/env bash
# OpenChat server + LocalTunnel (fixed subdomain https://sample-belfast-beginners-interventions.trycloudflare.com) for Linux/macOS.
# Run: ./restart.sh
set -uo pipefail

cd "$(dirname "$0")" || exit 1
OC_WORKDIR="$(pwd)"
export OPENCHAT_OWNER_ID="${OPENCHAT_OWNER_ID:-acct-1796422342407-55aedcd0}"
export ALLOW_PUBLIC_REGISTRATION="${ALLOW_PUBLIC_REGISTRATION:-true}"

# Load .env if it exists (OPENCHAT_GMAIL_APP_PASSWORD etc.).
if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

echo "Restarting OpenChat. The Node server will run in the background."

if ! command -v node >/dev/null 2>&1; then
  echo "ERROR: Node.js was not found on PATH."
  exit 1
fi
if [ ! -f server.js ]; then
  echo "ERROR: server.js was not found beside restart.sh"
  exit 1
fi

# Stop a previous server.js listening on port 3000 (only if it is ours).
# Only target LISTENers so tunnel clients connected to localhost:3000 don't block restarts.
if command -v lsof >/dev/null 2>&1; then
  PIDS="$(lsof -ti tcp:3000 -sTCP:LISTEN 2>/dev/null || true)"
  for pid in $PIDS; do
    cmd="$(ps -p "$pid" -o args= 2>/dev/null || true)"
    case "$cmd" in
      *"server.js"*) echo "Stopping previous OpenChat server (PID $pid)..."; kill "$pid" 2>/dev/null || true ;;
      "") ;;
      *) echo "ERROR: Port 3000 is used by another process (PID $pid: $cmd). Not stopping it."; exit 3 ;;
    esac
  done
  sleep 2
elif command -v fuser >/dev/null 2>&1; then
  fuser -k 3000/tcp >/dev/null 2>&1 || true
  sleep 2
fi

# Make sure the localtunnel package is available locally (zip ships without node_modules).
# Do this before starting the server so npm can't disturb node_modules during startup.
LT_DIR="$OC_WORKDIR/node_modules/localtunnel"
if [ ! -f "$LT_DIR/localtunnel.js" ]; then
  echo "localtunnel not found; installing it (npm install --no-save localtunnel)..."
  npm install --no-save --no-audit --no-fund localtunnel >/dev/null 2>&1 || true
fi
if [ ! -f "$LT_DIR/localtunnel.js" ]; then
  LT_DIR="$(node -e "try{console.log(require('path').dirname(require.resolve('localtunnel/localtunnel.js')))}catch(e){}" 2>/dev/null || true)"
fi
if [ $# -eq 0 ] && { [ -z "${LT_DIR:-}" ] || [ ! -f "$LT_DIR/localtunnel.js" ]; }; then
  echo "WARNING: Could not locate localtunnel. Run 'npm install localtunnel' and retry."
fi

# Start the API/web server detached.
nohup node server.js >server.log 2>&1 &
SERVER_PID=$!
echo "$SERVER_PID" >server.pid
echo "Started OpenChat server PID $SERVER_PID"

# Ensure the fixed-subdomain tunnel client is present (with health-check watchdog).
if [ ! -f localtunnel-client.cjs ]; then
  cat >localtunnel-client.cjs <<'EOF'
const fs = require('node:fs');
const path = require('node:path');

const moduleDir = process.argv[2];
const logFile = path.join(__dirname, 'tunnel_logs.txt');
const localtunnel = require(path.join(moduleDir, 'localtunnel.js'));
const TARGET_HOST = 'openchat.loca.lt';
const TARGET_URL = `https://${TARGET_HOST}/api/health`;
const LOCAL_HEALTH_URL = 'http://127.0.0.1:3000/api/health';
const HEALTH_INTERVAL_MS = 15000;
const HEALTH_TIMEOUT_MS = 8000;
const LOCAL_HEALTH_TIMEOUT_MS = 5000;
const MAX_HEALTH_FAILURES = 3;

let requestedTunnel = false;
let closed = false;
let healthFailures = 0;
let healthTimer = null;
let localServerWasDown = false;

function log(message) {
  try {
    fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${message}\r\n`, 'utf8');
  } catch {}
}

function shutdown(code) {
  if (closed) return;
  closed = true;
  if (healthTimer) clearTimeout(healthTimer);
  try { if (global.__ltTunnel) global.__ltTunnel.close(); } catch {}
  setTimeout(() => process.exit(code), 250);
}

function schedule(delay) {
  if (closed) return;
  if (healthTimer) clearTimeout(healthTimer);
  healthTimer = setTimeout(checkHealth, delay);
  healthTimer.unref?.();
}

async function requestStatus(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'manual',
      headers: { 'user-agent': 'openchat-tunnel-watchdog' },
    });
    return { ok: true, status: res.status };
  } catch (err) {
    const msg = err && err.name === 'AbortError' ? 'timeout' : (err && err.message) || String(err);
    return { ok: false, status: 0, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

async function localServerUp() {
  const result = await requestStatus(LOCAL_HEALTH_URL, LOCAL_HEALTH_TIMEOUT_MS);
  return result.ok && result.status >= 200 && result.status < 300;
}

async function checkHealth() {
  if (!requestedTunnel || closed) return;

  // If the app server itself is down, a tunnel restart will not help and only
  // creates extra churn. Wait for the server to come back instead.
  if (!(await localServerUp())) {
    if (!localServerWasDown) log('Local server is not responding; keeping the tunnel open.');
    localServerWasDown = true;
    healthFailures = 0;
    schedule(HEALTH_INTERVAL_MS);
    return;
  }
  localServerWasDown = false;

  const result = await requestStatus(TARGET_URL, HEALTH_TIMEOUT_MS);
  const healthy = result.ok && result.status === 200;
  if (healthy) {
    healthFailures = 0;
    schedule(HEALTH_INTERVAL_MS);
    return;
  }

  healthFailures += 1;
  if (result.ok) {
    log(`Tunnel health check failed (status ${result.status}, ${healthFailures}/${MAX_HEALTH_FAILURES}).`);
  } else {
    log(`Tunnel health check error (${result.error}, ${healthFailures}/${MAX_HEALTH_FAILURES}).`);
  }

  if (healthFailures >= MAX_HEALTH_FAILURES) {
    log('Tunnel is stale/unreachable; restarting the tunnel client.');
    shutdown(1);
    return;
  }

  // 502/503 responses are frequently transient on the shared localtunnel edge.
  // Only replace the tunnel after several consecutive failed probes; a single
  // bad edge response must not trigger a subdomain re-acquisition storm.
  schedule(HEALTH_INTERVAL_MS);
}

(async () => {
  try {
    const tunnel = await localtunnel({ port: 3000, subdomain: 'openchat' });
    global.__ltTunnel = tunnel;
    const actualHost = new URL(tunnel.url).hostname.toLowerCase();

    tunnel.on('close', () => {
      log(requestedTunnel ? 'Fixed tunnel disconnected; the supervisor will retry.' : 'Tunnel closed before fixed subdomain was confirmed.');
      shutdown(0);
    });
    tunnel.on('error', (error) => {
      log(`Tunnel error: ${error && error.message ? error.message : String(error)}`);
      shutdown(1);
    });

    if (actualHost !== TARGET_HOST) {
      log(`LocalTunnel did not grant the fixed ${TARGET_HOST} subdomain (got ${actualHost}); rejected and will retry.`);
      try { tunnel.close(); } catch {}
      return shutdown(2);
    }

    requestedTunnel = true;
    log(`Connected at https://${TARGET_HOST}`);
    schedule(1000);
  } catch (error) {
    log(`Tunnel connection failed: ${error && error.message ? error.message : String(error)}`);
    shutdown(1);
  }
})();

EOF
fi

# Keep retrying the fixed openchat subdomain in the background.
if [ -n "${LT_DIR:-}" ] && [ -f "$LT_DIR/localtunnel.js" ]; then
  nohup bash -c '
    cd "$1" || exit 1
    while true; do
      node localtunnel-client.cjs "$2"
      sleep 5
    done
  ' _ "$OC_WORKDIR" "$LT_DIR" >>tunnel_logs.txt 2>&1 &
  echo "$!" >tunnel-supervisor.pid
  echo "LocalTunnel supervisor started (PID $!). Target: https://sample-belfast-beginners-interventions.trycloudflare.com"
else
  echo "WARNING: LocalTunnel supervisor not started (localtunnel package missing)."
fi

sleep 3
if command -v curl >/dev/null 2>&1; then
  if curl -fsS --max-time 5 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
    echo "OpenChat is listening on 127.0.0.1:3000."
  else
    echo "WARNING: OpenChat is not responding yet. Check server.log / server-error.log."
  fi
fi

echo
echo "Server console is hidden. Logs: server.log and server-error.log"
echo "Tunnel logs: tail -f tunnel_logs.txt"
echo "Stop tunnels: kill \"\$(cat tunnel-supervisor.pid)\""
