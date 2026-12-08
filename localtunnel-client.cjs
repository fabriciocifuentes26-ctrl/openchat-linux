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
