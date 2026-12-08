import 'dotenv/config';
import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execFile, spawn } from 'child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error('PORT must be an integer between 1 and 65535.');
const ACCOUNTS_FILE = process.env.ACCOUNTS_FILE || path.join(__dirname, 'accounts.json');
const GOOGLE_CLIENT_ID =
  process.env.GOOGLE_CLIENT_ID ||
  '520658917291-nehsp0uaeau7vfevpuopea9n4ee2ssco.apps.googleusercontent.com';
const STATUSES = ['online', 'idle', 'dnd', 'invisible'];
const DEFAULT_AVATAR =
  'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80';
const OPENCHAT_OWNER_USERNAME = 'mrtristin';
const PROVISIONED_OPENCHAT_OWNER_ID = 'acct-1796422342407-55aedcd0';
const VERIFICATION_SENDER_EMAIL = process.env.OPENCHAT_GMAIL_ADDRESS || 'fabriciocifuentes26@gmail.com';
const VERIFICATION_SENDER_NAME = process.env.OPENCHAT_GMAIL_NAME || 'Fabricio Cifuentes';
const ARCHIVE_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'accounts_archive.json');
const BANNED_DEVICE_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'saved_udid_banned_users.json');
let cachedOwnerId;
let ownerIdResolved = false;
function resolveOpenChatOwnerId() {
  // Privileged ownership must be provisioned by the server operator using an
  // immutable account ID. Never infer administrator rights from a username:
  // older public-registration builds may have allowed someone else to claim it.
  const envOwnerId = String(process.env.OPENCHAT_OWNER_ID || '').trim();
  if (envOwnerId) return envOwnerId;
  if (ownerIdResolved) return cachedOwnerId || null;
  ownerIdResolved = true;
  cachedOwnerId = PROVISIONED_OPENCHAT_OWNER_ID;
  return cachedOwnerId;
}
function isOpenChatOwner(account) {
  const ownerId = resolveOpenChatOwnerId();
  return !!account && !!ownerId && account.id === ownerId;
}

// Built web app + the standalone OpenChat pages shipped from public/.
// Prefer the normal build folder, but support projects that keep the build in dist_old.
const DIST_NAME = process.env.DIST_DIR || (fs.existsSync(path.join(__dirname, 'dist')) ? 'dist' : (fs.existsSync(path.join(__dirname, 'dist_old')) ? 'dist_old' : 'dist'));
const DIST_DIR = path.join(__dirname, DIST_NAME);
const WEB_DIR = path.join(DIST_DIR, 'assets', 'aistudio');
const PUBLIC_WEB_DIR = path.join(__dirname, 'public', 'assets', 'aistudio');
function webFile(name) {
  for (const dir of [WEB_DIR, PUBLIC_WEB_DIR]) {
    const file = path.join(dir, name);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

// The full app contains __APP_BUILD__ so the backend can stamp its own build
// id. The small Node server stamps a stable hash instead, so the page still
// sends a sensible X-App-Build header if it is opened here.
let indexCache = { key: null, html: null };
function renderIndex(nonce) {
  const built = webFile('index.html');
  const distIndex = path.join(DIST_DIR, 'index.html');
  const sourceIndex = path.join(__dirname, 'index.html');
  // Prefer packaged web assets, then dist_old/dist root index, then project root.
  const file = built || (fs.existsSync(distIndex) ? distIndex : sourceIndex);
  const st = fs.statSync(file);
  const key = `${file}:${st.mtimeMs}:${st.size}`;
  if (indexCache.key !== key) {
    const raw = fs.readFileSync(file, 'utf8');
    const build = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
    indexCache = { key, html: raw.split('__APP_BUILD__').join(build) };
  }
  // Inline application script gets a per-response nonce; CSP blocks inline
  // event handlers and injected script tags without the nonce.
  return indexCache.html.replace(/<script\b([^>]*)>/gi, (tag, attrs) => {
    return /\bnonce\s*=/.test(attrs) ? tag : `<script nonce="${nonce}"${attrs}>`;
  });
}
function sendAppIndex(res) {
  const nonce = crypto.randomBytes(18).toString('base64');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "media-src 'self' blob: https:",
    "font-src 'self' data: https:",
    "connect-src 'self' https://oauth2.googleapis.com",
    "frame-src https://accounts.google.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join('; '));
  res.setHeader('Cache-Control', 'no-store');
  res.type('html').send(renderIndex(nonce));
}

// ---------- tiny JSON "database" ----------
function loadDb() {
  let raw;
  try { raw = fs.readFileSync(ACCOUNTS_FILE, 'utf8'); }
  catch (err) {
    if (err.code === 'ENOENT') return { accounts: [], sessions: {}, states: {} };
    throw err;
  }
  const db = JSON.parse(raw);
  if (!db || typeof db !== 'object' || Array.isArray(db) ||
      (db.accounts !== undefined && !Array.isArray(db.accounts)) ||
      (db.sessions !== undefined && (!db.sessions || typeof db.sessions !== 'object' || Array.isArray(db.sessions))) ||
      (db.states !== undefined && (!db.states || typeof db.states !== 'object' || Array.isArray(db.states)))) {
    throw new Error('accounts.json has an invalid structure; refusing to reset account data.');
  }
  const normalized = { accounts: db.accounts ?? [], sessions: db.sessions ?? {}, states: db.states ?? {} };
  // Revoke sessions from older versions because their bearer tokens were
  // stored in plaintext in accounts.json. Users sign in once after upgrading.
  let revokedLegacySessions = false;
  for (const legacyToken of Object.keys(normalized.sessions)) {
    if (!/^[a-f0-9]{96}$/i.test(legacyToken)) continue;
    delete normalized.sessions[legacyToken];
    revokedLegacySessions = true;
  }
  if (revokedLegacySessions) writeJson(ACCOUNTS_FILE, normalized);
  return normalized;
}
function saveDb(db) {
  writeJson(ACCOUNTS_FILE, db);
}
function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), salt, 64).toString('hex');
}
function verifyPassword(password, salt, expectedHash) {
  if (typeof salt !== 'string' || typeof expectedHash !== 'string' || !/^[a-f0-9]{128}$/i.test(expectedHash)) return false;
  const actual = Buffer.from(hashPassword(String(password ?? ''), salt), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}
// Equal-cost dummy verification makes unknown usernames less distinguishable
// from wrong passwords by response timing.
const DUMMY_PASSWORD_SALT = crypto.randomBytes(16).toString('hex');
const DUMMY_PASSWORD_HASH = hashPassword(crypto.randomBytes(32).toString('hex'), DUMMY_PASSWORD_SALT);
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const sessionAccountId = value => typeof value === 'string' ? value : (value && typeof value.accountId === 'string' ? value.accountId : null);
function publicAccount(a) {
  return {
    id: a.id,
    username: a.username,
    discriminator: a.discriminator,
    avatar: a.avatar,
    avatarOutline: a.avatarOutline || 'none',
    strikeLevel: Number(a.strikeLevel || 0),
    appealSuccessPending: a.appealSuccessPending === true,
    // Account email addresses are private authentication data. Never include
    // them in API responses (including the owner profile).
    email: null,
    createdAt: a.createdAt,
    bio: a.bio || '',
    banner: a.banner || null,
    status: STATUSES.includes(a.status) ? a.status : 'online',
    customStatus: a.customStatus || '',
    hasPassword: !!a.passwordHash,
    isOwner: isOpenChatOwner(a),
    mustChangePassword: a.forcePasswordChange === true,
  };
}
function checkUsername(clean) {
  if (clean.length < 2 || clean.length > 32) return 'Username must be 2–32 characters.';
  if (!/^[a-zA-Z0-9_.-]+$/.test(clean)) return 'Username: letters, numbers, dots, dashes, underscores only.';
  return null;
}
function hashSessionToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}
function issueToken(db, accountId) {
  const token = crypto.randomBytes(48).toString('hex');
  // Store only a SHA-256 digest so a database disclosure does not reveal
  // reusable bearer credentials.
  db.sessions[hashSessionToken(token)] = { accountId, createdAt: Date.now() };
  return token;
}
function accountForToken(db, req) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token || !/^[a-f0-9]{96}$/i.test(token)) return null;
  const tokenKey = hashSessionToken(token);
  const session = db.sessions[tokenKey];
  const id = sessionAccountId(session);
  if (!id || typeof session !== 'object') return null;
  const account = db.accounts.find((a) => a.id === id) || null;
  if (session.revoked === 'banned' && !isOpenChatOwner(account) && !account?.circumventionRestored) return null;
  if (!Number.isFinite(session.createdAt) || session.createdAt > Date.now() + 5 * 60 * 1000 || Date.now() - session.createdAt > SESSION_TTL_MS) {
    delete db.sessions[tokenKey];
    saveDb(db);
    return null;
  }
  return account;
}

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  next();
});
const AVATAR_DIR = path.join(path.dirname(ACCOUNTS_FILE), 'avatars');
fs.mkdirSync(AVATAR_DIR, { recursive: true });
const ATTACHMENT_DIR = path.join(path.dirname(ACCOUNTS_FILE), 'attachments');
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024 * 1024;
fs.mkdirSync(ATTACHMENT_DIR, { recursive: true });
function validAttachment(value) {
  if (!value || typeof value !== 'object' || !/^[a-f0-9]{48}$/.test(String(value.id || ''))) return null;
  const id = String(value.id);
  if (!fs.existsSync(path.join(ATTACHMENT_DIR, id))) return null;
  return { id, name: String(value.name || 'attachment').slice(0, 240), size: Math.max(0, Number(value.size) || 0), type: String(value.type || 'application/octet-stream').slice(0, 120), url: `/api/attachments/${id}?name=${encodeURIComponent(String(value.name || 'attachment').slice(0, 240))}&type=${encodeURIComponent(String(value.type || 'application/octet-stream').slice(0, 120))}` };
}
// Stream attachment bytes directly to disk; never buffer multi-gigabyte uploads.
app.post('/api/attachments', (req, res, next) => {
  const me = chatUser(req, res); if (!me) return;
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > MAX_ATTACHMENT_BYTES) return res.status(413).json({ success: false, message: 'Files must be 5 GB or smaller.' });
  const name = path.basename(String(req.query.name || 'attachment')).replace(/[\r\n\0]/g, '_').slice(0, 240) || 'attachment';
  const id = crypto.randomBytes(24).toString('hex');
  const file = path.join(ATTACHMENT_DIR, id);
  const out = fs.createWriteStream(file, { flags: 'wx', mode: 0o600 });
  let size = 0, failed = false;
  req.on('data', chunk => {
    size += chunk.length;
    if (size > MAX_ATTACHMENT_BYTES && !failed) { failed = true; req.unpipe(out); out.end(); }
  });
  out.on('error', err => { if (!failed) next(err); });
  out.on('finish', () => {
    if (failed) { try { fs.unlinkSync(file); } catch {} return res.status(413).json({ success: false, message: 'Files must be 5 GB or smaller.' }); }
    const type = String(req.headers['content-type'] || 'application/octet-stream').slice(0, 120);
    res.json({ success: true, attachment: { id, name, size, type, url: `/api/attachments/${id}?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}` } });
  });
  req.pipe(out);
});
app.get('/api/attachments/:id', (req, res) => {
  if (!/^[a-f0-9]{48}$/.test(req.params.id)) return res.status(404).end();
  const file = path.join(ATTACHMENT_DIR, req.params.id);
  if (!fs.existsSync(file)) return res.status(404).end();
  const name = String(req.query.name || 'attachment').replace(/[\r\n"\\]/g, '_').slice(0, 240);
  const requestedType = String(req.query.type || 'application/octet-stream').slice(0, 120);
  const inline = /^(image\/(png|jpeg|gif|webp|avif|bmp)|video\/[a-z0-9.+-]+|audio\/[a-z0-9.+-]+)$/i.test(requestedType);
  res.setHeader('Content-Type', inline ? requestedType : 'application/octet-stream');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${name}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  fs.createReadStream(file).pipe(res);
});
// Image uploads are bounded separately; all other JSON bodies stay small.
app.use('/api/account/avatar', express.json({ limit: '700kb' }));
app.use('/api/server/config', express.json({ limit: '700kb' }));
app.use(express.json({ limit: '32kb', strict: true }));
app.use('/api', (req, res, next) => {
  if (/^\/auth\/(login|register|google|logout)$/.test(req.path) || /^\/appeals(?:\/|$)/.test(req.path)) return next();
  const banned = bannedSessionInfo(req);
  if (banned) return res.status(403).json({ success: false, banned: true, username: banned.username || '', reason: banned.banReason || 'This account no longer has access to OpenChat.', message: 'This OpenChat account has been banned.' });
  next();
});

// Small in-memory throttles protect authentication endpoints from online
// guessing and resource exhaustion. Cloudflare overwrites CF-Connecting-IP
// when requests arrive through the tunnel; the server binds only to loopback.
const rateBuckets = new Map();
function consumeRateLimit(key, max, windowMs) {
  const now = Date.now();
  let entry = rateBuckets.get(key);
  if (!entry || now >= entry.resetAt) entry = { count: 0, resetAt: now + windowMs };
  entry.count++;
  rateBuckets.set(key, entry);
  if (rateBuckets.size > 12000) {
    for (const [k, v] of rateBuckets) {
      if (now >= v.resetAt) rateBuckets.delete(k);
      if (rateBuckets.size <= 12000) break;
    }
    // Keep an absolute cap even during a burst of unique source IPs.
    while (rateBuckets.size > 12000) rateBuckets.delete(rateBuckets.keys().next().value);
  }
  return { allowed: entry.count <= max, retryAfter: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
}
function authRateLimit(kind) {
  return (req, res, next) => {
    const forwarded = String(req.headers['cf-connecting-ip'] || '').trim();
    const ip = (forwarded || req.socket.remoteAddress || 'unknown').slice(0, 80);
    const windowMs = 15 * 60 * 1000;
    // Keep abuse protection, but allow realistic email-code retries and
    // repeated signup testing without locking out a shared home IP.
    const ipLimit = consumeRateLimit(`auth:${kind}:ip:${ip}`, kind === 'register' ? 30 : 120, kind === 'register' ? 60 * 60 * 1000 : windowMs);
    const identity = String(req.body?.username || req.body?.email || 'unknown').trim().toLowerCase().slice(0, 80);
    const identityMax = kind === 'login' ? 30 : (kind === 'register' ? 15 : 60);
    const identityLimit = consumeRateLimit(`auth:${kind}:identity:${ip}:${identity}`, identityMax, windowMs);
    if (!ipLimit.allowed || !identityLimit.allowed) {
      const retry = Math.max(ipLimit.allowed ? 0 : ipLimit.retryAfter, identityLimit.allowed ? 0 : identityLimit.retryAfter);
      res.setHeader('Retry-After', String(retry));
      return res.status(429).json({ success: false, message: 'Too many attempts. Please try again later.' });
    }
    next();
  };
}
const loginRateLimit = authRateLimit('login');
const registerRateLimit = authRateLimit('register');
const googleRateLimit = authRateLimit('google');
const appealRateLimit = authRateLimit('appeal');
const emailVerificationChallenges = new Map();
const VERIFICATION_TTL_MS = 10 * 60 * 1000;
const verificationRateLimit = (req, res, next) => {
  const ip = String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || 'unknown').slice(0, 80);
  const rate = consumeRateLimit(`email-verification:${ip}`, 8, 15 * 60 * 1000);
  if (!rate.allowed) { res.setHeader('Retry-After', String(rate.retryAfter)); return res.status(429).json({ success:false, message:'Too many verification requests. Please try again later.' }); }
  next();
};
function validEmail(value) {
  return typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}
function maskEmail(email) {
  const [name, domain] = email.split('@');
  return `${name.slice(0, 1)}${'*'.repeat(Math.max(2, Math.min(8, name.length - 1)))}@${domain}`;
}
function sendVerificationEmail(email, code) {
  return new Promise((resolve, reject) => {
    if (!process.env.OPENCHAT_GMAIL_APP_PASSWORD) return reject(new Error('Verification email is not configured. Set OPENCHAT_GMAIL_APP_PASSWORD in .env.'));
    const bundledPython = path.join(__dirname, '.venv', 'Scripts', 'python.exe');
    const python = process.env.PYTHON || (process.platform === 'win32' && fs.existsSync(bundledPython) ? bundledPython : (process.platform === 'win32' ? 'python' : 'python3'));
    const script = path.join(__dirname, 'tools', 'send_verification_email.py');
    const child = spawn(python, [script], { env: { ...process.env, OPENCHAT_GMAIL_ADDRESS: VERIFICATION_SENDER_EMAIL, OPENCHAT_GMAIL_NAME: VERIFICATION_SENDER_NAME }, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
    let settled = false;
    const timeout = setTimeout(() => { child.kill(); if (!settled) { settled = true; reject(new Error('Verification email timed out.')); } }, 20000);
    child.on('error', () => { if (!settled) { settled = true; clearTimeout(timeout); reject(new Error('Email sender could not start.')); } });
    child.on('close', codeResult => { if (!settled) { settled = true; clearTimeout(timeout); codeResult === 0 ? resolve() : reject(new Error('Verification email could not be sent.')); } });
    child.stdin.end(JSON.stringify({ to: email, code }));
  });
}
async function createEmailChallenge(account, email, pendingAccount = null) {
  if (emailVerificationChallenges.size > 10000) {
    for (const [id, item] of emailVerificationChallenges) if (item.expiresAt <= Date.now()) emailVerificationChallenges.delete(id);
  }
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const id = crypto.randomBytes(24).toString('hex');
  const salt = crypto.randomBytes(16).toString('hex');
  emailVerificationChallenges.set(id, { accountId: account.id, email, pendingAccount, salt, digest: crypto.scryptSync(code, salt, 32).toString('hex'), attempts: 0, expiresAt: Date.now() + VERIFICATION_TTL_MS });
  try { await sendVerificationEmail(email, code); }
  catch (err) { emailVerificationChallenges.delete(id); throw err; }
  return { challengeId: id, maskedEmail: maskEmail(email) };
}
function signedInRateLimit(kind, max, windowMs) {
  return (req, res, next) => {
    const db = loadDb();
    const account = accountForToken(db, req);
    if (!account) return next(); // the route itself returns the 401
    const result = consumeRateLimit(`${kind}:${account.id}`, max, windowMs);
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfter));
      return res.status(429).json({ success: false, message: 'You are doing that too quickly. Please try again shortly.' });
    }
    next();
  };
}
const channelMessageRateLimit = signedInRateLimit('channel-message', 20, 60 * 1000);
const dmMessageRateLimit = signedInRateLimit('dm-message', 30, 60 * 1000);
const friendRequestRateLimit = signedInRateLimit('friend-request', 10, 60 * 60 * 1000);
const groupCreateRateLimit = signedInRateLimit('group-create', 10, 60 * 60 * 1000);
const avatarRateLimit = signedInRateLimit('avatar-upload', 8, 60 * 60 * 1000);
const passwordChangeRateLimit = signedInRateLimit('password-change', 5, 15 * 60 * 1000);
const accountDeleteRateLimit = signedInRateLimit('account-delete', 3, 60 * 60 * 1000);
const serverConfigRateLimit = signedInRateLimit('server-config', 12, 60 * 60 * 1000);
const messageReportRateLimit = signedInRateLimit('message-report', 10, 60 * 60 * 1000);
const profileUpdateRateLimit = signedInRateLimit('profile-update', 30, 60 * 60 * 1000);
const groupUpdateRateLimit = signedInRateLimit('group-update', 40, 60 * 60 * 1000);
const musicRateLimit = (req, res, next) => {
  const ip = String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || 'unknown').slice(0, 80);
  const result = consumeRateLimit(`music:${ip}`, 6, 60 * 1000);
  if (!result.allowed) {
    res.setHeader('Retry-After', String(result.retryAfter));
    return res.status(429).json({ success: false, message: 'Music requests are temporarily rate limited.' });
  }
  next();
};

// ---------- API ----------
app.get('/api/health', (_req, res) => res.json({ ok: true }));

// The rich OpenChat frontend asks for this on load and for the emoji picker.
app.get('/api/status', (_req, res) => res.json({ success: true, suspended: false }));

app.get('/api/emoji-data', (_req, res) => {
  const file = webFile('emoji.json');
  if (!file) return res.status(404).json({ success: false, message: 'Emoji data is not installed.' });
  res.sendFile(file);
});

// ---------- music streaming via yt-dlp ----------
const MUSIC_TRACK = 'https://youtu.be/9suR53954uM';
const MUSIC_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6h
const musicCache = { url: null, direct: null, fetchedAt: 0 };

function isYoutubeUrl(u) {
  if (typeof u !== 'string' || u.length > 2048) return false;
  try {
    const parsed = new URL(u);
    return parsed.protocol === 'https:' &&
      ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'].includes(parsed.hostname.toLowerCase()) &&
      !parsed.username && !parsed.password;
  } catch { return false; }
}

app.get('/api/music/stream', musicRateLimit, (req, res) => {
  const track = String(req.query.track || MUSIC_TRACK);
  if (!isYoutubeUrl(track)) {
    return res.status(400).json({ success: false, message: 'Only YouTube URLs allowed.' });
  }

  const now = Date.now();
  if (musicCache.direct && musicCache.url === track && now - musicCache.fetchedAt < MUSIC_CACHE_TTL_MS) {
    return res.json({ success: true, url: musicCache.direct, cached: true });
  }

  execFile(
    'yt-dlp',
    ['--ignore-config', '--no-playlist', '-f', 'bestaudio/best', '--get-url', track],
    { timeout: 20000, maxBuffer: 1024 * 1024 },
    (err, stdout, stderr) => {
      if (err) {
        return res.status(502).json({
          success: false,
          message: 'Music stream could not be loaded.',
        });
      }
      const direct = stdout.trim().split(/\r?\n/).filter(Boolean).pop();
      let directUrl;
      try { directUrl = new URL(direct); } catch { return res.status(502).json({ success: false, message: 'Music provider returned an invalid stream URL.' }); }
      if (directUrl.protocol !== 'https:' || !directUrl.hostname.toLowerCase().endsWith('.googlevideo.com'))
        return res.status(502).json({ success: false, message: 'Music provider returned an unexpected stream URL.' });
      musicCache.url = track;
      musicCache.direct = directUrl.toString();
      musicCache.fetchedAt = now;
      res.json({ success: true, url: musicCache.direct });
    });
});

app.post('/api/auth/register', registerRateLimit, async (req, res) => {
  if (process.env.ALLOW_PUBLIC_REGISTRATION === 'false') return res.status(403).json({ success: false, message: 'Public registration is disabled.' });
  if (!process.env.OPENCHAT_GMAIL_APP_PASSWORD) return res.status(503).json({ success:false, message:'Email verification is not configured on this server yet.' });
  const { username, password } = req.body ?? {};
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!validEmail(email)) return res.status(400).json({ success:false, message:'Enter a valid email address.' });
  const clean = String(username ?? '').trim();
  const nameErr = checkUsername(clean);
  if (nameErr) return res.status(400).json({ success: false, message: nameErr });
  if (clean.toLowerCase() === OPENCHAT_OWNER_USERNAME)
    return res.status(403).json({ success: false, message: 'MrTristin is reserved for the provisioned OpenChat owner account.' });
  if (typeof password !== 'string' || password.length < 12 || password.length > 128)
    return res.status(400).json({ success: false, message: 'Password must be 12–128 characters.' });

  const archived = loadArchive();
  const archivedNameMatch = archived.accounts.find(a => String(a.username || '').toLowerCase() === clean.toLowerCase());
  if (archivedNameMatch)
    return res.status(403).json({ success: false, banned: true, username: clean, reason: archivedNameMatch.banReason || 'This account no longer has access to OpenChat.', message: 'That username belongs to a banned OpenChat account.' });
  if (archived.blockedUsernames.some(n => n.toLowerCase() === clean.toLowerCase()))
    return res.status(403).json({ success: false, message: 'That username is blocked by the OpenChat owner.' });
  const passwordFingerprint = fingerprintBlockedPassword(password);
  if (archived.accounts.some(a => a.passwordHash && a.salt && verifyPassword(password, a.salt, a.passwordHash)) || archived.blockedPasswordHashes.includes(passwordFingerprint))
    return res.status(403).json({ success: false, message: 'That password is blocked from OpenChat registration.' });

  const db = loadDb();
  if (db.accounts.some((a) => a.username.toLowerCase() === clean.toLowerCase()))
    return res.status(409).json({ success: false, message: 'That username is already taken.' });
  if (db.accounts.some(a => String(a.email || '').toLowerCase() === email))
    return res.status(409).json({ success:false, message:'That email is already linked to an OpenChat account.' });

  const salt = crypto.randomBytes(16).toString('hex');
  const account = {
    id: `acct-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    username: clean,
    discriminator: String(Math.floor(1000 + Math.random() * 9000)),
    avatar: DEFAULT_AVATAR,
    salt,
    passwordHash: hashPassword(password, salt),
    email,
    emailVerified: false,
    createdAt: Date.now(),
    deviceIds: requestDeviceId(req) ? [requestDeviceId(req)] : [],
  };
  const circumvention = circumventionMatch(clean, requestDeviceId(req), archived);
  if (circumvention) {
    const reason = circumvention.kind === 'device' ? 'Registration attempted from a device previously used by a banned account.' : `Username closely matches banned account ${circumvention.account.username}.`;
    archiveNewAccount(account, reason, circumvention.account || null);
    return res.status(403).json({ success: false, banned: true, username: clean, reason, message: 'This account was banned for ban circumvention.' });
  }
  try {
    // Keep registrations pending in memory until the email code is confirmed.
    // An unverified signup must not become a usable account in accounts.json.
    const challenge = await createEmailChallenge(account, email, account);
    res.json({ success:true, verificationRequired:true, ...challenge });
  } catch {
    console.error('OpenChat verification email delivery failed during registration.');
    return res.status(503).json({ success:false, message:'Could not send a verification email. Check the server email configuration and try again.' });
  }
});

app.post('/api/auth/login', loginRateLimit, async (req, res) => {
  const { username, password } = req.body ?? {};
  const email = String(req.body?.email || '').trim().toLowerCase();
  const clean = String(username ?? '').trim();
  if (!clean || clean.length > 32 || typeof password !== 'string' || password.length > 1024)
    return res.status(401).json({ success: false, message: 'Invalid username or password.' });
  const archived = loadArchive();
  const db = loadDb();
  const account = db.accounts.find((a) => String(a.username || '').toLowerCase() === clean.toLowerCase());
  const emailVerificationExempt = account?.emailVerificationExempt === true;
  if (!emailVerificationExempt && !process.env.OPENCHAT_GMAIL_APP_PASSWORD)
    return res.status(503).json({ success:false, message:'Email verification is not configured on this server yet.' });
  if (!emailVerificationExempt && !validEmail(email))
    return res.status(400).json({ success:false, message:'Enter a valid email address.' });
  const archivedAccount = archived.accounts.find(a => String(a.username || '').toLowerCase() === clean.toLowerCase());
  if (archivedAccount && !isOpenChatOwner(account))
    return res.status(403).json({ success: false, banned: true, username: clean, reason: archivedAccount.banReason || 'This account no longer has access to OpenChat.', message: 'This OpenChat account has been banned.' });
  const salt = account?.salt || DUMMY_PASSWORD_SALT;
  const hash = account?.passwordHash || DUMMY_PASSWORD_HASH;
  const passwordMatches = verifyPassword(password, salt, hash);
  if (!account || !account.passwordHash || !passwordMatches)
    return res.status(401).json({ success: false, message: 'Invalid username or password.' });
  const deviceBan = enforceDeviceBan(db, account, req);
  if (deviceBan) return res.status(403).json({ success: false, ...deviceBan });
  if (!emailVerificationExempt && account.email && String(account.email).toLowerCase() !== email)
    return res.status(401).json({ success:false, message:'That email does not match this account.' });
  if (emailVerificationExempt) {
    const token = issueToken(db, account.id);
    saveDb(db);
    return res.json({ success:true, token, user:publicAccount(account), forcePasswordChange:account.forcePasswordChange === true, emailVerificationSkipped:true });
  }
  try {
    const challenge = await createEmailChallenge(account, email);
    res.json({ success:true, verificationRequired:true, ...challenge });
  } catch {
    console.error('OpenChat verification email delivery failed during sign-in.');
    return res.status(503).json({ success:false, message:'Could not send a verification email. Check the server email configuration and try again.' });
  }
});

app.post('/api/auth/verify-code', verificationRateLimit, (req, res) => {
  const { challengeId } = req.body || {};
  const code = String(req.body?.code || '').trim();
  const challenge = emailVerificationChallenges.get(String(challengeId || ''));
  if (!challenge || challenge.expiresAt <= Date.now()) {
    if (challengeId) emailVerificationChallenges.delete(String(challengeId));
    return res.status(400).json({ success:false, message:'That code expired. Sign in again to get a new code.' });
  }
  if (!/^\d{6}$/.test(code) || challenge.attempts >= 5)
    return res.status(400).json({ success:false, message:'Invalid verification code. Request a new code if needed.' });
  challenge.attempts++;
  const actual = crypto.scryptSync(code, challenge.salt, 32);
  const expected = Buffer.from(challenge.digest, 'hex');
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected))
    return res.status(400).json({ success:false, message:'Invalid verification code.' });
  emailVerificationChallenges.delete(String(challengeId));
  const db = loadDb();
  let account = challenge.pendingAccount || db.accounts.find(a => a.id === challenge.accountId);
  if (!account) return res.status(401).json({ success:false, message:'Account no longer exists.' });
  if (challenge.pendingAccount && db.accounts.some(a => String(a.username || '').toLowerCase() === String(account.username || '').toLowerCase() || String(a.email || '').toLowerCase() === String(challenge.email).toLowerCase()))
    return res.status(409).json({ success:false, message:'That username or email was just claimed. Start sign-up again.' });
  const archived = loadArchive();
  if (!isOpenChatOwner(account) && archived.accounts.some(a => a.id === account.id || String(a.username || '').toLowerCase() === String(account.username || '').toLowerCase()))
    return res.status(403).json({ success:false, banned:true, username:account.username, reason:archived.accounts.find(a => a.id === account.id)?.banReason || 'This account no longer has access to OpenChat.', message:'This OpenChat account has been banned.' });
  const deviceBan = enforceDeviceBan(db, account, req);
  if (deviceBan) return res.status(403).json({ success:false, ...deviceBan });
  account.email = challenge.email;
  account.emailVerified = true;
  if (challenge.pendingAccount) db.accounts.push(account);
  const token = issueToken(db, account.id);
  saveDb(db);
  res.json({ success:true, token, user:publicAccount(account) });
});

app.post('/api/auth/resend-code', verificationRateLimit, async (req, res) => {
  const id = String(req.body?.challengeId || '');
  const oldChallenge = emailVerificationChallenges.get(id);
  if (!oldChallenge || oldChallenge.expiresAt <= Date.now()) {
    emailVerificationChallenges.delete(id);
    return res.status(400).json({ success:false, message:'That verification request expired. Sign in again.' });
  }
  const db = loadDb();
  const account = oldChallenge.pendingAccount || db.accounts.find(a => a.id === oldChallenge.accountId);
  if (!account) return res.status(401).json({ success:false, message:'Account no longer exists.' });
  try {
    const challenge = await createEmailChallenge(account, oldChallenge.email);
    emailVerificationChallenges.delete(id);
    res.json({ success:true, ...challenge });
  } catch {
    console.error('OpenChat verification email resend failed.');
    res.status(503).json({ success:false, message:'Could not send a verification email. Try again later.' });
  }
});

app.post('/api/auth/google', googleRateLimit, async (req, res) => {
  const { credential } = req.body ?? {};
  if (typeof credential !== 'string' || !credential || credential.length > 12000)
    return res.status(400).json({ success: false, message: 'Invalid Google credential.' });

  // Verify the ID token with Google
  let payload;
  try {
    const r = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`,
      { signal: AbortSignal.timeout(7000) }
    );
    if (!r.ok) throw new Error('tokeninfo failed');
    payload = await r.json();
  } catch {
    return res.status(401).json({ success: false, message: 'Could not verify Google token.' });
  }
  const validIssuer = payload.iss === 'accounts.google.com' || payload.iss === 'https://accounts.google.com';
  const verifiedEmail = payload.email_verified === true || payload.email_verified === 'true';
  const validExpiry = Number(payload.exp) > Math.floor(Date.now() / 1000);
  if (payload.aud !== GOOGLE_CLIENT_ID || (payload.azp !== undefined && payload.azp !== GOOGLE_CLIENT_ID) || !validIssuer || !payload.sub || !validExpiry || !verifiedEmail)
    return res.status(401).json({ success: false, message: 'Google sign-in could not be verified.' });

  const db = loadDb();
  const archived = loadArchive();
  let account = db.accounts.find((a) => a.googleSub === payload.sub);
  const isNewAccount = !account;
  const archivedGoogleAccount = archived.accounts.find(a => a.googleSub === payload.sub);
  if (archivedGoogleAccount && !isOpenChatOwner(account))
    return res.status(403).json({ success: false, banned: true, username: archivedGoogleAccount.username || '', reason: archivedGoogleAccount.banReason || 'This account no longer has access to OpenChat.', message: 'This OpenChat account is banned. Use “Appeal a ban” to ask the owner for review.' });
  if (!account && process.env.ALLOW_PUBLIC_REGISTRATION === 'false')
    return res.status(403).json({ success: false, message: 'Public registration is disabled.' });
  if (!account) {
    const base =
      (payload.name || payload.email?.split('@')[0] || 'user')
        .replace(/[^a-zA-Z0-9_.-]/g, '')
        .slice(0, 24) || 'user';
    let username = base;
    let n = 1;
    while (username.toLowerCase() === OPENCHAT_OWNER_USERNAME || db.accounts.some((a) => a.username.toLowerCase() === username.toLowerCase()) || archived.accounts.some(a => String(a.username || '').toLowerCase() === username.toLowerCase()) || archived.blockedUsernames.some(n => n.toLowerCase() === username.toLowerCase())) {
      username = `${base}${n++}`;
    }
    account = {
      id: `google-${payload.sub}`,
      username,
      discriminator: String(Math.floor(1000 + Math.random() * 9000)),
      avatar: (typeof payload.picture === 'string' && /^https:\/\/(?:lh3\.googleusercontent\.com|googleusercontent\.com)\//i.test(payload.picture)) ? payload.picture : DEFAULT_AVATAR,
      email: payload.email,
      googleSub: payload.sub,
      passwordHash: null,
      createdAt: Date.now(),
      deviceIds: requestDeviceId(req) ? [requestDeviceId(req)] : [],
    };
    const circumvention = circumventionMatch(username, requestDeviceId(req), archived);
    if (circumvention) {
      const reason = circumvention.kind === 'device' ? 'Google registration attempted from a device previously used by a banned account.' : `Username closely matches banned account ${circumvention.account.username}.`;
      archiveNewAccount(account, reason, circumvention.account || null);
      return res.status(403).json({ success: false, banned: true, username, reason, message: 'This account was banned for ban circumvention.' });
    }
  }
  const deviceBan = enforceDeviceBan(db, account, req);
  if (deviceBan) return res.status(403).json({ success: false, ...deviceBan });
  try {
    const challenge = await createEmailChallenge(account, String(account.email || payload.email).trim().toLowerCase(), isNewAccount ? account : null);
    if (!isNewAccount) saveDb(db);
    res.json({ success:true, verificationRequired:true, ...challenge });
  } catch {
    console.error('OpenChat verification email delivery failed during Google sign-in.');
    return res.status(503).json({ success:false, message:'Could not send a verification email. Check the server email configuration and try again.' });
  }
});

app.get('/api/auth/me', (req, res) => {
  const db = loadDb();
  const account = accountForToken(db, req);
  if (!account) return res.status(401).json({ success: false, message: 'Not signed in.' });
  const devicesBefore = JSON.stringify(account.deviceIds || []);
  const deviceBan = enforceDeviceBan(db, account, req);
  if (deviceBan) return res.status(403).json({ success: false, ...deviceBan });
  if (JSON.stringify(account.deviceIds || []) !== devicesBefore) saveDb(db);
  res.json({ success: true, user: publicAccount(account) });
});

app.post('/api/auth/logout', (req, res) => {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (token) {
    const db = loadDb();
    const key = /^[a-f0-9]{96}$/i.test(token) ? hashSessionToken(token) : null;
    if ((key && db.sessions[key]) || db.sessions[token]) {
      if (key) delete db.sessions[key];
      delete db.sessions[token]; // also handles a not-yet-migrated legacy entry
      saveDb(db);
    }
  }
  res.json({ success: true });
});

// ---------- app state sync (servers/channels/messages/friends) ----------
app.get('/api/state', (req, res) => {
  const db = loadDb();
  const account = accountForToken(db, req);
  if (!account) return res.status(401).json({ success: false, message: 'Not signed in.' });
  res.json({ success: true, state: db.states[account.id] ?? null });
});

app.put('/api/state', (req, res) => {
  const db = loadDb();
  const account = accountForToken(db, req);
  if (!account) return res.status(401).json({ success: false, message: 'Not signed in.' });
  const state = req.body?.state;
  if (state == null || typeof state !== 'object' || Array.isArray(state))
    return res.status(400).json({ success: false, message: 'Body must be { state: object }.' });
  // Keep the blob reasonable: 2 MB cap
  const size = JSON.stringify(state).length;
  if (size > 2 * 1024 * 1024)
    return res.status(413).json({ success: false, message: 'State too large (max 2 MB).' });
  db.states[account.id] = state;
  saveDb(db);
  res.json({ success: true, savedAt: Date.now() });
});

// ---------- shared chat (Discord-style) ----------
const CHAT_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'chat.json');
const DEFAULT_CHAT = {
  channels: [
    { id: 'general', name: 'general', cat: 'Text Channels' },
    { id: 'announcements', name: 'announcements', cat: 'Text Channels' },
    { id: 'memes', name: 'memes', cat: 'Text Channels' },
    { id: 'bot-messages', name: 'bot-messages', cat: 'Text Channels' },
    { id: 'off-topic', name: 'off-topic', cat: 'Not So Text Channels' },
  ],
  messages: {},
};
function loadChat() {
  let raw;
  try { raw = fs.readFileSync(CHAT_FILE, 'utf8'); }
  catch (err) { if (err.code === 'ENOENT') return structuredClone(DEFAULT_CHAT); throw err; }
  const chat = JSON.parse(raw);
  if (!chat || typeof chat !== 'object' || !Array.isArray(chat.channels) || !chat.messages || typeof chat.messages !== 'object' || Array.isArray(chat.messages))
    throw new Error('chat.json has an invalid structure; refusing to reset chat history.');
  return chat;
}
function saveChat(c) { writeJson(CHAT_FILE, c); }
const SERVER_CONFIG_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'server-config.json');
const DEFAULT_SERVER_CONFIG = { name: 'OpenChat', description: 'Friends and servers, simply.', welcomeMessage: 'Welcome to the OpenChat community.', icon: null };
function loadServerConfig() {
  const stored = readJson(SERVER_CONFIG_FILE, {});
  return { ...DEFAULT_SERVER_CONFIG, ...(stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {}) };
}
function publicServerConfig(config = loadServerConfig()) {
  return { name: config.name, description: config.description, welcomeMessage: config.welcomeMessage, icon: config.icon || null };
}
function saveServerConfig(config) { writeJson(SERVER_CONFIG_FILE, config); }

// Limit raster dimensions as well as compressed byte size. Tiny compressed
// files can otherwise declare enormous dimensions and exhaust browser memory.
const JPEG_SOF_MARKERS = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
function imageDimensions(format, buf) {
  if (format === 'png' && buf.length >= 24 && buf.toString('ascii', 12, 16) === 'IHDR') {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (format === 'gif' && buf.length >= 10) {
    return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  }
  if (format === 'jpeg' && buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 4 <= buf.length) {
      if (buf[offset] !== 0xff) { offset++; continue; }
      while (buf[offset] === 0xff) offset++;
      const marker = buf[offset++];
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > buf.length) break;
      const segmentLength = buf.readUInt16BE(offset);
      if (segmentLength < 2 || offset + segmentLength > buf.length) break;
      if (JPEG_SOF_MARKERS.has(marker) && segmentLength >= 7) {
        return { height: buf.readUInt16BE(offset + 3), width: buf.readUInt16BE(offset + 5) };
      }
      offset += segmentLength;
    }
    return null;
  }
  if (format === 'webp' && buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const kind = buf.toString('ascii', 12, 16);
    if (kind === 'VP8X') {
      return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
    }
    if (kind === 'VP8L' && buf.length >= 25 && buf[20] === 0x2f) {
      const b1 = buf[21], b2 = buf[22], b3 = buf[23], b4 = buf[24];
      return { width: 1 + (((b2 & 0x3f) << 8) | b1), height: 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6)) };
    }
    if (kind === 'VP8 ' && buf.length >= 30 && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
      return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    }
  }
  return null;
}
function isSafeImageBuffer(format, buf) {
  const dimensions = imageDimensions(format, buf);
  return !!dimensions && dimensions.width > 0 && dimensions.height > 0 &&
    dimensions.width <= 4096 && dimensions.height <= 4096 &&
    dimensions.width * dimensions.height <= 16_777_216;
}
const GROUPS_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'user-groups.json');
const lastSeen = new Map();
function presence(a) {
  const live = Date.now() - (lastSeen.get(a.id) ?? 0) < 30000;
  const st = STATUSES.includes(a.status) ? a.status : 'online';
  return !live || st === 'invisible' ? 'offline' : st;
}
function cardOf(a) {
  const status = presence(a);
  return {
    id: a.id, username: a.username, discriminator: a.discriminator, avatar: a.avatar,
    avatarOutline: a.avatarOutline || 'none',
    banner: a.banner || null, bio: a.bio || '', customStatus: a.customStatus || '',
    createdAt: a.createdAt, status, online: status !== 'offline', isOwner: isOpenChatOwner(a),
  };
}
function chatUser(req, res) {
  const db = loadDb();
  const a = accountForToken(db, req);
  if (!a) {
    const banned = bannedSessionInfo(req);
    if (banned) res.status(403).json({ success: false, banned: true, username: banned.username || '', reason: banned.banReason || 'This account no longer has access to OpenChat.', message: 'This OpenChat account has been banned.' });
    else res.status(401).json({ success: false, message: 'Not signed in.' });
    return null;
  }
  if (a.forcePasswordChange === true) {
    res.status(403).json({ success:false, passwordChangeRequired:true, message:'Set a new password before using OpenChat.' });
    return null;
  }
  const devicesBefore = JSON.stringify(a.deviceIds || []);
  const deviceBan = enforceDeviceBan(db, a, req);
  if (deviceBan) { res.status(403).json({ success: false, ...deviceBan }); return null; }
  if (JSON.stringify(a.deviceIds || []) !== devicesBefore) saveDb(db);
  lastSeen.set(a.id, Date.now());
  return a;
}
function activeChatRestriction(account, kind) {
  const now = Date.now();
  const allChatUntil = Number(account.chatMutedUntil || 0);
  const allChatAndDmUntil = Number(account.dmMutedUntil || 0);
  const until = kind === 'dm' ? allChatAndDmUntil : Math.max(allChatUntil, allChatAndDmUntil);
  if (until <= now) return null;
  return { status: 403, success: false, restricted: true, until, message: kind === 'dm'
    ? `Direct messages and chat are restricted until ${new Date(until).toLocaleString()}.`
    : `OpenChat server chat is restricted until ${new Date(until).toLocaleString()}.` };
}

app.post('/api/account/appeal-notice/ack', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  if (ctx.account.appealSuccessPending) { ctx.account.appealSuccessPending = false; saveDb(ctx.db); }
  res.json({ success: true });
});
app.get('/api/server/config', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  res.json({ success: true, server: publicServerConfig(), isOwner: isOpenChatOwner(me) });
});
app.patch('/api/server/config', serverConfigRateLimit, (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  if (!isOpenChatOwner(me)) return res.status(403).json({ success: false, message: 'Only MrTristin can manage the OpenChat server.' });
  const current = loadServerConfig(), b = req.body ?? {};
  if (b.name !== undefined) {
    const name = String(b.name).trim().slice(0, 48);
    if (!name) return res.status(400).json({ success: false, message: 'Server name cannot be empty.' });
    current.name = name;
  }
  if (b.description !== undefined) current.description = String(b.description).trim().slice(0, 240);
  if (b.welcomeMessage !== undefined) current.welcomeMessage = String(b.welcomeMessage).trim().slice(0, 300);
  if (b.icon !== undefined) {
    if (b.icon === null || b.icon === '') current.icon = null;
    else {
      const match = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(String(b.icon));
      if (!match) return res.status(400).json({ success: false, message: 'Server icon must be PNG, JPEG, WebP or GIF.' });
      const bytes = Buffer.from(match[2], 'base64');
      if (bytes.length > 512 * 1024) return res.status(413).json({ success: false, message: 'Server icon must be 512 KB or smaller.' });
      const head = bytes.subarray(0, 12);
      const validSignature = (match[1] === 'png' && head[0] === 0x89 && head.toString('latin1', 1, 4) === 'PNG') ||
        (match[1] === 'jpeg' && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) ||
        (match[1] === 'webp' && head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') ||
        (match[1] === 'gif' && ['GIF87a', 'GIF89a'].includes(head.toString('ascii', 0, 6)));
      if (!validSignature || !isSafeImageBuffer(match[1], bytes)) return res.status(400).json({ success: false, message: 'That image is invalid or its dimensions are too large (maximum 4096 × 4096).' });
      current.icon = String(b.icon);
    }
  }
  saveServerConfig(current);
  res.json({ success: true, server: publicServerConfig(current), isOwner: true });
});
app.get('/api/chat/channels', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  res.json({ success: true, channels: loadChat().channels, isOwner: isOpenChatOwner(me) });
});
app.post('/api/chat/channels', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  if (!isOpenChatOwner(me)) return res.status(403).json({ success: false, message: 'Only MrTristin can add OpenChat channels.' });
  const name = String(req.body?.name ?? '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32);
  const cat = String(req.body?.cat ?? 'Text Channels').trim().slice(0, 40) || 'Text Channels';
  if (!name) return res.status(400).json({ success: false, message: 'Invalid channel name.' });
  const chat = loadChat();
  if (chat.channels.some((c) => c.id === name)) return res.status(409).json({ success: false, message: 'Channel exists.' });
  chat.channels.push({ id: name, name, cat });
  saveChat(chat);
  res.json({ success: true, id: name, channels: chat.channels });
});
app.patch('/api/chat/channels/:id', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  if (!isOpenChatOwner(me)) return res.status(403).json({ success: false, message: 'Only MrTristin can edit OpenChat channels.' });
  const chat = loadChat(), channel = chat.channels.find((c) => c.id === req.params.id);
  if (!channel) return res.status(404).json({ success: false, message: 'Channel not found.' });
  if (req.body?.name !== undefined) {
    const name = String(req.body.name).trim().slice(0, 32);
    if (!name) return res.status(400).json({ success: false, message: 'Channel name cannot be empty.' });
    channel.name = name;
  }
  if (req.body?.cat !== undefined) channel.cat = String(req.body.cat).trim().slice(0, 40) || 'Text Channels';
  saveChat(chat);
  res.json({ success: true, channels: chat.channels, channel });
});
app.delete('/api/chat/channels/:id', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  if (!isOpenChatOwner(me)) return res.status(403).json({ success: false, message: 'Only MrTristin can remove OpenChat channels.' });
  const chat = loadChat(), index = chat.channels.findIndex((c) => c.id === req.params.id);
  if (index < 0) return res.status(404).json({ success: false, message: 'Channel not found.' });
  if (chat.channels.length <= 1) return res.status(400).json({ success: false, message: 'OpenChat must keep at least one channel.' });
  const [removed] = chat.channels.splice(index, 1);
  delete chat.messages[removed.id];
  saveChat(chat);
  res.json({ success: true, channels: chat.channels });
});
app.get('/api/chat/messages', (req, res) => {
  if (!chatUser(req, res)) return;
  const channel = String(req.query.channel || '');
  const chat = loadChat();
  if (!chat.channels.some(c => c.id === channel)) return res.status(404).json({ success: false, message: 'Channel not found.' });
  const list = Array.isArray(chat.messages[channel]) ? chat.messages[channel] : [];
  res.json({ success: true, messages: list.slice(-100) });
});
app.post('/api/chat/messages', channelMessageRateLimit, (req, res) => {
  const a = chatUser(req, res); if (!a) return;
  const restriction = activeChatRestriction(a, 'channel'); if (restriction) return res.status(restriction.status).json(restriction);
  const channel = String(req.body?.channel ?? '');
  const content = String(req.body?.content ?? '').trim().slice(0, 2000);
  const attachment = validAttachment(req.body?.attachment);
  const chat = loadChat();
  if ((!content && !attachment) || !chat.channels.some((c) => c.id === channel))
    return res.status(400).json({ success: false, message: 'Bad message.' });
  const list = (chat.messages[channel] ??= []);
  const replyTarget = req.body?.replyToId ? list.find((m) => m.id === String(req.body.replyToId)) : null;
  const ts = Math.max(Date.now(), (list.at(-1)?.ts ?? 0) + 1);
  list.push({ id: `${ts}-${crypto.randomBytes(3).toString('hex')}`, ts, content,
    author: { id: a.id, username: a.username, discriminator: a.discriminator },
    replyTo: replyTarget ? { id: replyTarget.id, username: replyTarget.author?.username || 'Unknown', content: String(replyTarget.content || '').slice(0, 180) } : null,
    attachment, reactions: {}, pinned: false, editedAt: null });
  if (list.length > 500) list.splice(0, list.length - 500);
  saveChat(chat);
  notifyChannelMessage(a, channel, content);
  res.json({ success: true });
});
app.patch('/api/chat/messages/:id', (req, res) => {
  const a = chatUser(req, res); if (!a) return;
  const channel = String(req.query.channel ?? '');
  const chat = loadChat();
  if (!chat.channels.some(c => c.id === channel)) return res.status(404).json({ success: false, message: 'Channel not found.' });
  const list = Array.isArray(chat.messages[channel]) ? chat.messages[channel] : [];
  const message = list.find((m) => m.id === req.params.id);
  if (!message) return res.status(404).json({ success: false, message: 'Message not found.' });
  const b = req.body ?? {};
  if (b.content !== undefined) {
    if (message.author.id !== a.id) return res.status(403).json({ success: false, message: 'You can only edit your own messages.' });
    const content = String(b.content).trim().slice(0, 2000);
    if (!content) return res.status(400).json({ success: false, message: 'Message cannot be empty.' });
    message.content = content; message.editedAt = Date.now();
  }
  if (typeof b.pinned === 'boolean') {
    if (message.author?.id !== a.id && !isOpenChatOwner(a)) return res.status(403).json({ success: false, message: 'You can only pin your own messages.' });
    message.pinned = b.pinned;
  }
  if (typeof b.reaction === 'string') {
    if (!ALLOWED_REACTIONS.has(b.reaction)) return res.status(400).json({ success: false, message: 'Unsupported reaction.' });
    message.reactions ??= {};
    const users = Array.isArray(message.reactions[b.reaction]) ? message.reactions[b.reaction] : [];
    message.reactions[b.reaction] = users.includes(a.id) ? users.filter((id) => id !== a.id) : [...users, a.id];
    if (!message.reactions[b.reaction].length) delete message.reactions[b.reaction];
  }
  saveChat(chat);
  res.json({ success: true, message });
});
app.delete('/api/chat/messages/:id', (req, res) => {
  const a = chatUser(req, res); if (!a) return;
  const chat = loadChat();
  const list = chat.messages[String(req.query.channel)] ?? [];
  const i = list.findIndex((m) => m.id === req.params.id && m.author.id === a.id);
  if (i < 0) return res.status(404).json({ success: false, message: 'Not found.' });
  list.splice(i, 1);
  saveChat(chat);
  res.json({ success: true });
});
app.get('/api/chat/members', (req, res) => {
  if (!chatUser(req, res)) return;
  const members = loadDb().accounts
    .map(cardOf)
    .sort((x, y) => x.username.localeCompare(y.username));
  res.json({ success: true, members });
});

// ---------- friends + direct messages ----------
const FRIENDS_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'friends.json');
const DM_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'dm.json');
const NOTIFICATIONS_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'notifications.json');
const SAVED_MESSAGES_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'saved-messages.json');
const MESSAGE_REPORTS_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'message-reports.json');
const ALLOWED_REACTIONS = new Set(['👍', '❤️', '😂', '🎉', '👀', '🔥']);
function readJson(file, fallback) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); }
  catch (err) { if (err.code === 'ENOENT') return fallback; throw err; }
  return JSON.parse(raw);
}
function writeJson(file, value) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const temp = path.join(dir, `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  try {
    fs.writeFileSync(temp, JSON.stringify(value, null, 2), { mode: 0o600, flag: 'wx' });
    fs.renameSync(temp, file);
    try { fs.chmodSync(file, 0o600); } catch {}
  } finally {
    try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch {}
  }
}

const BLOCKLIST_KEY_FILE = path.join(path.dirname(ACCOUNTS_FILE), '.credential-blocklist.key');
function blocklistKey() {
  try { return fs.readFileSync(BLOCKLIST_KEY_FILE); }
  catch (err) {
    if (err.code !== 'ENOENT') throw err;
    const key = crypto.randomBytes(32);
    try { fs.writeFileSync(BLOCKLIST_KEY_FILE, key, { mode: 0o600, flag: 'wx' }); }
    catch (writeErr) { if (writeErr.code !== 'EEXIST') throw writeErr; return fs.readFileSync(BLOCKLIST_KEY_FILE); }
    return key;
  }
}
function fingerprintBlockedPassword(password) {
  return crypto.createHmac('sha256', blocklistKey()).update(String(password)).digest('hex');
}
function loadArchive() {
  const value = readJson(ARCHIVE_FILE, {});
  if (Array.isArray(value)) return { accounts: value, appeals: [], blockedUsernames: [], blockedPasswordHashes: [] };
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('accounts_archive.json has an invalid structure.');
  return {
    accounts: Array.isArray(value.accounts) ? value.accounts : [],
    appeals: Array.isArray(value.appeals) ? value.appeals : [],
    blockedUsernames: Array.isArray(value.blockedUsernames) ? value.blockedUsernames.filter(x => typeof x === 'string') : [],
    blockedPasswordHashes: Array.isArray(value.blockedPasswordHashes) ? value.blockedPasswordHashes.filter(x => typeof x === 'string') : [],
  };
}
function requestDeviceId(req) {
  const id = String(req.headers['x-openchat-device-id'] || '').trim();
  return /^[A-Za-z0-9_-]{16,80}$/.test(id) ? id : null;
}
function bannedDeviceIds() {
  const data = readJson(BANNED_DEVICE_FILE, { deviceIds: [] });
  const ids = new Set();
  const add = value => { if (typeof value === 'string' && /^[A-Za-z0-9_-]{16,80}$/.test(value)) ids.add(value); else if (value && typeof value === 'object') add(value.deviceId || value.device_id || value.udid || value.id); };
  if (Array.isArray(data)) data.forEach(add);
  else if (data && typeof data === 'object') {
    if (Array.isArray(data.deviceIds)) data.deviceIds.forEach(add);
    else {
      for (const key of ['device_ids','udids','bannedDevices','devices','users','accounts','bannedUsers','banned_users','records','banned']) if (Array.isArray(data[key])) data[key].forEach(add);
      add(data.udid); add(data.deviceId); add(data.device_id);
    }
  }
  return ids;
}
function writeBannedDeviceData(data, ids) {
  if (Array.isArray(data)) {
    const allowed = new Set(ids), next = data.filter(entry => {
      const id = typeof entry === 'string' ? entry : entry?.deviceId || entry?.device_id || entry?.udid || entry?.id;
      return !id || allowed.has(id);
    });
    const present = new Set(next.map(entry => typeof entry === 'string' ? entry : entry?.deviceId || entry?.device_id || entry?.udid || entry?.id));
    for (const id of ids) if (!present.has(id)) next.push(id);
    return writeJson(BANNED_DEVICE_FILE, next);
  }
  const next = data && typeof data === 'object' ? { ...data } : {};
  next.deviceIds = ids;
  writeJson(BANNED_DEVICE_FILE, next);
}
function addBannedDeviceIds(ids) {
  const data = readJson(BANNED_DEVICE_FILE, { deviceIds: [] });
  const merged = bannedDeviceIds();
  for (const id of ids || []) if (/^[A-Za-z0-9_-]{16,80}$/.test(String(id))) merged.add(String(id));
  writeBannedDeviceData(data, [...merged]);
}
function usernameSimilarity(a, b) {
  const left = String(a || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const right = String(b || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!left || !right || Math.min(left.length, right.length) < 6) return false;
  const row = Array.from({ length: right.length + 1 }, (_, i) => i);
  for (let i = 1; i <= left.length; i++) {
    let diagonal = row[0]; row[0] = i;
    for (let j = 1; j <= right.length; j++) {
      const old = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (left[i - 1] === right[j - 1] ? 0 : 1)); diagonal = old;
    }
  }
  const distance = row[right.length], longest = Math.max(left.length, right.length);
  return distance <= 1 || distance / longest <= 0.08;
}
function circumventionMatch(username, deviceId, archive = loadArchive()) {
  if (String(username || '').toLowerCase() === OPENCHAT_OWNER_USERNAME) return null;
  if (deviceId && bannedDeviceIds().has(deviceId)) return { kind: 'device' };
  const match = archive.accounts.find(a => usernameSimilarity(username, a.username));
  return match ? { kind: 'similar_name', account: match } : null;
}
function archiveNewAccount(account, reason, matchedAccount = null) {
  const archived = loadArchive();
  account.bannedAt = Date.now(); account.bannedBy = 'automatic-circumvention';
  account.banReason = reason; account.circumventionOf = matchedAccount?.id || null;
  account.deviceIds = Array.isArray(account.deviceIds) ? account.deviceIds : [];
  if (!archived.accounts.some(a => a.id === account.id)) archived.accounts.push(account);
  writeJson(ARCHIVE_FILE, archived);
  addBannedDeviceIds(account.deviceIds);
}
function archiveActiveAccount(db, account, reason, matchedAccount = null, bannedBy = null) {
  const deviceIds = new Set(Array.isArray(account.deviceIds) ? account.deviceIds : []);
  for (const [key, session] of Object.entries(db.sessions)) if (sessionAccountId(session) === account.id) {
    account.bannedSessionHashes ??= [];
    account.bannedSessionHashes.push(key);
    if (session && typeof session === 'object') session.revoked = 'banned';
  }
  account.deviceIds = [...deviceIds];
  account.bannedAt = Date.now(); account.bannedBy = bannedBy || (matchedAccount ? 'automatic-circumvention' : 'automatic-device-match');
  delete account.circumventionRestored;
  account.banReason = reason; account.circumventionOf = matchedAccount?.id || null;
  const archive = loadArchive();
  archive.accounts = archive.accounts.filter(a => a.id !== account.id); archive.accounts.push(account);
  db.accounts = db.accounts.filter(a => a.id !== account.id);
  saveDb(db); writeJson(ARCHIVE_FILE, archive); addBannedDeviceIds(account.deviceIds);
  lastSeen.delete(account.id);
  const friends = readJson(FRIENDS_FILE, {}); delete friends[account.id];
  for (const rel of Object.values(friends)) if (rel && typeof rel === 'object') for (const key of ['friends','incoming','outgoing']) rel[key] = (Array.isArray(rel[key]) ? rel[key] : []).filter(id => id !== account.id);
  writeJson(FRIENDS_FILE, friends);
}
function enforceDeviceBan(db, account, req) {
  if (isOpenChatOwner(account)) return null;
  const deviceId = requestDeviceId(req);
  if (deviceId && !account.deviceIds?.includes(deviceId)) account.deviceIds = [...(account.deviceIds || []), deviceId].slice(-100);
  const archived = loadArchive();
  const match = account.circumventionRestored ? null : circumventionMatch(account.username, deviceId, archived);
  if (!match) return null;
  const why = match.kind === 'device' ? 'Signed in from a device previously used by a banned account.' : `Username closely matches banned account ${match.account.username}.`;
  archiveActiveAccount(db, account, why, match.account || null);
  return { banned: true, username: account.username, reason: why, message: 'This OpenChat account has been banned for ban circumvention.' };
}
function bannedSessionInfo(req) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const archive = loadArchive();
  if (/^[a-f0-9]{96}$/i.test(token)) {
    const key = hashSessionToken(token), db = loadDb(), session = db.sessions[key];
    const record = archive.accounts.find(a => a.bannedSessionHashes?.includes(key) || a.id === sessionAccountId(session));
    const active = record && db.accounts.find(a => a.id === record.id);
    if (record && !isOpenChatOwner(active) && ((session && typeof session === 'object' && session.revoked === 'banned') || record.bannedSessionHashes?.includes(key))) return record;
  }
  const accountId = String(req.headers['x-openchat-account-id'] || '');
  if (!accountId) return null;
  const record = archive.accounts.find(a => a.id === accountId);
  const active = record && loadDb().accounts.find(a => a.id === record.id);
  return record && !isOpenChatOwner(active) ? record : null;
}

app.post('/api/appeals', appealRateLimit, (req, res) => {
  const username = String(req.body?.username || '').trim().slice(0, 32);
  const message = String(req.body?.message || '').trim().slice(0, 1200);
  const archived = loadArchive();
  const account = archived.accounts.find(a => String(a.username || '').toLowerCase() === username.toLowerCase());
  if (!account) return res.status(404).json({ success: false, message: 'No banned account was found with that username.' });
  if (!message) return res.status(400).json({ success: false, message: 'Write a short appeal message.' });
  if (archived.appeals.some(a => a.accountId === account.id && a.status === 'pending')) return res.status(409).json({ success: false, message: 'An appeal for this account is already waiting for review.' });
  const appeal = { id: `appeal-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`, accountId: account.id, username: account.username, message, status: 'pending', createdAt: Date.now(), reviewedAt: null };
  archived.appeals.push(appeal); writeJson(ARCHIVE_FILE, archived);
  const owner = loadDb().accounts.find(a => isOpenChatOwner(a));
  if (owner) addNotification(owner.id, { type: 'ban_appeal', title: `Ban appeal from ${account.username}`, body: message.slice(0, 220), actor: { id: account.id, username: account.username }, target: { view: 'admin' }, important: true });
  res.json({ success: true, message: 'Your appeal was sent for owner review.' });
});
app.get('/api/appeals/status', (req, res) => {
  const username = String(req.query.username || '').trim().slice(0, 32).toLowerCase();
  if (!username) return res.status(400).json({ success: false, message: 'Username is required.' });
  const archived = loadArchive();
  const account = [...archived.accounts, ...loadDb().accounts].find(a => String(a.username || '').toLowerCase() === username);
  if (!account) return res.json({ success: true, status: null });
  const latest = archived.appeals.filter(a => a.accountId === account.id).sort((a,b) => Number(b.reviewedAt || b.createdAt) - Number(a.reviewedAt || a.createdAt))[0];
  res.json({ success: true, status: latest?.status || null, note: latest?.status === 'rejected' ? (latest.reviewNote || '') : '' });
});

app.get('/api/admin/users', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  if (!isOpenChatOwner(me)) return res.status(403).json({ success: false, message: 'Owner access required.' });
  const db = loadDb(), archived = loadArchive();
  res.json({ success: true,
    users: db.accounts.filter(a => !isOpenChatOwner(a)).map(a => ({ id: a.id, username: a.username, discriminator: a.discriminator, email: a.email || '', createdAt: a.createdAt, strikeLevel: Number(a.strikeLevel || 0), chatMutedUntil: Number(a.chatMutedUntil || 0), dmMutedUntil: Number(a.dmMutedUntil || 0) })),
    bannedUsers: archived.accounts.map(a => ({ id: a.id, username: a.username, discriminator: a.discriminator, email: isOpenChatOwner(a) ? '' : (a.email || ''), createdAt: a.createdAt, bannedAt: a.bannedAt, banReason: a.banReason || '' })),
    appeals: archived.appeals.filter(a => a.status === 'pending'),
    blockedUsernames: archived.blockedUsernames,
    blockedPasswordCount: archived.blockedPasswordHashes.length,
    blockedPasswordHashes: archived.blockedPasswordHashes,
    server: { ...publicServerConfig(), channels: loadChat().channels.map(c => ({ id:c.id, name:c.name, category:c.cat || 'Text Channels' })) },
  });
});
app.post('/api/admin/users/:id/ban', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  if (!isOpenChatOwner(me)) return res.status(403).json({ success: false, message: 'Owner access required.' });
  const db = loadDb(), index = db.accounts.findIndex(a => a.id === req.params.id);
  if (index < 0) return res.status(404).json({ success: false, message: 'User not found.' });
  const account = db.accounts[index];
  if (isOpenChatOwner(account)) return res.status(403).json({ success: false, message: 'The owner account cannot be banned.' });
  account.bannedBy = me.id;
  archiveActiveAccount(db, account, String(req.body?.reason || '').trim().slice(0, 300), null, me.id);
  res.json({ success: true });
});
app.post('/api/admin/users/:id/strike', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  if (!isOpenChatOwner(me)) return res.status(403).json({ success: false, message: 'Owner access required.' });
  const db = loadDb(), account = db.accounts.find(a => a.id === req.params.id);
  if (!account) return res.status(404).json({ success: false, message: 'User not found.' });
  if (isOpenChatOwner(account)) return res.status(403).json({ success: false, message: 'The owner account cannot receive strikes.' });
  const previous = Math.max(0, Math.min(4, Number(account.strikeLevel || 0)));
  const level = Number(req.body?.level);
  if (!Number.isInteger(level) || level !== previous + 1 || level < 1 || level > 4)
    return res.status(400).json({ success: false, message: `The next available strike for this user is ${Math.min(previous + 1, 4)}.` });
  const now = Date.now(), weeks = level;
  if (level === 4) {
    account.strikeLevel = 4;
    archiveActiveAccount(db, account, 'Account removed after receiving a fourth moderation strike.', null, me.id);
    return res.json({ success: true, strikeLevel: 4, bannedUser: true });
  }
  account.strikeLevel = level;
  const until = now + weeks * 7 * 24 * 60 * 60 * 1000;
  account.chatMutedUntil = until;
  if (level === 3) account.dmMutedUntil = until;
  saveDb(db);
  res.json({ success: true, strikeLevel: level, until, message: level === 3 ? 'This user cannot send server or direct messages for three weeks.' : `This user cannot send server messages for ${weeks} week${weeks === 1 ? '' : 's'}.` });
});
app.post('/api/admin/users/:id/restore', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  if (!isOpenChatOwner(me)) return res.status(403).json({ success: false, message: 'Owner access required.' });
  const db = loadDb(), archived = loadArchive(), index = archived.accounts.findIndex(a => a.id === req.params.id);
  if (index < 0) return res.status(404).json({ success: false, message: 'Banned user not found.' });
  const account = archived.accounts[index];
  if (db.accounts.some(a => a.username.toLowerCase() === String(account.username).toLowerCase())) return res.status(409).json({ success: false, message: 'That username is already in use.' });
  const appealId = String(req.body?.appealId || '');
  const appeal = archived.appeals.find(a => a.id === appealId && a.accountId === account.id && a.status === 'pending');
  if (!appeal) return res.status(403).json({ success: false, message: 'A pending appeal is required before restoring this account.' });
  for (const hash of account.bannedSessionHashes || []) delete db.sessions[hash];
  delete account.bannedSessionHashes;
  account.circumventionRestored = true;
  account.appealSuccessPending = true;
  delete account.bannedAt; delete account.bannedBy; delete account.banReason;
  db.accounts.push(account); archived.accounts.splice(index, 1);
  appeal.status = 'accepted'; appeal.reviewedAt = Date.now();
  saveDb(db); writeJson(ARCHIVE_FILE, archived);
  res.json({ success: true });
});
app.post('/api/admin/appeals/:id/reject', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  if (!isOpenChatOwner(me)) return res.status(403).json({ success: false, message: 'Owner access required.' });
  const archived = loadArchive(), appeal = archived.appeals.find(a => a.id === req.params.id && a.status === 'pending');
  if (!appeal) return res.status(404).json({ success: false, message: 'Pending appeal not found.' });
  appeal.status = 'rejected'; appeal.reviewedAt = Date.now(); appeal.reviewNote = String(req.body?.note || '').trim().slice(0, 300);
  writeJson(ARCHIVE_FILE, archived); res.json({ success: true });
});
app.post('/api/admin/blocklist', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  if (!isOpenChatOwner(me)) return res.status(403).json({ success: false, message: 'Owner access required.' });
  const archived = loadArchive();
  if (req.body?.username !== undefined) {
    const username = String(req.body.username).trim().slice(0, 32);
    if (!checkUsername(username)) {
      if (!archived.blockedUsernames.some(n => n.toLowerCase() === username.toLowerCase())) archived.blockedUsernames.push(username);
    } else return res.status(400).json({ success: false, message: 'Enter a valid username to block.' });
  }
  if (req.body?.password !== undefined) {
    const password = String(req.body.password);
    if (password.length < 1 || password.length > 128) return res.status(400).json({ success: false, message: 'Passwords must be 1–128 characters.' });
    const fingerprint = fingerprintBlockedPassword(password);
    if (!archived.blockedPasswordHashes.includes(fingerprint)) archived.blockedPasswordHashes.push(fingerprint);
  }
  writeJson(ARCHIVE_FILE, archived); res.json({ success: true, blockedUsernames: archived.blockedUsernames, blockedPasswordCount: archived.blockedPasswordHashes.length, blockedPasswordHashes: archived.blockedPasswordHashes });
});
app.delete('/api/admin/blocklist/usernames/:name', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  if (!isOpenChatOwner(me)) return res.status(403).json({ success: false, message: 'Owner access required.' });
  const archived = loadArchive(); archived.blockedUsernames = archived.blockedUsernames.filter(n => n.toLowerCase() !== decodeURIComponent(req.params.name).toLowerCase());
  writeJson(ARCHIVE_FILE, archived); res.json({ success: true, blockedUsernames: archived.blockedUsernames });
});
app.delete('/api/admin/blocklist/passwords/:hash', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  if (!isOpenChatOwner(me)) return res.status(403).json({ success: false, message: 'Owner access required.' });
  const archived = loadArchive(); archived.blockedPasswordHashes = archived.blockedPasswordHashes.filter(hash => hash !== req.params.hash);
  writeJson(ARCHIVE_FILE, archived); res.json({ success: true, blockedPasswordHashes: archived.blockedPasswordHashes, blockedPasswordCount: archived.blockedPasswordHashes.length });
});

// Group directories are discoverable for @mentions; edits and deletions remain owner-only.
app.get('/api/groups', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const all = readJson(GROUPS_FILE, {}), db = loadDb();
  // Groups are discoverable across OpenChat so mentions resolve for everyone;
  // ownership still controls edit/delete access below.
  const groups = Object.entries(all).flatMap(([ownerId, items]) =>
    (Array.isArray(items) ? items : [])
      .filter(g => ownerId === me.id || (Array.isArray(g.members) && g.members.includes(me.id)))
      .map(g => ({
        ...g,
        ownerId,
        ownerName: db.accounts.find(a => a.id === ownerId)?.username || 'Former member',
        mine: ownerId === me.id,
      }))
  );
  res.json({ success: true, groups });
});
app.post('/api/groups', groupCreateRateLimit, (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const name = String(req.body?.name ?? '').trim().slice(0, 40);
  const description = String(req.body?.description ?? '').trim().slice(0, 180);
  if (!name) return res.status(400).json({ success: false, message: 'Group name is required.' });
  const all = readJson(GROUPS_FILE, {}), mine = Array.isArray(all[me.id]) ? all[me.id] : [];
  if (mine.length >= 50) return res.status(409).json({ success: false, message: 'You can create up to 50 groups.' });
  if (Object.values(all).flat().some(g => String(g?.name || '').toLowerCase() === name.toLowerCase())) return res.status(409).json({ success: false, message: 'A group with that name already exists on OpenChat.' });
  const allowedFriends = new Set(readJson(FRIENDS_FILE, {})[me.id]?.friends ?? []);
  const members = [...new Set((Array.isArray(req.body?.members) ? req.body.members : []).map(String))].filter(id => id !== me.id && allowedFriends.has(id)).slice(0, 100);
  const group = { id: `grp-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`, ownerId: me.id, name, description, members, createdAt: Date.now(), updatedAt: Date.now() };
  mine.push(group); all[me.id] = mine; writeJson(GROUPS_FILE, all);
  res.json({ success: true, group, groups: mine });
});
app.patch('/api/groups/:id', groupUpdateRateLimit, (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const all = readJson(GROUPS_FILE, {}), mine = Array.isArray(all[me.id]) ? all[me.id] : [];
  const group = mine.find(g => g.id === req.params.id && g.ownerId === me.id);
  if (!group) return res.status(404).json({ success: false, message: 'Group not found or not owned by you.' });
  if (req.body?.name !== undefined) {
    const name = String(req.body.name).trim().slice(0, 40);
    if (!name) return res.status(400).json({ success: false, message: 'Group name is required.' });
    if (Object.entries(all).some(([ownerId, items]) => (Array.isArray(items) ? items : []).some(g => !(ownerId === me.id && g.id === group.id) && String(g?.name || '').toLowerCase() === name.toLowerCase()))) return res.status(409).json({ success: false, message: 'A group with that name already exists on OpenChat.' });
    group.name = name;
  }
  if (req.body?.description !== undefined) group.description = String(req.body.description).trim().slice(0, 180);
  if (req.body?.members !== undefined) {
    const allowedFriends = new Set(readJson(FRIENDS_FILE, {})[me.id]?.friends ?? []);
    group.members = [...new Set((Array.isArray(req.body.members) ? req.body.members : []).map(String))].filter(id => id !== me.id && allowedFriends.has(id)).slice(0, 100);
  }
  group.updatedAt = Date.now(); all[me.id] = mine; writeJson(GROUPS_FILE, all);
  res.json({ success: true, group, groups: mine });
});
app.delete('/api/groups/:id', groupUpdateRateLimit, (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const all = readJson(GROUPS_FILE, {}), mine = Array.isArray(all[me.id]) ? all[me.id] : [];
  const index = mine.findIndex(g => g.id === req.params.id && g.ownerId === me.id);
  if (index < 0) return res.status(404).json({ success: false, message: 'Group not found or not owned by you.' });
  mine.splice(index, 1); all[me.id] = mine; writeJson(GROUPS_FILE, all);
  res.json({ success: true, groups: mine });
});
function notificationActor(a) {
  return { id: a.id, username: a.username, discriminator: a.discriminator, avatar: a.avatar || null };
}
function addNotification(userId, data) {
  if (!userId) return;
  const all = readJson(NOTIFICATIONS_FILE, {});
  const list = Array.isArray(all[userId]) ? all[userId] : [];
  const category = ['mention', 'group', 'activity'].includes(data.category) ? data.category : 'activity';
  list.push({
    id: `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    type: String(data.type || 'activity').slice(0, 32),
    category,
    important: data.important === true,
    title: String(data.title || 'OpenChat notification').slice(0, 100),
    body: String(data.body || '').slice(0, 240),
    actor: data.actor || null,
    target: data.target && typeof data.target === 'object' ? data.target : { view: 'friends' },
    createdAt: Date.now(),
    read: false,
  });
  if (list.length > 200) list.splice(0, list.length - 200);
  all[userId] = list;
  writeJson(NOTIFICATIONS_FILE, all);
}
function relOf(fr, id) { return (fr[id] ??= { friends: [], incoming: [], outgoing: [] }); }
function userCard(a) { return cardOf(a); }
function groupMentionSlug(name) {
  return String(name || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32);
}
function hasMessageToken(content, token) {
  const escaped = String(token).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^A-Za-z0-9_.-])${escaped}(?=$|[^A-Za-z0-9_.-])`, 'i').test(String(content || ''));
}
function collectMessageMentionTargets(sender, content, target) {
  const accounts = loadDb().accounts;
  const accountIds = new Set(accounts.map(a => a.id));
  const recipients = new Map();
  const add = (id, category) => {
    if (!id || id === sender.id || !accountIds.has(id)) return;
    const previous = recipients.get(id);
    // A direct user mention wins over a broad group mention.
    if (!previous || category === 'mention') recipients.set(id, category);
  };

  for (const account of accounts) {
    if (hasMessageToken(content, '@' + account.username)) add(account.id, 'mention');
  }

  if (target?.view === 'server') {
    const lower = String(content || '');
    if (hasMessageToken(lower, '@everyone')) {
      for (const account of accounts) add(account.id, 'group');
    }
    if (hasMessageToken(lower, '@here')) {
      for (const account of accounts) if (presence(account) !== 'offline') add(account.id, 'group');
    }
    if (hasMessageToken(lower, '@friends')) {
      const friendIds = readJson(FRIENDS_FILE, {})[sender.id]?.friends || [];
      for (const id of friendIds) add(id, 'group');
    }

    const groups = readJson(GROUPS_FILE, {});
    for (const [ownerId, items] of Object.entries(groups)) {
      for (const group of (Array.isArray(items) ? items : [])) {
        const slug = groupMentionSlug(group?.name);
        if (!slug || !hasMessageToken(content, '@' + slug)) continue;
        const members = new Set([ownerId, ...(Array.isArray(group.members) ? group.members : [])]);
        if (!members.has(sender.id)) continue;
        for (const id of members) add(id, 'group');
      }
    }
  }
  return recipients;
}
function notifyChannelMessage(sender, channel, content) {
  const target = { view: 'server', channel };
  const targeted = collectMessageMentionTargets(sender, content, target);
  for (const recipient of loadDb().accounts) {
    if (recipient.id === sender.id) continue;
    const category = targeted.get(recipient.id) || 'activity';
    const mention = category === 'mention', group = category === 'group';
    addNotification(recipient.id, {
      type: mention ? 'mention' : group ? 'group_mention' : 'channel_message',
      category,
      important: mention,
      title: mention ? `You were mentioned in #${channel}` : group ? `Group mention in #${channel}` : `#${channel}`,
      body: `${sender.username}: ${content}`,
      actor: notificationActor(sender),
      target,
    });
  }
}
function userIsMentioned(account, content) {
  return !!account && hasMessageToken(content, '@' + account.username);
}

// ---------- per-account notification center ----------
app.get('/api/notifications', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const all = readJson(NOTIFICATIONS_FILE, {});
  const notifications = Array.isArray(all[me.id]) ? all[me.id].slice(-100).reverse() : [];
  res.json({ success: true, notifications });
});
app.patch('/api/notifications/:id', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const all = readJson(NOTIFICATIONS_FILE, {});
  const list = Array.isArray(all[me.id]) ? all[me.id] : [];
  const item = list.find((n) => n.id === req.params.id);
  if (!item) return res.status(404).json({ success: false, message: 'Notification not found.' });
  const body = req.body ?? {};
  let changed = false;
  if (Object.prototype.hasOwnProperty.call(body, 'read')) {
    if (typeof body.read !== 'boolean') return res.status(400).json({ success: false, message: 'read must be a boolean.' });
    item.read = body.read; changed = true;
  }
  if (Object.prototype.hasOwnProperty.call(body, 'important')) {
    if (typeof body.important !== 'boolean') return res.status(400).json({ success: false, message: 'important must be a boolean.' });
    item.important = body.important; changed = true;
  }
  if (!changed) return res.status(400).json({ success: false, message: 'No notification fields to update.' });
  all[me.id] = list; writeJson(NOTIFICATIONS_FILE, all);
  res.json({ success: true, notification: item });
});
app.post('/api/notifications/read-all', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const all = readJson(NOTIFICATIONS_FILE, {});
  all[me.id] = (Array.isArray(all[me.id]) ? all[me.id] : []).map((n) => ({ ...n, read: true }));
  writeJson(NOTIFICATIONS_FILE, all);
  res.json({ success: true });
});
app.delete('/api/notifications/:id', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const all = readJson(NOTIFICATIONS_FILE, {});
  all[me.id] = (Array.isArray(all[me.id]) ? all[me.id] : []).filter((n) => n.id !== req.params.id);
  writeJson(NOTIFICATIONS_FILE, all);
  res.json({ success: true });
});
app.delete('/api/notifications', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const all = readJson(NOTIFICATIONS_FILE, {});
  all[me.id] = [];
  writeJson(NOTIFICATIONS_FILE, all);
  res.json({ success: true });
});
app.get('/api/messages/saved', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const all = readJson(SAVED_MESSAGES_FILE, {});
  res.json({ success: true, messages: Array.isArray(all[me.id]) ? all[me.id].slice(-300).reverse() : [] });
});
app.post('/api/messages/saved', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const scope = req.body?.scope === 'dm' ? 'dm' : 'channel';
  const messageId = String(req.body?.messageId ?? '');
  let conversation = '', message = null;
  if (scope === 'channel') {
    conversation = String(req.body?.channel ?? '');
    const chat = loadChat();
    if (!chat.channels.some(c => c.id === conversation)) return res.status(404).json({ success: false, message: 'Channel not found.' });
    message = (chat.messages[conversation] ?? []).find((m) => m.id === messageId);
  } else {
    const other = String(req.body?.with ?? '');
    if (!areFriends(me.id, other)) return res.status(403).json({ success: false, message: 'You can only save messages from friends.' });
    conversation = dmKey(me.id, other);
    message = (readJson(DM_FILE, {})[conversation] ?? []).find((m) => m.id === messageId);
  }
  if (!message) return res.status(404).json({ success: false, message: 'Message not found.' });
  const all = readJson(SAVED_MESSAGES_FILE, {});
  const list = Array.isArray(all[me.id]) ? all[me.id] : [];
  const key = `${scope}:${conversation}:${messageId}`;
  const existing = list.findIndex((x) => x.key === key);
  let saved;
  if (existing >= 0) { list.splice(existing, 1); saved = false; }
  else {
    list.push({ key, scope, conversation, messageId, message: { ...message }, savedAt: Date.now() });
    if (list.length > 300) list.splice(0, list.length - 300);
    saved = true;
  }
  all[me.id] = list; writeJson(SAVED_MESSAGES_FILE, all);
  res.json({ success: true, saved, key });
});
app.post('/api/messages/report', messageReportRateLimit, (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const scope = req.body?.scope === 'dm' ? 'dm' : 'channel';
  const messageId = String(req.body?.messageId ?? '');
  const reason = String(req.body?.reason ?? 'Other').trim().slice(0, 300) || 'Other';
  let conversation = '', message = null;
  if (scope === 'channel') {
    conversation = String(req.body?.channel ?? '');
    const chat = loadChat();
    if (!chat.channels.some(c => c.id === conversation)) return res.status(404).json({ success: false, message: 'Channel not found.' });
    message = (chat.messages[conversation] ?? []).find((m) => m.id === messageId);
  } else {
    const other = String(req.body?.with ?? '');
    if (!areFriends(me.id, other)) return res.status(403).json({ success: false, message: 'Conversation unavailable.' });
    conversation = dmKey(me.id, other);
    message = (readJson(DM_FILE, {})[conversation] ?? []).find((m) => m.id === messageId);
  }
  if (!message) return res.status(404).json({ success: false, message: 'Message not found.' });
  const authorId = String(message.author?.id || '');
  const reportTarget = loadDb().accounts.find(a => a.id === authorId) || loadArchive().accounts.find(a => a.id === authorId);
  if (!isOpenChatOwner(me) && (isOpenChatOwner(reportTarget) || reportTarget?.isAdmin === true || reportTarget?.role === 'admin'))
    return res.status(403).json({ success: false, message: 'Messages from OpenChat administrators cannot be reported by regular users.' });
  const reports = readJson(MESSAGE_REPORTS_FILE, []);
  reports.push({ id: `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`, reporterId: me.id, reporter: me.username, scope, conversation, messageId, message: String(message.content || '').slice(0, 2000), authorId: message.author?.id || null, reason, createdAt: Date.now() });
  if (reports.length > 2000) reports.splice(0, reports.length - 2000);
  writeJson(MESSAGE_REPORTS_FILE, reports);
  res.json({ success: true });
});

const without = (arr, id) => arr.filter((x) => x !== id);

app.get('/api/friends', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const db = loadDb();
  const r = readJson(FRIENDS_FILE, {})[me.id] ?? { friends: [], incoming: [], outgoing: [] };
  const pick = (ids) => ids.map((id) => db.accounts.find((a) => a.id === id)).filter(Boolean).map(userCard);
  res.json({ success: true, friends: pick(r.friends), incoming: pick(r.incoming), outgoing: pick(r.outgoing) });
});

app.post('/api/friends/request', friendRequestRateLimit, (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const raw = String(req.body?.username ?? '').trim();
  const [name, disc] = raw.split('#');
  if (!name) return res.status(400).json({ success: false, message: 'Type a username.' });
  const db = loadDb();
  const target = db.accounts.find((a) =>
    a.username.toLowerCase() === name.trim().toLowerCase() && (!disc || a.discriminator === disc.trim()));
  if (!target) return res.status(404).json({ success: false, message: 'No user with that name.' });
  if (target.id === me.id) return res.status(400).json({ success: false, message: "You can't add yourself." });
  const fr = readJson(FRIENDS_FILE, {});
  const mine = relOf(fr, me.id), theirs = relOf(fr, target.id);
  if (mine.friends.includes(target.id)) return res.status(409).json({ success: false, message: 'Already friends.' });
  if (mine.outgoing.includes(target.id)) return res.status(409).json({ success: false, message: 'Request already sent.' });
  if (mine.incoming.includes(target.id)) {
    mine.incoming = without(mine.incoming, target.id); theirs.outgoing = without(theirs.outgoing, me.id);
    mine.friends.push(target.id); theirs.friends.push(me.id);
    writeJson(FRIENDS_FILE, fr);
    addNotification(target.id, { type: 'friend_accepted', title: 'Friend request accepted', body: `${me.username} accepted your friend request.`, actor: notificationActor(me), target: { view: 'dm', dm: me.id } });
    return res.json({ success: true, message: `You and ${target.username} are now friends!`, accepted: true });
  }
  mine.outgoing.push(target.id); theirs.incoming.push(me.id);
  writeJson(FRIENDS_FILE, fr);
  addNotification(target.id, { type: 'friend_request', title: 'New friend request', body: `${me.username} sent you a friend request.`, actor: notificationActor(me), target: { view: 'friends', tab: 'pending' } });
  res.json({ success: true, message: `Friend request sent to ${target.username}.` });
});

app.post('/api/friends/accept', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const id = String(req.body?.id ?? '');
  const fr = readJson(FRIENDS_FILE, {});
  const mine = relOf(fr, me.id), theirs = relOf(fr, id);
  if (!mine.incoming.includes(id)) return res.status(404).json({ success: false, message: 'No such request.' });
  mine.incoming = without(mine.incoming, id); theirs.outgoing = without(theirs.outgoing, me.id);
  if (!mine.friends.includes(id)) mine.friends.push(id);
  if (!theirs.friends.includes(me.id)) theirs.friends.push(me.id);
  writeJson(FRIENDS_FILE, fr);
  addNotification(id, { type: 'friend_accepted', title: 'Friend request accepted', body: `${me.username} accepted your friend request.`, actor: notificationActor(me), target: { view: 'dm', dm: me.id } });
  res.json({ success: true });
});

// Removes a friend, declines an incoming request, or cancels an outgoing one.
app.delete('/api/friends/:id', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const id = req.params.id;
  const fr = readJson(FRIENDS_FILE, {});
  const mine = relOf(fr, me.id), theirs = relOf(fr, id);
  for (const k of ['friends', 'incoming', 'outgoing']) { mine[k] = without(mine[k], id); theirs[k] = without(theirs[k], me.id); }
  writeJson(FRIENDS_FILE, fr);
  res.json({ success: true });
});

function dmKey(a, b) { return [a, b].sort().join('|'); }
function areFriends(a, b) { return !!readJson(FRIENDS_FILE, {})[a]?.friends?.includes(b); }

app.get('/api/dm/messages', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const other = String(req.query.with ?? '');
  if (!areFriends(me.id, other)) return res.status(403).json({ success: false, message: 'You can only message friends.' });
  res.json({ success: true, messages: (readJson(DM_FILE, {})[dmKey(me.id, other)] ?? []).slice(-100) });
});
app.post('/api/dm/messages', dmMessageRateLimit, (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const restriction = activeChatRestriction(me, 'dm'); if (restriction) return res.status(restriction.status).json(restriction);
  const to = String(req.body?.to ?? '');
  const content = String(req.body?.content ?? '').trim().slice(0, 2000);
  const attachment = validAttachment(req.body?.attachment);
  if (!content && !attachment) return res.status(400).json({ success: false, message: 'Empty message.' });
  if (!areFriends(me.id, to)) return res.status(403).json({ success: false, message: 'You can only message friends.' });
  const dms = readJson(DM_FILE, {});
  const list = (dms[dmKey(me.id, to)] ??= []);
  const replyTarget = req.body?.replyToId ? list.find((m) => m.id === String(req.body.replyToId)) : null;
  const ts = Math.max(Date.now(), (list.at(-1)?.ts ?? 0) + 1);
  list.push({ id: `${ts}-${crypto.randomBytes(3).toString('hex')}`, ts, content,
    author: { id: me.id, username: me.username, discriminator: me.discriminator },
    replyTo: replyTarget ? { id: replyTarget.id, username: replyTarget.author?.username || 'Unknown', content: String(replyTarget.content || '').slice(0, 180) } : null,
    attachment, reactions: {}, pinned: false, editedAt: null });
  if (list.length > 500) list.splice(0, list.length - 500);
  writeJson(DM_FILE, dms);
  const recipient = loadDb().accounts.find(account => account.id === to);
  const mentioned = userIsMentioned(recipient, content);
  addNotification(to, {
    type: 'direct_message', category: mentioned ? 'mention' : 'activity', important: mentioned,
    title: mentioned ? `${me.username} mentioned you` : `Message from ${me.username}`,
    body: content, actor: notificationActor(me), target: { view: 'dm', dm: me.id }
  });
  res.json({ success: true });
});
app.patch('/api/dm/messages/:id', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const other = String(req.query.with ?? '');
  if (!areFriends(me.id, other)) return res.status(403).json({ success: false, message: 'You can only message friends.' });
  const dms = readJson(DM_FILE, {});
  const list = dms[dmKey(me.id, other)] ?? [];
  const message = list.find((m) => m.id === req.params.id);
  if (!message) return res.status(404).json({ success: false, message: 'Message not found.' });
  const b = req.body ?? {};
  if (b.content !== undefined) {
    if (message.author.id !== me.id) return res.status(403).json({ success: false, message: 'You can only edit your own messages.' });
    const content = String(b.content).trim().slice(0, 2000);
    if (!content) return res.status(400).json({ success: false, message: 'Message cannot be empty.' });
    message.content = content; message.editedAt = Date.now();
  }
  if (typeof b.pinned === 'boolean') {
    if (message.author?.id !== me.id) return res.status(403).json({ success: false, message: 'You can only pin your own messages.' });
    message.pinned = b.pinned;
  }
  if (typeof b.reaction === 'string') {
    if (!ALLOWED_REACTIONS.has(b.reaction)) return res.status(400).json({ success: false, message: 'Unsupported reaction.' });
    message.reactions ??= {};
    const users = Array.isArray(message.reactions[b.reaction]) ? message.reactions[b.reaction] : [];
    message.reactions[b.reaction] = users.includes(me.id) ? users.filter((id) => id !== me.id) : [...users, me.id];
    if (!message.reactions[b.reaction].length) delete message.reactions[b.reaction];
  }
  dms[dmKey(me.id, other)] = list; writeJson(DM_FILE, dms);
  res.json({ success: true, message });
});
app.delete('/api/dm/messages/:id', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const other = String(req.query.with ?? '');
  const dms = readJson(DM_FILE, {});
  const list = dms[dmKey(me.id, other)] ?? [];
  const i = list.findIndex((m) => m.id === req.params.id && m.author.id === me.id);
  if (i < 0) return res.status(404).json({ success: false, message: 'Not found.' });
  list.splice(i, 1);
  writeJson(DM_FILE, dms);
  res.json({ success: true });
});

// ---------- account settings (profile, avatar, password, sessions) ----------
function authed(req, res) {
  const db = loadDb();
  const account = accountForToken(db, req);
  if (!account) { res.status(401).json({ success: false, message: 'Not signed in.' }); return null; }
  if (account.forcePasswordChange === true && req.path !== '/api/account/password') {
    res.status(403).json({ success:false, passwordChangeRequired:true, message:'Set a new password before using OpenChat.' });
    return null;
  }
  return { db, account };
}
const bearer = (req) => { const h = req.headers.authorization || ''; return h.startsWith('Bearer ') ? h.slice(7) : null; };
const avatarBase = (id) => id.replace(/[^a-zA-Z0-9_-]/g, '_');
function removeAvatarFiles(id) {
  for (const ext of ['png', 'jpg', 'webp']) {
    try { fs.unlinkSync(path.join(AVATAR_DIR, `${avatarBase(id)}.${ext}`)); } catch {}
  }
}

app.patch('/api/account/profile', profileUpdateRateLimit, (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const { db, account } = ctx;
  const b = req.body ?? {};
  const bad = (message) => res.status(400).json({ success: false, message });

  if (b.username !== undefined) {
    const clean = String(b.username).trim();
    const err = checkUsername(clean);
    if (err) return bad(err);
    if (isOpenChatOwner(account) && clean.toLowerCase() !== OPENCHAT_OWNER_USERNAME)
      return res.status(403).json({ success: false, message: 'The OpenChat owner username is reserved and cannot be changed.' });
    if (!isOpenChatOwner(account) && clean.toLowerCase() === OPENCHAT_OWNER_USERNAME)
      return res.status(403).json({ success: false, message: 'That username is reserved for the OpenChat owner.' });
    if (db.accounts.some((a) => a.id !== account.id && a.username.toLowerCase() === clean.toLowerCase()))
      return res.status(409).json({ success: false, message: 'That username is already taken.' });
    account.username = clean;
  }
  if (b.bio !== undefined) account.bio = String(b.bio).slice(0, 190);
  if (b.customStatus !== undefined) account.customStatus = String(b.customStatus).trim().slice(0, 60);
  if (b.status !== undefined) {
    if (!STATUSES.includes(b.status)) return bad('Unknown status.');
    account.status = b.status;
  }
  if (b.banner !== undefined) {
    if (b.banner === null || b.banner === '') account.banner = null;
    else if (/^#[0-9a-f]{6}$/i.test(String(b.banner))) account.banner = String(b.banner).toLowerCase();
    else return bad('Banner must be a hex colour like #7c5cff.');
  }
  if (b.avatarOutline !== undefined) {
    const value = String(b.avatarOutline);
    const ringStyles = new Set(['none', 'rainbow', 'gold', 'rose', 'ocean', 'neon-pink', 'neon-green', 'aurora', 'fire', 'ice', 'galaxy', 'pulse', 'dashed']);
    if (!ringStyles.has(value) && !/^#[0-9a-f]{6}$/i.test(value)) return bad('Choose a listed avatar ring or enter a hex colour like #7c5cff.');
    account.avatarOutline = value.startsWith('#') ? value.toLowerCase() : value;
  }
  saveDb(db);
  res.json({ success: true, user: publicAccount(account) });
});

app.post('/api/account/avatar', avatarRateLimit, (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const { db, account } = ctx;
  const data = req.body?.data;
  if (data === null) {
    removeAvatarFiles(account.id);
    account.avatar = DEFAULT_AVATAR;
    saveDb(db);
    return res.json({ success: true, user: publicAccount(account) });
  }
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(data ?? ''));
  if (!m) return res.status(400).json({ success: false, message: 'Send a PNG, JPEG or WebP image.' });
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 512 * 1024) return res.status(413).json({ success: false, message: 'Image is too large (max 512 KB).' });
  const head = buf.subarray(0, 12);
  const validSignature =
    (m[1] === 'png' && head[0] === 0x89 && head.toString('latin1', 1, 4) === 'PNG') ||
    (m[1] === 'jpeg' && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) ||
    (m[1] === 'webp' && head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP');
  if (!validSignature || !isSafeImageBuffer(m[1], buf)) return res.status(400).json({ success: false, message: 'That image is invalid or its dimensions are too large (maximum 4096 × 4096).' });
  removeAvatarFiles(account.id);
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const avatarFile = path.join(AVATAR_DIR, `${avatarBase(account.id)}.${ext}`);
  const avatarTemp = `${avatarFile}.${process.pid}.${crypto.randomBytes(5).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(avatarTemp, buf, { mode: 0o600, flag: 'wx' });
    fs.renameSync(avatarTemp, avatarFile);
  } finally {
    try { if (fs.existsSync(avatarTemp)) fs.unlinkSync(avatarTemp); } catch {}
  }
  account.avatar = `/avatars/${avatarBase(account.id)}.${ext}?v=${Date.now()}`;
  saveDb(db);
  res.json({ success: true, user: publicAccount(account) });
});

app.post('/api/account/password', passwordChangeRateLimit, (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const { db, account } = ctx;
  const { current, next } = req.body ?? {};
  if (!account.passwordHash)
    return res.status(400).json({ success: false, message: 'This account uses Google sign-in and has no password.' });
  if (account.forcePasswordChange !== true && !verifyPassword(String(current ?? ''), account.salt, account.passwordHash))
    return res.status(401).json({ success: false, message: 'Current password is incorrect.' });
  if (typeof next !== 'string' || next.length < 12 || next.length > 128)
    return res.status(400).json({ success: false, message: 'New password must be 12–128 characters.' });
  account.salt = crypto.randomBytes(16).toString('hex');
  account.passwordHash = hashPassword(String(next), account.salt);
  account.forcePasswordChange = false;
  // A password change signs every other device out.
  const keep = bearer(req);
  const keepKey = keep ? hashSessionToken(keep) : null;
  for (const t of Object.keys(db.sessions)) if (sessionAccountId(db.sessions[t]) === account.id && t !== keepKey) delete db.sessions[t];
  saveDb(db);
  res.json({ success: true });
});

app.post('/api/account/logout-others', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const { db, account } = ctx;
  const keep = bearer(req);
  const keepKey = keep ? hashSessionToken(keep) : null;
  let n = 0;
  for (const t of Object.keys(db.sessions)) if (sessionAccountId(db.sessions[t]) === account.id && t !== keepKey) { delete db.sessions[t]; n++; }
  saveDb(db);
  res.json({ success: true, removed: n });
});

app.post('/api/account/delete', accountDeleteRateLimit, (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const { db, account } = ctx;
  if (isOpenChatOwner(account)) return res.status(403).json({ success: false, message: 'The OpenChat owner account cannot be deleted.' });
  if (account.passwordHash) {
    if (!verifyPassword(String(req.body?.password ?? ''), account.salt, account.passwordHash))
      return res.status(401).json({ success: false, message: 'Password is incorrect.' });
  } else if (String(req.body?.password ?? '') !== 'DELETE') {
    return res.status(400).json({ success: false, message: 'Type DELETE to confirm account deletion.' });
  }
  db.accounts = db.accounts.filter((a) => a.id !== account.id);
  for (const t of Object.keys(db.sessions)) if (sessionAccountId(db.sessions[t]) === account.id) delete db.sessions[t];
  delete db.states[account.id];
  saveDb(db);
  removeAvatarFiles(account.id);
  const fr = readJson(FRIENDS_FILE, {});
  delete fr[account.id];
  for (const rel of Object.values(fr)) for (const k of ['friends', 'incoming', 'outgoing']) rel[k] = without(rel[k] ?? [], account.id);
  writeJson(FRIENDS_FILE, fr);
  const notifications = readJson(NOTIFICATIONS_FILE, {});
  delete notifications[account.id];
  for (const [uid, list] of Object.entries(notifications)) notifications[uid] = (Array.isArray(list) ? list : []).filter((n) => n.actor?.id !== account.id);
  writeJson(NOTIFICATIONS_FILE, notifications);
  const personalGroups = readJson(GROUPS_FILE, {});
  delete personalGroups[account.id];
  for (const [uid, groups] of Object.entries(personalGroups)) personalGroups[uid] = (Array.isArray(groups) ? groups : []).map(g => ({ ...g, members: (g.members || []).filter(id => id !== account.id) }));
  writeJson(GROUPS_FILE, personalGroups);
  lastSeen.delete(account.id);
  res.json({ success: true });
});

// ---------- static frontend ----------
// The full OpenChat app is the main site. The older lightweight chat stays
// available at /classic/ because it speaks the small API in this server.
function sendWeb(res, name) {
  const file = webFile(name);
  if (!file) return res.status(404).send('Not found');
  res.sendFile(file);
}

app.get('/', (_req, res) => sendAppIndex(res));
app.get('/index.html', (_req, res) => sendAppIndex(res));
app.get(['/classic', '/classic/'], (_req, res) => {
  // The self-contained classic chat speaks the small API in this server.
  const built = path.join(DIST_DIR, 'classic', 'index.html');
  if (fs.existsSync(built)) return res.sendFile(built);
  res.sendFile(path.join(__dirname, 'public', 'classic', 'index.html'));
});

// Standalone pages that ship next to the app.
app.get('/admin.html', (_req, res) => sendWeb(res, 'admin.html'));
app.get('/mod.html', (_req, res) => sendWeb(res, 'mod.html'));
app.get('/emoji.json', (_req, res) => sendWeb(res, 'emoji.json'));

// Stamp the build id when the page is requested directly too.
app.get('/assets/aistudio/index.html', (_req, res) => sendAppIndex(res));

app.use('/avatars', express.static(AVATAR_DIR, {
  maxAge: '1h',
  setHeaders: (r) => r.setHeader('X-Content-Type-Options', 'nosniff'),
}));
app.use(express.static(DIST_DIR, { index: false, dotfiles: 'deny' }));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  sendAppIndex(res);
});
app.use('/api', (_req, res) => res.status(404).json({ success: false, message: 'Not found.' }));
// Never send parser details, local paths, or stack traces to clients.
app.use((err, req, res, _next) => {
  const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status >= 500) console.error('OpenChat request failed:', err);
  if (res.headersSent) return _next(err);
  res.status(status).json({ success: false, message: status === 413 ? 'Request is too large.' : status === 400 ? 'Invalid request body.' : 'The server could not complete the request.' });
});

app.listen(PORT, HOST, () => {
  console.log(`✅ OpenChat V2 serving on http://${HOST}:${PORT}`);
  console.log(`   accounts file: ${ACCOUNTS_FILE}`);
  if (!process.env.OPENCHAT_GMAIL_APP_PASSWORD) console.warn('   Email verification is not configured; sign-in and registration will wait for OPENCHAT_GMAIL_APP_PASSWORD.');
  if (!process.env.OPENCHAT_OWNER_ID) console.warn('   SECURITY: using the repository provisioned owner ID; set OPENCHAT_OWNER_ID to override it on another install.');
});
