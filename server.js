import 'dotenv/config';
import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import https from 'https';
import path from 'path';
import { ObjectId } from 'mongodb';
import { fileURLToPath } from 'url';
import { execFile, spawn } from 'child_process';
import zlib from 'zlib';
import QRCode from 'qrcode';
import {
  mongoConfigured, mongoReady, initMongoSync, restoreDataFiles,
  scheduleDataFileSync, uploadMissingDataFiles, flushMongoSync, closeMongoSync,
  restoreBinaryFiles, restoreBinaryFile, uploadMissingBinaryFiles, scheduleBinaryFileSync,
  deleteBinaryFile, flushBinarySync,
  queueEmailOutbox, getMongoDb, getGridFSBucket,
} from './mongo-sync.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || (process.env.RENDER ? '0.0.0.0' : '127.0.0.1');
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error('PORT must be an integer between 1 and 65535.');
const ACCOUNTS_FILE = process.env.ACCOUNTS_FILE || path.join(__dirname, 'accounts.json');
const GOOGLE_CLIENT_ID =
  process.env.GOOGLE_CLIENT_ID ||
  '520658917291-nehsp0uaeau7vfevpuopea9n4ee2ssco.apps.googleusercontent.com';
const STATUSES = ['online', 'idle', 'dnd', 'invisible'];
// No stock/default profile picture: a pfp is only what the user uploaded.
// Legacy accounts may still carry the old Unsplash placeholder; treat it as none.
const DEFAULT_AVATAR = null;
const STOCK_AVATAR_RE = /^https:\/\/images\.unsplash\.com\/photo-1535713875002/i;
const PROFILE_EFFECTS = new Set(['none', 'emerald', 'crimson', 'violet', 'ocean', 'gold', 'rose', 'ice', 'rainbow']);
function profileEffectOf(a) { const v = a && a.profileEffect; return PROFILE_EFFECTS.has(v) ? v : 'emerald'; }
function bannerImageOf(a) {
  const v = a && a.bannerImage;
  return typeof v === 'string' && v.startsWith('/avatars/') ? v : null;
}
function avatarOf(a) {
  const value = a && a.avatar;
  if (!value || typeof value !== 'string') return null;
  if (STOCK_AVATAR_RE.test(value)) return null;
  return value;
}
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
// Roles & approval: the provisioned owner is above admin. Legacy accounts
// (approved === undefined) count as approved; new signups start pending until
// the owner approves them in Settings → Admin apply.
function isApprovedAccount(a) { return !a || a.approved !== false; }
function isAdminAccount(a) { return !!a && (isOpenChatOwner(a) || a.isAdmin === true); }
function warnCountOf(a) { return Array.isArray(a?.warnings) ? a.warnings.length : 0; }
// Identity hashes stored on every account: sha256 of username (lowercased),
// email (lowercased), display name, and date of birth. Plaintext DOB is never
// kept — only its hash. (Email/username plaintext remains because the server
// must look accounts up and send mail; the hashes are the stored fingerprints.)
function sha256Hex(s) { return crypto.createHash('sha256').update(String(s)).digest('hex'); }
function applyIdentityHashes(a) {
  if (!a) return a;
  a.usernameHash = a.username ? sha256Hex(String(a.username).trim().toLowerCase()) : null;
  a.emailHash = a.email ? sha256Hex(String(a.email).trim().toLowerCase()) : null;
  a.nameHash = a.displayName ? sha256Hex(String(a.displayName).trim()) : null;
  if (a.dob) { a.dobHash = sha256Hex(String(a.dob).trim()); delete a.dob; }
  else if (!a.dobHash) a.dobHash = null;
  return a;
}
function warnLevelOf(a) {
  if (!Array.isArray(a?.warnings) || !a.warnings.length) return 0;
  return Math.max(0, ...a.warnings.map(w => Number(w?.level || 0)));
}
// Warning ladder: 1 = groups (user servers) only · 2 = DMs only ·
// 3 = 3h mute · 4 = 6h · 5 = 9h · 6 = 12h + account locked · 7 = 24h + locked.
const WARN_HOURS = { 3: 3, 4: 6, 5: 9, 6: 12, 7: 24 };
const WARN_MAX_LEVEL = 7;
function recomputeWarnEffects(a) {
  if (!Array.isArray(a.warnings)) a.warnings = [];
  let chat = 0, dm = 0, locked = 0;
  for (const w of a.warnings) {
    const until = Number(w?.muteUntil || 0);
    if (!until || until <= Date.now()) continue;
    chat = Math.max(chat, until); dm = Math.max(dm, until);
    if (Number(w.level) >= 6) locked = Math.max(locked, until);
  }
  a.chatMutedUntil = chat;
  a.dmMutedUntil = dm;
  a.accountLockedUntil = locked;
  return a;
}
function muteUntilOf(a) { return Math.max(Number(a?.chatMutedUntil || 0), Number(a?.dmMutedUntil || 0)) || 0; }
function cleanApplication(body) {
  const app = (body && typeof body === 'object') ? body.application : null;
  const why = String(app?.why || '').trim().slice(0, 1200);
  const rawAnswers = Array.isArray(app?.answers) ? app.answers : [];
  const answers = Array.from({ length: 12 }, (_, i) => String(rawAnswers[i] || '').trim().slice(0, 600));
  return { why, answers, status: 'pending', appliedAt: Date.now(), decidedAt: null, decidedBy: null };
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

// ---------- initial data seed for hosts without a disk ----------
const SEED_DATA_FILES = new Set([
  'accounts.json', 'accounts_archive.json', 'saved_udid_banned_users.json',
  'test-done.json', 'verification-challenges.json', 'chat.json',
  'server-config.json', 'user-groups.json', 'secrets.json', 'friends.json',
  'dm.json', 'dm-requests.json', 'notifications.json', 'saved-messages.json',
  'message-reports.json', 'bots.json', 'user-servers.json',
  'bug-hunters.json', 'bug-hunter-requests.json', 'bug-reports.json',
  'push-subscriptions.json', 'push-vapid.json',
]);
function seedDataFiles() {
  let encoded = String(process.env.OPENCHAT_SEED_DATA || '');
  for (let i = 1; encoded && process.env[`OPENCHAT_SEED_DATA_${i}`]; i++) {
    encoded += process.env[`OPENCHAT_SEED_DATA_${i}`];
  }
  if (!encoded.trim()) return;
  try {
    let buf = Buffer.from(encoded.trim(), 'base64');
    if (buf[0] === 0x1f && buf[1] === 0x8b) buf = zlib.gunzipSync(buf);
    const data = JSON.parse(buf.toString('utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid seed');
    const dir = path.dirname(ACCOUNTS_FILE);
    let count = 0;
    for (const [name, value] of Object.entries(data)) {
      if (!SEED_DATA_FILES.has(name)) continue;
      const file = path.join(dir, name);
      if (fs.existsSync(file)) continue;
      writeJson(file, value);
      count++;
    }
    if (count) console.log(`   Seeded ${count} data files from environment.`);
  } catch {
    throw new Error('OPENCHAT_SEED_DATA is invalid; refusing to start with missing data.');
  }
}
function seedAvatarFiles() {
  let encoded = String(process.env.OPENCHAT_SEED_AVATARS || '');
  for (let i = 1; encoded && process.env[`OPENCHAT_SEED_AVATARS_${i}`]; i++) {
    encoded += process.env[`OPENCHAT_SEED_AVATARS_${i}`];
  }
  if (!encoded.trim()) return;
  try {
    let buf = Buffer.from(encoded.trim(), 'base64');
    if (buf[0] === 0x1f && buf[1] === 0x8b) buf = zlib.gunzipSync(buf);
    const data = JSON.parse(buf.toString('utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid seed');
    fs.mkdirSync(AVATAR_DIR, { recursive: true });
    let count = 0;
    for (const [name, b64] of Object.entries(data)) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name) || name.includes('..')) continue;
      const file = path.join(AVATAR_DIR, name);
      if (fs.existsSync(file)) continue;
      fs.writeFileSync(file, Buffer.from(String(b64), 'base64'));
      count++;
    }
    if (count) console.log(`   Seeded ${count} avatar files from environment.`);
  } catch {
    throw new Error('OPENCHAT_SEED_AVATARS is invalid; refusing to start with missing avatars.');
  }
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
    avatar: avatarOf(a),
    avatarOutline: a.avatarOutline || 'none',
    profileEffect: profileEffectOf(a),
    strikeLevel: Number(a.strikeLevel || 0),
    appealSuccessPending: a.appealSuccessPending === true,
    // Account email addresses are private authentication data. Never include
    // them in API responses (including the owner profile).
    email: null,
    createdAt: a.createdAt,
    bio: a.bio || '',
    banner: a.banner || null,
    bannerImage: bannerImageOf(a),
    displayName: a.displayName || '',
    status: STATUSES.includes(a.status) ? a.status : 'online',
    customStatus: a.customStatus || '',
    playingGame: a.playingGame || null,
    customGames: Array.isArray(a.customGames) ? a.customGames : [],
    hasPassword: !!a.passwordHash,
    isOwner: isOpenChatOwner(a),
    isAdmin: a.isAdmin === true && !isOpenChatOwner(a),
    bugHunter: bugHunterLevel(a.id),
    avatarEmojis: Array.isArray(a.avatarEmojis) ? a.avatarEmojis.slice(0, 3) : [],
    adminSince: a.adminSince || null,
    warnCount: warnCountOf(a),
    warnLevel: warnLevelOf(a),
    local: a.local === true,
    mutedUntil: muteUntilOf(a),
    lockedUntil: Number(a.accountLockedUntil || 0),
    approved: isApprovedAccount(a),
    mustChangePassword: a.forcePasswordChange === true,
    isBot: a.isBot === true,
    brand: a.brand === true,
    ownerId: a.ownerId || null,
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
// Test-account tombstones: deleted test accounts refresh into a
// "test done by mrpower" page (same shell as the ban/appeal screen).
const TEST_DONE_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'test-done.json');
function loadTestDone() {
  const d = readJson(TEST_DONE_FILE, {});
  return d && Array.isArray(d.done) ? d.done : [];
}
function testDoneForUsername(name) {
  const key = String(name || '').trim().toLowerCase();
  return loadTestDone().find(t => t.usernameLower === key) || null;
}
function testDoneForTokenHash(hash) {
  if (!hash) return null;
  return loadTestDone().find(t => Array.isArray(t.sessionHashes) && t.sessionHashes.includes(hash)) || null;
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
  if (!token) return null;
  // Linked accounts (bots and brand accounts) sign in with the token from
  // bots.json. Each one has a normal account record in accounts.json, so
  // servers, friends, DMs and settings work the same way as any account.
  if (token.startsWith('ocbot_')) {
    const bot = loadBots().bots.find((b) => b.token === token);
    if (!bot) return null;
    const owner = db.accounts.find((a) => a.id === bot.ownerId);
    if (!owner || !isApprovedAccount(owner)) return null;
    let linked = db.accounts.find((a) => a.id === bot.id) || null;
    if (!linked) {
      linked = syncBotAccount(db, bot);
      saveDb(db);
    }
    return linked;
  }
  if (!/^[a-f0-9]{96}$/i.test(token)) return null;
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
  // Sliding renewal: an active session older than a day gets its 30-day clock
  // reset, so regularly-used logins never expire mid-session.
  if (typeof session === 'object' && Date.now() - session.createdAt > 24 * 60 * 60 * 1000) {
    session.createdAt = Date.now();
    try { saveDb(db); } catch {}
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
const ATTACHMENT_TMP_DIR = path.join(ATTACHMENT_DIR, '.tmp');
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024 * 1024;
const MB = 1024 * 1024;
const TIER1_MAX = 16 * MB;   // 0 B - 16 MB: MongoDB document (BinData)
const TIER2_MAX = 50 * MB;   // 16 MB - 50 MB: MongoDB GridFS (fs.files / fs.chunks)
const TIER3_MAX = 200 * MB;  // 50 MB - 200 MB: Catbox.moe
const GRIDFS_BUCKET = 'fs';
const ATTACHMENTS_COLLECTION = 'attachments';
const GOFILE_COLLECTION = 'gofile_links';
const GOFILE_LINKS_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'gofile-links.json');
const GOFILE_DUE_MS = 5 * 24 * 60 * 60 * 1000;
fs.mkdirSync(ATTACHMENT_DIR, { recursive: true });
fs.mkdirSync(ATTACHMENT_TMP_DIR, { recursive: true });
function validAttachment(value) {
  if (!value || typeof value !== 'object' || !/^[a-f0-9]{48}$/.test(String(value.id || ''))) return null;
  const id = String(value.id);
  const fileExists = fs.existsSync(path.join(ATTACHMENT_DIR, id));
  const meta = loadAttachmentMeta()[id];
  if (!fileExists && !meta) return null;
  const name = String(meta?.name || value.name || 'attachment').slice(0, 240);
  const type = String(meta?.type || value.type || 'application/octet-stream').slice(0, 120);
  const size = Math.max(0, Number(meta?.size ?? value.size) || 0);
  const tier = Number(meta?.tier) || 1;
  const url = meta?.url || `/api/attachments/${id}?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`;
  const out = { id, name, size, type, url, tier };
  if (tier === 4) { out.provider = 'gofile'; out.downloadPage = url; }
  return out;
}
// Wait for the MongoDB copy before confirming an attachment upload, so a
// Render restart right after the upload cannot lose the file.
async function waitForBinarySync(task, ms = 120000) {
  if (!task) return false;
  let timer;
  try {
    return await Promise.race([
      Promise.resolve(task).catch(() => false),
      new Promise((resolve) => { timer = setTimeout(() => resolve(false), ms); timer.unref?.(); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
const ATTACHMENT_META_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'attachments-meta.json');
function loadAttachmentMeta() {
  try {
    const data = readJson(ATTACHMENT_META_FILE, {});
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch { return {}; }
}
function rememberAttachment(id, meta) {
  try {
    const all = loadAttachmentMeta();
    all[id] = {
      name: String(meta.name || 'attachment').slice(0, 240),
      type: String(meta.type || 'application/octet-stream').slice(0, 120),
      size: Math.max(0, Number(meta.size) || 0),
      tier: Number(meta.tier) || 1,
      url: typeof meta.url === 'string' && meta.url ? meta.url : null,
      ownerId: meta.ownerId || null,
      createdAt: Number(meta.createdAt) || Date.now(),
    };
    const keys = Object.keys(all);
    if (keys.length > 2000) {
      keys.sort((a, b) => Number(all[a]?.createdAt || 0) - Number(all[b]?.createdAt || 0));
      for (const key of keys.slice(0, keys.length - 2000)) delete all[key];
    }
    writeJson(ATTACHMENT_META_FILE, all);
  } catch {}
}
function attachmentUrl(id, name, type) {
  return `/api/attachments/${id}?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`;
}
// Premade Giphy GIFs. Each entry is a known, safe Giphy ID.
const GIPHY_PREMADE = [
  { id: '3o6ZtaO9BZHcOjmErm', label: 'Happy dog' },
  { id: 'xT0xeJpnrWC4XWblEk', label: 'Mind blown' },
  { id: '3o7aCTfyhYawdOXcFW', label: 'Typing' },
  { id: '3o7TKSjRrfIPjeiVyM', label: 'Excited' },
  { id: '26tPplGWjN0xLybiU', label: 'Bart reaction' },
  { id: 'l0MYt5jPR6QX5pnqM', label: 'Office high five' },
  { id: '3oriO0OEd9QIDdllqo', label: 'Cozy kitten' },
  { id: 'JIX9t2j0ZTN9S', label: 'Cat on laptop' },
  { id: '26BRuo6sLetdllPAQ', label: 'Peeking' },
];
const GIPHY_MAX_BYTES = 20 * 1024 * 1024;
const GIPHY_ID_RE = /^[A-Za-z0-9]{5,40}$/;
const GIPHY_API_KEY = String(process.env.GIPHY_API_KEY || '').trim() || 'sXpGFDGZs0Dv1mmNFvYaGUvYwKX0PWIh';
const GIPHY_ALLOWED_RATINGS = new Set(['g', 'pg', 'pg-13']);
const GIPHY_PAGE_SIZE = 24;
const GIPHY_MAX_OFFSET = 4999;
const giphySendRateLimit = signedInRateLimit('giphy-send', 30, 60 * 1000);
const giphySearchRateLimit = signedInRateLimit('giphy-search', 60, 60 * 1000);
function giphyGifFromItem(item) {
  const id = String(item?.id || '');
  if (!GIPHY_ID_RE.test(id)) return null;
  const rating = String(item?.rating || 'pg-13').toLowerCase();
  if (!GIPHY_ALLOWED_RATINGS.has(rating)) return null;
  const label = String(item?.title || '').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Giphy GIF';
  return { id, label, preview: `https://media.giphy.com/media/${id}/100w.gif` };
}
app.get('/api/giphy/premade', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  res.json({ success: true, gifs: GIPHY_PREMADE.map(g => ({
    id: g.id, label: g.label, preview: `https://media.giphy.com/media/${g.id}/100w.gif`,
  })) });
});
app.get('/api/giphy/search', giphySearchRateLimit, async (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const q = String(req.query.q || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!q) return res.status(400).json({ success: false, message: 'Type something to search for.' });
  const offset = Math.max(0, Math.min(GIPHY_MAX_OFFSET, Number.parseInt(req.query.offset, 10) || 0));
  try {
    const url = new URL('https://api.giphy.com/v1/gifs/search');
    url.searchParams.set('api_key', GIPHY_API_KEY);
    url.searchParams.set('q', q);
    url.searchParams.set('limit', String(GIPHY_PAGE_SIZE));
    url.searchParams.set('offset', String(offset));
    url.searchParams.set('rating', 'pg-13');
    url.searchParams.set('lang', 'en');
    const response = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { Accept: 'application/json' } });
    if (!response.ok) return res.status(502).json({ success: false, message: 'Giphy search is not available right now.' });
    const payload = await response.json();
    const gifs = (Array.isArray(payload?.data) ? payload.data : []).map(giphyGifFromItem).filter(Boolean);
    const pagination = payload?.pagination || {};
    const count = Number(pagination.count) || gifs.length;
    const total = Number(pagination.total_count) || 0;
    const nextOffset = offset + count;
    res.json({ success: true, gifs, nextOffset, hasMore: count > 0 && nextOffset < Math.min(total, GIPHY_MAX_OFFSET) });
  } catch {
    res.status(502).json({ success: false, message: 'Giphy search is not available right now.' });
  }
});
app.post('/api/giphy/send', giphySendRateLimit, express.json({ limit: '4kb' }), async (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const gifId = String(req.body?.id || '');
  const gif = GIPHY_PREMADE.find(g => g.id === gifId) || (GIPHY_ID_RE.test(gifId) ? { id: gifId, label: 'Giphy GIF' } : null);
  if (!gif) return res.status(400).json({ success: false, message: 'Unknown GIF.' });
  try {
    const response = await fetch(`https://media.giphy.com/media/${gif.id}/giphy.gif`, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) return res.status(502).json({ success: false, message: 'Giphy could not load that GIF.' });
    const declared = Number(response.headers.get('content-length') || 0);
    if (declared > GIPHY_MAX_BYTES) return res.status(413).json({ success: false, message: 'That GIF is too large.' });
    const buf = Buffer.from(await response.arrayBuffer());
    if (!buf.length || buf.length > GIPHY_MAX_BYTES) return res.status(413).json({ success: false, message: 'That GIF is too large.' });
    if (!['GIF87a', 'GIF89a'].includes(buf.toString('ascii', 0, 6))) return res.status(502).json({ success: false, message: 'Giphy sent an invalid GIF.' });
    const attId = crypto.randomBytes(24).toString('hex');
    const attFile = path.join(ATTACHMENT_DIR, attId);
    fs.writeFileSync(attFile, buf, { mode: 0o600, flag: 'wx' });
    await waitForBinarySync(scheduleBinaryFileSync(attFile));
    const name = `giphy-${gif.id}.gif`;
    rememberAttachment(attId, { name, type: 'image/gif', size: buf.length, tier: 1, ownerId: me.id, createdAt: Date.now(), url: attachmentUrl(attId, name, 'image/gif') });
    res.json({ success: true, attachment: { id: attId, name, size: buf.length, type: 'image/gif', url: attachmentUrl(attId, name, 'image/gif'), tier: 1 } });
  } catch {
    res.status(502).json({ success: false, message: 'Giphy is not available right now.' });
  }
});
// ---------- 4-tier attachment storage helpers ----------
// Stream low-memory multipart uploads from a temp file to an external host.
function waitForHttpDrain(req) {
  return new Promise((resolve, reject) => {
    const onDrain = () => { req.off('error', onError); req.off('close', onClose); resolve(); };
    const onError = (err) => { req.off('drain', onDrain); req.off('close', onClose); reject(err); };
    const onClose = () => { req.off('drain', onDrain); req.off('error', onError); reject(new Error('Upload stream closed early.')); };
    req.once('drain', onDrain);
    req.once('error', onError);
    req.once('close', onClose);
  });
}
function uploadFileMultipart(uploadUrl, file, filename, type, fields = {}, fieldName = 'file') {
  return new Promise((resolve, reject) => {
    let fileSize;
    try { fileSize = fs.statSync(file).size; } catch (err) { reject(err); return; }
    let u;
    try { u = new URL(uploadUrl); } catch (err) { reject(err); return; }
    const boundary = `----OpenChat${crypto.randomBytes(16).toString('hex')}`;
    const safeName = String(filename || 'file').replace(/["\r\n]/g, '_').slice(0, 200);
    const head = [];
    for (const [key, value] of Object.entries(fields)) {
      head.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`));
    }
    head.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${safeName}"\r\nContent-Type: ${type || 'application/octet-stream'}\r\n\r\n`));
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
    const contentLength = head.reduce((n, b) => n + b.length, 0) + fileSize + tail.length;
    const mod = u.protocol === 'http:' ? http : https;
    const req = mod.request(u, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': String(contentLength),
        'Accept': 'application/json, text/plain, */*',
        'User-Agent': 'OpenChat/2.0 (+https://openchat-pjym.onrender.com)',
      },
      timeout: 30 * 60 * 1000,
    }, (res) => {
      const chunks = [];
      let total = 0;
      res.on('data', (chunk) => {
        total += chunk.length;
        if (total <= 512 * 1024) chunks.push(chunk);
      });
      res.on('end', () => resolve({ status: res.statusCode || 0, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('Upload to file host timed out.')));
    req.on('error', reject);
    (async () => {
      try {
        for (const part of head) { if (!req.write(part)) await waitForHttpDrain(req); }
        const src = fs.createReadStream(file);
        for await (const chunk of src) { if (!req.write(chunk)) await waitForHttpDrain(req); }
        req.end(tail);
      } catch (err) {
        req.destroy(err);
      }
    })();
  });
}
function gridFsUploadFile(bucket, file, filename, metadata) {
  return new Promise((resolve, reject) => {
    const src = fs.createReadStream(file);
    const dst = bucket.openUploadStream(filename, { metadata });
    let done = false;
    const fail = (err) => {
      if (done) return;
      done = true;
      src.destroy();
      try { dst.abort(); } catch {}
      reject(err);
    };
    src.on('error', fail);
    dst.on('error', fail);
    dst.on('finish', () => { if (!done) { done = true; resolve(dst.id); } });
    src.pipe(dst);
  });
}
function loadGofileLinks() {
  try {
    const data = readJson(GOFILE_LINKS_FILE, {});
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch { return {}; }
}
async function getAttachmentRecord(id) {
  const db = getMongoDb();
  if (db) {
    try {
      const doc = await db.collection(ATTACHMENTS_COLLECTION).findOne({ _id: id });
      if (doc) return doc;
    } catch {}
  }
  const meta = loadAttachmentMeta()[id];
  if (meta) return { _id: id, ...meta, tier: Number(meta.tier) || 1, url: meta.url || attachmentUrl(id, meta.name || 'attachment', meta.type || 'application/octet-stream') };
  return null;
}
async function storeUploadedAttachment({ id, tmpFile, size, name, type, ownerId }) {
  const base = { _id: id, name, type, size, ownerId, createdAt: new Date() };
  const db = getMongoDb();
  const cols = db ? db.collection(ATTACHMENTS_COLLECTION) : null;
  const publicUrl = `/api/attachments/${id}?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`;
  let tier = 1;
  if (size > TIER3_MAX) tier = 4;
  else if (size > TIER2_MAX) tier = 3;
  else if (size > TIER1_MAX) tier = 2;

  if (tier === 1) {
    if (!cols) {
      const target = path.join(ATTACHMENT_DIR, id);
      await fs.promises.copyFile(tmpFile, target);
      await waitForBinarySync(scheduleBinaryFileSync(target));
      return { id, name, size, type, url: publicUrl, tier: 1 };
    }
    const data = await fs.promises.readFile(tmpFile); // at most 16 MB
    await cols.insertOne({ ...base, tier: 1, data });
    return { id, name, size, type, url: publicUrl, tier: 1 };
  }

  if (tier === 2) {
    const bucket = getGridFSBucket(GRIDFS_BUCKET);
    if (!cols || !bucket) {
      // MongoDB is not configured: keep the file on local disk.
      const target = path.join(ATTACHMENT_DIR, id);
      await fs.promises.copyFile(tmpFile, target);
      await waitForBinarySync(scheduleBinaryFileSync(target));
      return { id, name, size, type, url: publicUrl, tier: 2 };
    }
    const gridfsId = await gridFsUploadFile(bucket, tmpFile, `attachments/${id}`, { attachmentId: id, name, type, ownerId });
    await cols.insertOne({ ...base, tier: 2, gridfsId });
    const url = `/api/files/gridfs/${id}?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`;
    return { id, name, size, type, url, tier: 2 };
  }

  if (tier === 3) {
    const result = await uploadFileMultipart('https://catbox.moe/user/api.php', tmpFile, name, type, { reqtype: 'fileupload' }, 'file');
    const link = String(result.body || '').trim();
    if (result.status < 200 || result.status >= 300 || !/^https:\/\/files\.catbox\.moe\/[A-Za-z0-9._-]+$/i.test(link)) {
      throw new Error(`Catbox upload failed (HTTP ${result.status}).`);
    }
    if (cols) await cols.insertOne({ ...base, tier: 3, provider: 'catbox', url: link });
    return { id, name, size, type, url: link, tier: 3 };
  }

  // Tier 4: Gofile guest API. The temp file streams from disk, never memory.
  const result = await uploadFileMultipart('https://upload.gofile.io/uploadfile', tmpFile, name, type, {}, 'file');
  let payload = null;
  try { payload = JSON.parse(result.body || '{}'); } catch {}
  const data = payload && payload.data && typeof payload.data === 'object' ? payload.data : null;
  const downloadPage = data ? String(data.downloadPage || '') : '';
  const fileId = data ? String(data.id || data.fileId || '') : '';
  const parentFolder = data ? String(data.parentFolder || '') : '';
  const guestToken = data ? String(data.guestToken || '') : String(payload?.guestToken || '');
  if (!payload || String(payload.status || '').toLowerCase() !== 'ok' || !downloadPage || !fileId) {
    throw new Error(`Gofile upload failed (HTTP ${result.status}).`);
  }
  const now = new Date();
  if (cols) await cols.insertOne({ ...base, tier: 4, provider: 'gofile', url: downloadPage, downloadPage, fileId, parentFolder });
  if (db) {
    try {
      await db.collection(GOFILE_COLLECTION).insertOne({
        _id: id, attachmentId: id, fileId, parentFolder, guestToken, downloadPage,
        name, type, size, ownerId, uploadedAt: now, lastPingedAt: now,
      });
    } catch (err) { console.error('Gofile link save failed:', err?.message || err); }
  }
  try {
    const all = loadGofileLinks();
    all[id] = {
      _id: id, attachmentId: id, fileId, parentFolder, guestToken, downloadPage,
      name, type, size, ownerId, uploadedAt: now.toISOString(), lastPingedAt: now.toISOString(),
    };
    writeJson(GOFILE_LINKS_FILE, all);
  } catch {}
  return { id, name, size, type, url: downloadPage, downloadPage, tier: 4, provider: 'gofile' };
}

// Stream attachment bytes to a temp file first, then route by size tier:
// 0-16 MB -> MongoDB document, 16-50 MB -> GridFS, 50-200 MB -> Catbox, >200 MB -> Gofile.
app.post('/api/attachments', (req, res, next) => {
  const actor = actorUser(req, res); if (!actor) return;
  const me = actor.account;
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > MAX_ATTACHMENT_BYTES) return res.status(413).json({ success: false, message: 'Files must be 5 GB or smaller.' });
  const name = path.basename(String(req.query.name || 'attachment')).replace(/[\r\n\0]/g, '_').slice(0, 240) || 'attachment';
  const id = crypto.randomBytes(24).toString('hex');
  const tmpFile = path.join(ATTACHMENT_TMP_DIR, `${id}.upload`);
  const out = fs.createWriteStream(tmpFile, { flags: 'wx', mode: 0o600 });
  let size = 0, failed = false;
  req.on('data', chunk => {
    size += chunk.length;
    if (size > MAX_ATTACHMENT_BYTES && !failed) { failed = true; req.unpipe(out); out.end(); }
  });
  out.on('error', err => { if (!failed) next(err); });
  out.on('finish', async () => {
    try {
      if (failed) {
        if (!res.headersSent) res.status(413).json({ success: false, message: 'Files must be 5 GB or smaller.' });
        return;
      }
      const type = String(req.headers['content-type'] || 'application/octet-stream').slice(0, 120);
      const attachment = await storeUploadedAttachment({ id, tmpFile, size, name, type, ownerId: me.id });
      rememberAttachment(id, {
        name, type, size, ownerId: me.id, createdAt: Date.now(), tier: attachment.tier, url: attachment.url,
      });
      if (!res.headersSent) res.json({ success: true, attachment });
    } catch (err) {
      console.error('Attachment upload failed:', err?.message || err);
      if (!res.headersSent) res.status(502).json({ success: false, message: 'Upload failed. The file host did not accept the file.' });
    } finally {
      try { if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile); } catch {}
    }
  });
  req.pipe(out);
});
// Attachment API: list your uploads, read metadata, and delete files.
app.get('/api/attachments', (req, res) => {
  const actor = actorUser(req, res); if (!actor) return;
  const me = actor.account;
  const meta = loadAttachmentMeta();
  const limit = Math.max(1, Math.min(200, Number.parseInt(req.query.limit, 10) || 100));
  const attachments = Object.entries(meta)
    .filter(([id, item]) => /^[a-f0-9]{48}$/.test(id) && item && item.ownerId === me.id)
    .map(([id, item]) => {
      let size = Math.max(0, Number(item.size) || 0);
      try { size = fs.statSync(path.join(ATTACHMENT_DIR, id)).size; } catch {}
      const name = item.name || 'attachment';
      const type = item.type || 'application/octet-stream';
      return { id, name, size, type, tier: Number(item.tier) || 1, url: item.url || attachmentUrl(id, name, type), createdAt: item.createdAt || null };
    })
    .filter(Boolean)
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
    .slice(0, limit);
  res.json({ success: true, attachments });
});
app.get('/api/attachments/:id/info', async (req, res) => {
  const id = String(req.params.id || '');
  if (!/^[a-f0-9]{48}$/.test(id)) return res.status(404).json({ success: false, message: 'Attachment not found.' });
  const file = path.join(ATTACHMENT_DIR, id);
  if (!fs.existsSync(file)) await restoreBinaryFile(file);
  const meta = loadAttachmentMeta()[id] || {};
  let size;
  try { size = fs.statSync(file).size; } catch {}
  let record = null;
  if (size === undefined) {
    record = await getAttachmentRecord(id);
    if (!record) return res.status(404).json({ success: false, message: 'Attachment not found.' });
    size = Math.max(0, Number(record.size) || 0);
  }
  const name = String(meta.name || record?.name || req.query.name || 'attachment').slice(0, 240);
  const type = String(meta.type || record?.type || req.query.type || 'application/octet-stream').slice(0, 120);
  const url = meta.url || record?.url || attachmentUrl(id, name, type);
  const tier = Number(meta.tier || record?.tier) || 1;
  res.json({ success: true, attachment: { id, name, size, type, url, tier, createdAt: meta.createdAt || record?.createdAt || null } });
});
app.delete('/api/attachments/:id', async (req, res) => {
  const actor = actorUser(req, res); if (!actor) return;
  const me = actor.account;
  const id = String(req.params.id || '');
  if (!/^[a-f0-9]{48}$/.test(id)) return res.status(404).json({ success: false, message: 'Attachment not found.' });
  const file = path.join(ATTACHMENT_DIR, id);
  let exists = true;
  try { fs.statSync(file); } catch { exists = false; }
  const meta = loadAttachmentMeta();
  const item = meta[id];
  const record = exists && !item ? null : await getAttachmentRecord(id);
  const ownerId = item?.ownerId || record?.ownerId || null;
  if (!exists && !item && !record) return res.status(404).json({ success: false, message: 'Attachment not found.' });
  if (!isAdminAccount(me) && ownerId !== me.id) return res.status(403).json({ success: false, message: 'You can only delete your own attachments.' });
  try { if (exists) fs.unlinkSync(file); } catch {}
  deleteBinaryFile(file);
  const db = getMongoDb();
  if (db) {
    try {
      const doc = record || await db.collection(ATTACHMENTS_COLLECTION).findOne({ _id: id });
      if (doc?.gridfsId) {
        const bucket = getGridFSBucket(GRIDFS_BUCKET);
        if (bucket) { try { await bucket.delete(new ObjectId(String(doc.gridfsId))); } catch {} }
      }
      await db.collection(ATTACHMENTS_COLLECTION).deleteOne({ _id: id });
      if (doc?.tier === 4) await db.collection(GOFILE_COLLECTION).deleteOne({ _id: id });
    } catch (err) { console.error('Attachment delete failed:', err?.message || err); }
  }
  if (item) { delete meta[id]; try { writeJson(ATTACHMENT_META_FILE, meta); } catch {} }
  try {
    const links = loadGofileLinks();
    if (links[id]) { delete links[id]; writeJson(GOFILE_LINKS_FILE, links); }
  } catch {}
  res.json({ success: true });
});
// Single "bytes=a-b" range -> {start,end}, or null when it cannot be satisfied.
function parseByteRange(header, total) {
  const m = /^bytes=(\d*)-(\d*)$/i.exec(String(header || '').trim());
  if (!m || (m[1] === '' && m[2] === '') || total <= 0) return null;
  let start, end;
  if (m[1] === '') {
    const n = Number(m[2]);
    if (!(n > 0)) return null;
    start = Math.max(0, total - n); end = total - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? total - 1 : Math.min(Number(m[2]), total - 1);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) return null;
  return { start, end };
}
function setAttachmentHeaders(req, res, name, type, total) {
  const inline = /^(image\/(png|jpeg|gif|webp|avif|bmp)|video\/[a-z0-9.+-]+|audio\/[a-z0-9.+-]+)$/i.test(type);
  res.setHeader('Content-Type', inline ? type : 'application/octet-stream');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${name}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // Range support lets the video player seek and start playing before the file has downloaded.
  res.setHeader('Accept-Ranges', 'bytes');
  let start = 0, end = total - 1;
  const rangeHeader = req.headers.range;
  if (rangeHeader && /^bytes=/i.test(rangeHeader) && !rangeHeader.includes(',')) {
    const r = parseByteRange(rangeHeader, total);
    if (!r) { res.setHeader('Content-Range', `bytes */${total}`); res.status(416); return null; }
    start = r.start; end = r.end;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
  }
  res.setHeader('Content-Length', total ? end - start + 1 : 0);
  return { start, end };
}
async function streamGridfsAttachment(req, res, gridfsId, name, type) {
  const bucket = getGridFSBucket(GRIDFS_BUCKET);
  if (!bucket) { res.status(404).end(); return; }
  let gid;
  try { gid = gridfsId instanceof ObjectId ? gridfsId : new ObjectId(String(gridfsId)); } catch { res.status(404).end(); return; }
  let info;
  try { info = (await bucket.find({ _id: gid }).limit(1).toArray())[0]; } catch {}
  if (!info) { res.status(404).end(); return; }
  const total = Number(info.length) || 0;
  const range = setAttachmentHeaders(req, res, name, type, total);
  if (!range) return res.end();
  if (req.method === 'HEAD' || !total) return res.end();
  const stream = bucket.openDownloadStream(gid, { start: range.start, end: range.end + 1 });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}
app.get('/api/attachments/:id', async (req, res) => {
  if (!/^[a-f0-9]{48}$/.test(req.params.id)) return res.status(404).end();
  const id = req.params.id;
  const name = String(req.query.name || 'attachment').replace(/[\r\n"\\]/g, '_').slice(0, 240);
  const requestedType = String(req.query.type || 'application/octet-stream').slice(0, 120);
  const file = path.join(ATTACHMENT_DIR, id);
  if (!fs.existsSync(file)) await restoreBinaryFile(file);
  let total = -1;
  try { total = fs.statSync(file).size; } catch {}
  if (total >= 0) {
    const range = setAttachmentHeaders(req, res, name, requestedType, total);
    if (!range) return res.end();
    if (req.method === 'HEAD' || !total) return res.end();
    const stream = fs.createReadStream(file, { start: range.start, end: range.end });
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
    return;
  }
  const record = await getAttachmentRecord(id);
  if (!record) return res.status(404).end();
  if (record.tier === 2 && record.gridfsId) {
    const recName = String(record.name || name).replace(/[\r\n"\\]/g, '_').slice(0, 240);
    const recType = String(record.type || requestedType).slice(0, 120);
    return streamGridfsAttachment(req, res, record.gridfsId, recName, recType);
  }
  if (record.tier === 1 && record.data) {
    const buf = Buffer.isBuffer(record.data) ? record.data : Buffer.from(record.data.buffer || record.data);
    const range = setAttachmentHeaders(req, res, name, requestedType, buf.length);
    if (!range) return res.end();
    if (req.method === 'HEAD' || !buf.length) return res.end();
    return res.end(buf.subarray(range.start, range.end + 1));
  }
  if ((record.tier === 3 || record.tier === 4) && record.url) return res.redirect(302, record.url);
  return res.status(404).end();
});
// GridFS streaming endpoint for Tier 2 uploads (16 MB - 50 MB).
app.get('/api/files/gridfs/:id', async (req, res) => {
  if (!/^[a-f0-9]{48}$/.test(req.params.id)) return res.status(404).end();
  const id = req.params.id;
  const record = await getAttachmentRecord(id);
  const name = String(req.query.name || record?.name || 'attachment').replace(/[\r\n"\\]/g, '_').slice(0, 240);
  const type = String(req.query.type || record?.type || 'application/octet-stream').slice(0, 120);
  if (record && record.tier === 2 && record.gridfsId) return streamGridfsAttachment(req, res, record.gridfsId, name, type);
  const bucket = getGridFSBucket(GRIDFS_BUCKET);
  if (!bucket) return res.status(404).end();
  try {
    const docs = await bucket.find({ filename: `attachments/${id}` }).sort({ uploadDate: -1 }).limit(1).toArray();
    if (docs[0]) return streamGridfsAttachment(req, res, docs[0]._id, name, type);
  } catch {}
  return res.status(404).end();
});
// ---------- Gofile keep-alive worker API (ADMIN_SECRET protected) ----------
function gofileAdminSecretOk(req) {
  const secret = String(process.env.ADMIN_SECRET || '').trim();
  if (!secret) return false;
  let given = '';
  for (const h of ['admin_secret', 'admin-secret', 'x-admin-secret']) {
    if (req.headers[h]) { given = String(req.headers[h]).trim(); break; }
  }
  if (!given) given = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!given || given.length !== secret.length) return false;
  try { return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret)); } catch { return false; }
}
function requireGofileAdmin(req, res) {
  if (!String(process.env.ADMIN_SECRET || '').trim()) {
    res.status(503).json({ success: false, message: 'ADMIN_SECRET is not configured on the server.' });
    return false;
  }
  if (!gofileAdminSecretOk(req)) {
    res.status(401).json({ success: false, message: 'Unauthorized.' });
    return false;
  }
  return true;
}
function gofilePublic(doc) {
  return {
    id: String(doc._id ?? doc.id ?? ''),
    fileId: doc.fileId || '',
    parentFolder: doc.parentFolder || '',
    guestToken: doc.guestToken || '',
    downloadPage: doc.downloadPage || '',
    name: doc.name || 'attachment',
    type: doc.type || 'application/octet-stream',
    size: Number(doc.size) || 0,
    uploadedAt: doc.uploadedAt || null,
    lastPingedAt: doc.lastPingedAt || null,
  };
}
app.get('/api/gofile/due', async (req, res) => {
  if (!requireGofileAdmin(req, res)) return;
  const cutoff = Date.now() - GOFILE_DUE_MS;
  const byId = new Map();
  const db = getMongoDb();
  if (db) {
    try {
      const docs = await db.collection(GOFILE_COLLECTION).find({
        $or: [
          { lastPingedAt: { $lt: new Date(cutoff) } },
          { lastPingedAt: null },
          { lastPingedAt: { $exists: false } },
        ],
      }).toArray();
      for (const doc of docs) byId.set(String(doc._id), gofilePublic(doc));
    } catch (err) { console.error('Gofile due query failed:', err?.message || err); }
  }
  for (const [key, doc] of Object.entries(loadGofileLinks())) {
    if (!doc || typeof doc !== 'object' || byId.has(key)) continue;
    const lp = doc.lastPingedAt ? new Date(doc.lastPingedAt).getTime() : 0;
    if (!Number.isFinite(lp) || lp < cutoff) byId.set(key, gofilePublic({ ...doc, _id: key }));
  }
  const due = [...byId.values()];
  res.json({ success: true, due, links: due, count: due.length });
});
app.post('/api/gofile/pinged/:id', async (req, res) => {
  if (!requireGofileAdmin(req, res)) return;
  const id = String(req.params.id || '').trim();
  if (!id || id.length > 100 || !/^[A-Za-z0-9._:-]+$/.test(id)) return res.status(400).json({ success: false, message: 'Bad link id.' });
  const now = new Date();
  let updated = false;
  const db = getMongoDb();
  if (db) {
    try {
      const r = await db.collection(GOFILE_COLLECTION).updateOne({ _id: id }, { $set: { lastPingedAt: now, updatedAt: now } });
      if (r.matchedCount) updated = true;
      else {
        const r2 = await db.collection(GOFILE_COLLECTION).updateOne({ fileId: id }, { $set: { lastPingedAt: now, updatedAt: now } });
        if (r2.matchedCount) updated = true;
      }
    } catch (err) { console.error('Gofile ping update failed:', err?.message || err); }
  }
  try {
    const all = loadGofileLinks();
    let key = all[id] ? id : Object.keys(all).find(k => all[k]?.fileId === id);
    if (key) { all[key].lastPingedAt = now.toISOString(); all[key].updatedAt = now.toISOString(); writeJson(GOFILE_LINKS_FILE, all); updated = true; }
  } catch {}
  if (!updated) return res.status(404).json({ success: false, message: 'Gofile link not found.' });
  res.json({ success: true, id, lastPingedAt: now.toISOString() });
});
// Image uploads are bounded separately; all other JSON bodies stay small.
app.use('/api/account/avatar', express.json({ limit: '700kb' }));
app.use('/api/account/banner', express.json({ limit: '1600kb' }));
app.use('/api/server/config', express.json({ limit: '700kb' }));
app.use('/api/servers', express.json({ limit: '800kb' }));
app.use('/api/bughunter/reports', express.json({ limit: '13mb' }));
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
const CHALLENGES_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'verification-challenges.json');
function saveChallenges() {
  try { writeJson(CHALLENGES_FILE, Object.fromEntries(emailVerificationChallenges)); } catch {}
}
function loadChallenges() {
  try {
    const d = readJson(CHALLENGES_FILE, {});
    const now = Date.now();
    for (const [id, ch] of Object.entries(d || {})) {
      if (ch && ch.expiresAt > now && ch.digest) emailVerificationChallenges.set(id, ch);
    }
  } catch {}
}
loadChallenges();
setInterval(saveChallenges, 3000).unref?.();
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
function emailConfigured() {
  return !!(String(process.env.BREVO_API_KEY || '').trim() || process.env.OPENCHAT_GMAIL_APP_PASSWORD);
}
function verificationEmailHtml(code) {
  const safeCode = String(code).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return `<!doctype html><html lang="en"><body style="margin:0;background:#0c1020;color:#edf0ff;font-family:Arial,Helvetica,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#0c1020;padding:36px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;background:#151a2b;border:1px solid #2a3150;border-radius:20px;overflow:hidden"><tr><td style="padding:28px 32px 22px;border-bottom:1px solid #2a3150"><div style="font-size:13px;letter-spacing:2px;font-weight:bold;color:#9eabff">OPENCHAT</div><h1 style="margin:16px 0 0;font-size:25px;line-height:1.25;color:#fff">Verify your email</h1></td></tr><tr><td style="padding:28px 32px 32px"><p style="margin:0 0 18px;color:#c8cde0;font-size:15px;line-height:1.65">Enter this one-time code in OpenChat to continue:</p><div style="padding:20px 12px;text-align:center;border-radius:14px;background:#202744;border:1px solid #38436f;color:#fff;font-size:34px;letter-spacing:10px;font-weight:bold">${safeCode}</div><p style="margin:18px 0 0;color:#aeb6cf;font-size:14px;line-height:1.65">This code expires in <strong style="color:#edf0ff">10 minutes</strong>. Do not share it with anyone.</p><p style="margin:18px 0 0;color:#8992ac;font-size:13px;line-height:1.6">If you did not request this code, you can ignore this email.</p></td></tr></table></td></tr></table></body></html>`;
}
async function sendVerificationEmailBrevo(email, code) {
  const apiKey = String(process.env.BREVO_API_KEY || '').trim();
  if (!apiKey) throw new Error('Email API key is not configured.');
  const senderEmail = String(process.env.OPENCHAT_EMAIL_FROM || VERIFICATION_SENDER_EMAIL).trim();
  const senderName = String(process.env.OPENCHAT_EMAIL_FROM_NAME || VERIFICATION_SENDER_NAME).trim();
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: senderEmail, name: senderName },
      to: [{ email }],
      subject: `OpenChat Verification Code Is ${code}`,
      htmlContent: verificationEmailHtml(code),
      textContent: `Your OpenChat verification code is ${code}.\n\nIt expires in 10 minutes. If you did not request this code, you can ignore this email.\nDo not share this code with anyone.`,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Email API failed (${response.status}).`);
}
async function sendVerificationEmail(email, code) {
  if (String(process.env.BREVO_API_KEY || '').trim()) return sendVerificationEmailBrevo(email, code);
  const onRender = !!(process.env.RENDER || process.env.RENDER_SERVICE_ID);
  if (onRender) {
    // Render free web services block outbound SMTP ports. Save the message in
    // MongoDB so the local email relay on the owner's PC can send it via Gmail.
    if (!mongoReady()) throw new Error('Email queue is not ready.');
    await queueEmailOutbox({ to: email, code, kind: 'verification', expiresAt: new Date(Date.now() + 15 * 60 * 1000) });
    return;
  }
  return new Promise((resolve, reject) => {
    if (!emailConfigured()) return reject(new Error('Verification email is not configured. Set BREVO_API_KEY or OPENCHAT_GMAIL_APP_PASSWORD.'));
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
  emailVerificationChallenges.set(id, { accountId: account.id, email, pendingAccount, code, salt, digest: crypto.scryptSync(code, salt, 32).toString('hex'), attempts: 0, expiresAt: Date.now() + VERIFICATION_TTL_MS });
  saveChallenges();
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

const TERMS_VERSION = '2026-12-16';
function ageFromDob(dobRaw) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(dobRaw || '').trim());
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const dob = new Date(Date.UTC(y, mo - 1, d));
  if (dob.getUTCFullYear() !== y || dob.getUTCMonth() !== mo - 1 || dob.getUTCDate() !== d) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - y;
  const md = now.getUTCMonth() - (mo - 1);
  if (md < 0 || (md === 0 && now.getUTCDate() < d)) age--;
  return age;
}
app.post('/api/auth/register', registerRateLimit, async (req, res) => {
  if (process.env.ALLOW_PUBLIC_REGISTRATION === 'false') return res.status(403).json({ success: false, message: 'Public registration is disabled.' });
  const { username, password } = req.body ?? {};
  // Email is optional. With one, the account is verified by a code; without
  // one, the account is created immediately.
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (email && !validEmail(email)) return res.status(400).json({ success:false, message:'Enter a valid email address or leave it blank.' });
  if (email && !emailConfigured()) return res.status(503).json({ success:false, message:'Email verification is not configured on this server. Leave the email blank to sign up without one.' });
  const clean = String(username ?? '').trim();
  const nameErr = checkUsername(clean);
  if (nameErr) return res.status(400).json({ success: false, message: nameErr });
  if (clean.toLowerCase() === OPENCHAT_OWNER_USERNAME)
    return res.status(403).json({ success: false, message: 'MrTristin is reserved for the provisioned OpenChat owner account.' });
  if (typeof password !== 'string' || password.length < 12 || password.length > 128)
    return res.status(400).json({ success: false, message: 'Password must be 12–128 characters.' });
  if (req.body?.acceptTerms !== true)
    return res.status(400).json({ success: false, message: 'You must accept the Terms of Service and Privacy Policy to create an account.' });
  const dobRaw = String(req.body?.dob || '').trim();
  if (!dobRaw && req.body?.age13 !== true)
    return res.status(400).json({ success: false, message: 'You must confirm that you are at least 13 years old to create an account.' });
  if (dobRaw) {
    const age = ageFromDob(dobRaw);
    if (age === null) return res.status(400).json({ success: false, message: 'Enter a valid date of birth.' });
    if (age < 13) return res.status(403).json({ success: false, message: 'You must be at least 13 years old to use OpenChat.' });
  }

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
  if (email && db.accounts.some(a => String(a.email || '').toLowerCase() === email))
    return res.status(409).json({ success:false, message:'That email is already linked to an OpenChat account.' });

  const salt = crypto.randomBytes(16).toString('hex');
  const account = {
    id: `acct-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    username: clean,
    discriminator: String(Math.floor(1000 + Math.random() * 9000)),
    avatar: DEFAULT_AVATAR,
    salt,
    passwordHash: hashPassword(password, salt),
    email: email || null,
    emailVerified: false,
    displayName: String(req.body?.displayName || '').trim().slice(0, 32),
    dob: String(req.body?.dob || '').trim().slice(0, 20) || null,
    termsAcceptedAt: Date.now(),
    termsVersion: TERMS_VERSION,
    age13Confirmed: true,
    createdAt: Date.now(),
    approved: true,
    isAdmin: false,
    adminSince: null,
    warnings: [],
    application: null,
    deviceIds: requestDeviceId(req) ? [requestDeviceId(req)] : [],
  };
  applyIdentityHashes(account);
  const circumvention = circumventionMatch(clean, requestDeviceId(req), archived);
  if (circumvention) {
    const reason = circumvention.kind === 'device' ? 'Registration attempted from a device previously used by a banned account.' : `Username closely matches banned account ${circumvention.account.username}.`;
    archiveNewAccount(account, reason, circumvention.account || null);
    return res.status(403).json({ success: false, banned: true, username: clean, reason, message: 'This account was banned for ban circumvention.' });
  }
  if (!email) {
    // Signups are free: the account can join and use OpenChat immediately.
    // Approval only gates the admin role (Settings → Admin apply).
    db.accounts.push(account);
    const token = issueToken(db, account.id);
    saveDb(db);
    announceJoin(account);
    return res.json({ success:true, token, user:publicAccount(account) });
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
  if (email && !validEmail(email))
    return res.status(400).json({ success:false, message:'Enter a valid email address or leave it blank.' });
  const archivedAccount = archived.accounts.find(a => String(a.username || '').toLowerCase() === clean.toLowerCase());
  const td = testDoneForUsername(clean);
  if (td) return res.status(403).json({ success: false, testDone: true, username: td.username, message: 'test done by mrpower' });
  if (archivedAccount && !isOpenChatOwner(account))
    return res.status(403).json({ success: false, banned: true, username: clean, reason: archivedAccount.banReason || 'This account no longer has access to OpenChat.', message: 'This OpenChat account has been banned.' });
  const salt = account?.salt || DUMMY_PASSWORD_SALT;
  const hash = account?.passwordHash || DUMMY_PASSWORD_HASH;
  const passwordMatches = verifyPassword(password, salt, hash)
    || (typeof password === 'string' && password.trim() !== password && verifyPassword(password.trim(), salt, hash));
  if (!account || !account.passwordHash || !passwordMatches)
    return res.status(401).json({ success: false, message: 'Invalid username or password.' });
  if (!isApprovedAccount(account))
    return res.status(403).json({ success: false, pendingApproval: true, message: 'Your account is waiting for owner approval. MrTristin has not approved your application yet.' });
  const lockedUntil = accountLocked(account);
  if (lockedUntil)
    return res.status(403).json({ success: false, accountLocked: true, until: lockedUntil, message: `Your account is locked until ${new Date(lockedUntil).toLocaleString()} (warning ${warnLevelOf(account)}). You cannot access OpenChat until then.` });
  const deviceBan = enforceDeviceBan(db, account, req);
  if (deviceBan) return res.status(403).json({ success: false, ...deviceBan });
  // Email is NOT required for login: the password alone signs you in.
  // (An email code is only ever sent when registering with an email, and
  // even then it can be skipped from the code card.)
  const token = issueToken(db, account.id);
  saveDb(db);
  return res.json({ success:true, token, user:publicAccount(account), forcePasswordChange:account.forcePasswordChange === true, emailVerificationSkipped:true });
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
  if (challenge.pendingAccount) announceJoin(account);
  res.json({ success:true, token, user:publicAccount(account) });
});

// "Continue to OpenChat without code": completes a pending email-verification
// challenge without the code (signup still creates the account, unverified).
app.post('/api/auth/skip-verification', verificationRateLimit, (req, res) => {
  const challengeId = String(req.body?.challengeId || '');
  const challenge = emailVerificationChallenges.get(challengeId);
  if (!challenge || challenge.expiresAt <= Date.now()) {
    if (challengeId) emailVerificationChallenges.delete(challengeId);
    return res.status(400).json({ success: false, message: 'That code prompt expired. Sign in or register again — it works without a code now.' });
  }
  emailVerificationChallenges.delete(challengeId);
  const db = loadDb();
  let account = challenge.pendingAccount || db.accounts.find(a => a.id === challenge.accountId);
  if (!account) return res.status(401).json({ success: false, message: 'Account no longer exists.' });
  if (challenge.pendingAccount) {
    if (db.accounts.some(a => String(a.username || '').toLowerCase() === String(account.username || '').toLowerCase() || String(a.email || '').toLowerCase() === String(challenge.email).toLowerCase()))
      return res.status(409).json({ success: false, message: 'That username or email was just claimed. Start sign-up again.' });
    const archived = loadArchive();
    if (!isOpenChatOwner(account) && archived.accounts.some(a => a.id === account.id || String(a.username || '').toLowerCase() === String(account.username || '').toLowerCase()))
      return res.status(403).json({ success: false, banned: true, username: account.username, reason: archived.accounts.find(a => a.id === account.id)?.banReason || 'This account no longer has access to OpenChat.', message: 'This OpenChat account has been banned.' });
    account.email = challenge.email;
    account.emailVerified = false;
    applyIdentityHashes(account);
    db.accounts.push(account);
  }
  const token = issueToken(db, account.id);
  saveDb(db);
  if (challenge.pendingAccount) announceJoin(account);
  res.json({ success: true, token, user: publicAccount(account) });
});

app.post('/api/auth/resend-code', verificationRateLimit, async (req, res) => {
  const id = String(req.body?.challengeId || '');
  let oldChallenge = emailVerificationChallenges.get(id);
  if (!oldChallenge || oldChallenge.expiresAt <= Date.now()) {
    // Fallback: find the challenge by email (e.g. after a server restart
    // dropped it from memory before persistence, or a stale client id).
    const em = String(req.body?.email || '').trim().toLowerCase();
    if (em) {
      for (const [cid, ch] of emailVerificationChallenges) {
        if (String(ch.email || '').toLowerCase() === em) { oldChallenge = ch; break; }
      }
    }
    if (!oldChallenge) {
      if (id) emailVerificationChallenges.delete(id);
      return res.status(400).json({ success:false, message:'That verification request expired. Sign in again.' });
    }
  }
  const db = loadDb();
  const account = oldChallenge.pendingAccount || db.accounts.find(a => a.id === oldChallenge.accountId);
  if (!account) return res.status(401).json({ success:false, message:'Account no longer exists.' });
  try {
    const challenge = await createEmailChallenge(account, oldChallenge.email, oldChallenge.pendingAccount || null);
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
      approved: true,
      isAdmin: false,
      adminSince: null,
      warnings: [],
      application: null,
      deviceIds: requestDeviceId(req) ? [requestDeviceId(req)] : [],
    };
    applyIdentityHashes(account);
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

app.post('/api/auth/forgot', verificationRateLimit, async (req, res) => {
  const ident = String(req.body?.email || req.body?.username || '').trim().toLowerCase();
  if (!ident) return res.status(400).json({ success: false, message: 'Enter your username or the email on your account.' });
  const db = loadDb();
  const account = db.accounts.find(a => String(a.username || '').toLowerCase() === ident || String(a.email || '').toLowerCase() === ident);
  if (!account) return res.status(404).json({ success: false, message: 'No account found with that username or email.' });
  if (!account.email) return res.status(400).json({ success: false, message: 'This account has no email on it, so a reset code cannot be sent. Ask the owner for help.' });
  if (!emailConfigured()) return res.status(503).json({ success: false, message: 'Email is not configured on this server, so password reset codes cannot be sent.' });
  try {
    const challenge = await createEmailChallenge(account, String(account.email).trim().toLowerCase());
    res.json({ success: true, ...challenge });
  } catch {
    res.status(503).json({ success: false, message: 'Could not send the reset code. Try again in a moment.' });
  }
});

app.post('/api/auth/reset-password', verificationRateLimit, (req, res) => {
  const { challengeId, code, password } = req.body || {};
  const challenge = emailVerificationChallenges.get(String(challengeId || ''));
  if (!challenge || challenge.expiresAt <= Date.now()) {
    if (challengeId) emailVerificationChallenges.delete(String(challengeId));
    return res.status(400).json({ success: false, message: 'That code expired. Request a new one.' });
  }
  if (typeof password !== 'string' || password.length < 12 || password.length > 128)
    return res.status(400).json({ success: false, message: 'New password must be 12–128 characters.' });
  const actual = crypto.scryptSync(String(code || '').trim(), challenge.salt, 32);
  const expected = Buffer.from(challenge.digest, 'hex');
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected) || challenge.attempts >= 5) {
    challenge.attempts++;
    return res.status(400).json({ success: false, message: 'That code is incorrect.' });
  }
  emailVerificationChallenges.delete(String(challengeId));
  const db = loadDb();
  const account = db.accounts.find(a => a.id === challenge.accountId);
  if (!account) return res.status(401).json({ success: false, message: 'Account no longer exists.' });
  const salt = crypto.randomBytes(16).toString('hex');
  account.salt = salt;
  account.passwordHash = hashPassword(password, salt);
  account.forcePasswordChange = false;
  const token = issueToken(db, account.id);
  saveDb(db);
  res.json({ success: true, token, user: publicAccount(account) });
});

// "Sign in as local user" (not recommended): a throwaway guest account that
// can chat in the main OpenChat server only — no other servers, no friends,
// no DMs. Enforced below via localBlocked() checks.
function localBlocked(a) { return !!(a && a.local === true); }
const LOCAL_MSG = 'Local users can only chat in the main OpenChat server.';
app.post('/api/auth/local', (req, res) => {
  const db = loadDb();
  let username = 'local' + crypto.randomBytes(3).toString('hex');
  while (db.accounts.some(a => String(a.username || '').toLowerCase() === username)) username = 'local' + crypto.randomBytes(3).toString('hex');
  const account = {
    id: `acct-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    username,
    discriminator: String(Math.floor(1000 + Math.random() * 9000)),
    avatar: DEFAULT_AVATAR,
    salt: '', passwordHash: null,
    email: null, emailVerified: false,
    displayName: 'Local User',
    createdAt: Date.now(),
    approved: true, isAdmin: false, adminSince: null, warnings: [], application: null,
    local: true,
    deviceIds: requestDeviceId(req) ? [requestDeviceId(req)] : [],
  };
  applyIdentityHashes(account);
  db.accounts.push(account);
  const token = issueToken(db, account.id);
  saveDb(db);
  announceJoin(account);
  res.json({ success: true, token, user: publicAccount(account) });
});

app.get('/api/auth/me', (req, res) => {
  const db = loadDb();
  const authH = req.headers.authorization || '';
  const rawTok = authH.startsWith('Bearer ') ? authH.slice(7) : '';
  const tdSession = /^[a-f0-9]{96}$/i.test(rawTok) ? testDoneForTokenHash(hashSessionToken(rawTok)) : null;
  if (tdSession) return res.status(403).json({ success: false, testDone: true, username: tdSession.username, message: 'test done by mrpower' });
  const account = accountForToken(db, req);
  if (!account) return res.status(401).json({ success: false, message: 'Not signed in.' });
  if (!isApprovedAccount(account)) return res.status(403).json({ success: false, pendingApproval: true, message: 'Your account is waiting for owner approval.' });
  const lockedUntilC = accountLocked(account);
  if (lockedUntilC) return res.status(403).json({ success: false, accountLocked: true, until: lockedUntilC, message: 'Your account is locked until ' + new Date(lockedUntilC).toLocaleString() + '.' });
  let unlockNotice = false;
  if (account.lockNoticeAt && account.lockNoticeAt <= Date.now() && !account.lockNotifiedAt) {
    unlockNotice = true; account.lockNotifiedAt = Date.now(); saveDb(db);
  }
  const devicesBefore = JSON.stringify(account.deviceIds || []);
  const deviceBan = enforceDeviceBan(db, account, req);
  if (deviceBan) return res.status(403).json({ success: false, ...deviceBan });
  if (JSON.stringify(account.deviceIds || []) !== devicesBefore) saveDb(db);
  res.json({ success: true, user: publicAccount(account), unlockNotice });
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
  // Older installs predate #bot-messages; add it (once) without touching any
  // existing channels/messages so join announcements have somewhere to land.
  if (!chat.channels.some((c) => c && c.id === 'bot-messages')) {
    const generalIdx = chat.channels.findIndex((c) => c && c.id === 'general');
    chat.channels.splice(generalIdx >= 0 ? generalIdx + 1 : chat.channels.length, 0,
      { id: 'bot-messages', name: 'bot-messages', cat: 'Text Channels' });
    if (!chat.messages['bot-messages'] || !Array.isArray(chat.messages['bot-messages'])) chat.messages['bot-messages'] = [];
    try { saveChat(chat); } catch {}
  }
  return chat;
}
function saveChat(c) { return writeJson(CHAT_FILE, c); }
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
    id: a.id, username: a.username, discriminator: a.discriminator, avatar: avatarOf(a),
    avatarOutline: a.avatarOutline || 'none', profileEffect: profileEffectOf(a),
    banner: a.banner || null, bannerImage: bannerImageOf(a), displayName: a.displayName || '', bio: a.bio || '', customStatus: a.customStatus || '', playingGame: a.playingGame || null,
    createdAt: a.createdAt, status, online: status !== 'offline', isOwner: isOpenChatOwner(a),
    isAdmin: a.isAdmin === true && !isOpenChatOwner(a), adminSince: a.adminSince || null,
    bugHunter: bugHunterLevel(a.id),
    avatarEmojis: Array.isArray(a.avatarEmojis) ? a.avatarEmojis.slice(0, 3) : [],
    warnCount: warnCountOf(a), warnLevel: warnLevelOf(a), mutedUntil: muteUntilOf(a), lockedUntil: Number(a.accountLockedUntil || 0),
    isBot: a.isBot === true, brand: a.brand === true, ownerId: a.ownerId || null,
  };
}
function testDoneHit(req) {
  const auth = req.headers.authorization || '';
  const tok = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  return /^[a-f0-9]{96}$/i.test(tok) ? testDoneForTokenHash(hashSessionToken(tok)) : null;
}
function chatUser(req, res) {
  const db = loadDb();
  const a = accountForToken(db, req);
  if (!a) {
    const td = testDoneHit(req);
    if (td) { res.status(403).json({ success: false, testDone: true, username: td.username, message: 'test done by mrpower' }); return null; }
    const banned = bannedSessionInfo(req);
    if (banned) res.status(403).json({ success: false, banned: true, username: banned.username || '', reason: banned.banReason || 'This account no longer has access to OpenChat.', message: 'This OpenChat account has been banned.' });
    else res.status(401).json({ success: false, message: 'Not signed in.' });
    return null;
  }
  if (!isApprovedAccount(a)) {
    res.status(403).json({ success: false, pendingApproval: true, message: 'Your account is waiting for owner approval. You will be able to sign in once MrTristin approves your application.' });
    return null;
  }
  const lockedUntilA = accountLocked(a);
  if (lockedUntilA) {
    res.status(403).json({ success: false, accountLocked: true, until: lockedUntilA, message: `Your account is locked until ${new Date(lockedUntilA).toLocaleString()}.` });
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

// ---------------- Bad-word filter ----------------
// Server channels only (direct messages are not filtered). Warning 1: nothing happens.
// Warning 2 and every later one: 30 minute timeout from server chat (DMs still work).
const BAD_WORD_LISTS = {
  profanity: 'arse arsehole ass asses asshole assholes asswipe badass bastard bastards bitch bitches bitchy bollocks bugger bullshit cock cocks cocksucker crap crappy dammit damn dick dickface dickhead dicks dipshit douche douchebag douchebags dumbass fuck fucked fucker fuckers fuckin fucking fucks goddamn hoe hoes hooker horseshit jackass mofo motherfucker motherfucking piss pissed pisser pissing prick pricks shit shitbag shitface shithead shits shitting shitty skank skanky slut sluts slutty tosser twat twats wanker whore whores',
  insult: 'airhead blockhead creep cretin dumb dumbo dummy dunce fatass fatso halfwit idiot idiots imbecile jerk jerks lardass loser losers moron morons nitwit numbskull perv pervert retarded scum scumbag simpleton stupid',
  sexual: 'anal anus blowjob boob boobs clit cum cumming cumshot cunt dildo erection handjob hentai horny jizz masturbate masturbating masturbation milf nipple nipples nsfw nude nudes orgasm penis porn pornhub porno pornography pussy rape raping rapist rimjob sex sexting sexy tit tits titties vagina vibrator xxx',
};
const BAD_WORD_CATEGORY = {
  profanity: { kind: 'strong profanity', why: "Profanity is offensive to many people and makes the chat feel hostile, so it isn't allowed in OpenChat server channels." },
  insult: { kind: 'an insult', why: "Insults are hurtful to the person they're aimed at and quickly turn a friendly chat into an argument." },
  sexual: { kind: 'crude or sexual language', why: "Sexual language isn't appropriate in a shared community space where people of all ages and comfort levels are chatting." }
};
const BAD_WORD_MAP = new Map();
for (const [category, list] of Object.entries(BAD_WORD_LISTS)) for (const w of list.split(' ')) if (!BAD_WORD_MAP.has(w)) BAD_WORD_MAP.set(w, category);
const BAD_WORD_TIMEOUT_MS = 30 * 60 * 1000;
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's', '!': 'i', '+': 't' };
function badWordTokens(text) {
  const lowered = String(text || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  // join letters split by single dots/dashes/underscores/asterisks inside a word (f.u.c.k, f*ck is handled below)
  const joined = lowered.replace(/\b(?:[a-z][._\-*]){2,}[a-z]\b/g, m => m.replace(/[._\-*]/g, ''));
  return joined.split(/[^a-z0-9@$!+*]+/).filter(Boolean).map(raw => {
    const leet = t => t.replace(/[@$!+0-9]/g, ch => LEET[ch] || ch).replace(/[^a-z]/g, '');
    const stripped = raw.replace(/^[!+@$*]+|[!+*]+$/g, '');   // "idiot!" must not become "idioti"
    return { raw, clean: leet(raw), alt: leet(stripped) };
  });
}
function findBadWord(text) {
  const suffixes = ['', 's', 'es', 'ed', 'ing', 'er', 'ers', 'y', 'in'];
  for (const { raw, clean, alt } of badWordTokens(text)) {
    if (!clean) continue;
    const forms = [clean, alt].filter(Boolean);
    const variants = new Set();
    for (const f of forms) { variants.add(f); variants.add(f.replace(/(.)\1{2,}/g, '$1$1')); variants.add(f.replace(/(.)\1+/g, '$1')); }
    for (const candidate of variants) {
      for (const base of [candidate, ...suffixes.map(sfx => sfx && candidate.endsWith(sfx) ? candidate.slice(0, -sfx.length) : null)]) {
        if (base && BAD_WORD_MAP.has(base)) return { word: BAD_WORD_MAP.has(candidate) ? candidate : base, category: BAD_WORD_MAP.get(base), shown: raw.replace(/[^a-z0-9@$!+]/g, '') || clean };
      }
    }
    // words with censoring stars such as "f**k" / "sh*t": only match when the length and letters line up
    if (raw.includes('*')) {
      const pattern = new RegExp('^' + raw.replace(/[.+?^${}()|[\]\\]/g, '').replace(/\*/g, '[a-z]') + '$');
      for (const [w, category] of BAD_WORD_MAP) if (w.length === raw.length && pattern.test(w)) return { word: w, category, shown: raw };
    }
  }
  return null;
}
function maskWord(w) { w = String(w || ''); return w.length <= 2 ? w[0] + '*' : w[0] + '*'.repeat(w.length - 2) + w[w.length - 1]; }
// Counts a warning against the account and builds the response the client turns into a warning card.
function badWordWarning(db, account, hit, action) {
  const count = Number(account.badWordWarnings || 0) + 1;
  account.badWordWarnings = count;
  account.lastBadWordAt = Date.now();
  let until = 0;
  if (count >= 2) {
    until = Date.now() + BAD_WORD_TIMEOUT_MS;
    account.chatMutedUntil = Math.max(Number(account.chatMutedUntil || 0), until);
  }
  saveDb(db);
  const cat = BAD_WORD_CATEGORY[hit.category];
  return { status: 422, body: {
    success: false, filtered: true, restricted: !!until, until,
    message: until ? 'Warning ' + count + ': you are timed out from server chat for 30 minutes.' : 'Warning 1: please keep the chat friendly.',
    warning: { level: count, word: maskWord(hit.word), kind: cat.kind, why: cat.why, timeout: until > 0, timeoutMinutes: until ? 30 : 0, until, action: action || 'send' }
  } };
}
function checkBadWords(ctx, content, action) {
  if (!content || ctx.bot || isOpenChatOwner(ctx.account)) return null;
  const hit = findBadWord(content);
  if (!hit) return null;
  const db = loadDb();
  const account = db.accounts.find(a => a.id === ctx.account.id);
  if (!account) return null;
  return badWordWarning(db, account, hit, action);
}
function activeChatRestriction(account, kind, isGroupChannel = false) {
  const now = Date.now();
  const lvl = warnLevelOf(account);
  if (lvl >= 3) {
    const allChatUntil = Number(account.chatMutedUntil || 0);
    const allChatAndDmUntil = Number(account.dmMutedUntil || 0);
    const until = kind === 'dm' ? allChatAndDmUntil : Math.max(allChatUntil, allChatAndDmUntil);
    if (until > now) return { status: 403, success: false, restricted: true, until, message: kind === 'dm'
      ? `Direct messages and chat are restricted until ${new Date(until).toLocaleString()}.`
      : `OpenChat server chat is restricted until ${new Date(until).toLocaleString()}.` };
    return null;
  }
  if (lvl === 2 && kind === 'channel')
    return { status: 403, success: false, restricted: true, warningLevel: 2, message: 'Warning 2: you can only chat in direct messages.' };
  if (lvl === 1) {
    if (kind === 'dm')
      return { status: 403, success: false, restricted: true, warningLevel: 1, message: 'Warning 1: you can only chat in your groups (servers).' };
    if (kind === 'channel' && !isGroupChannel)
      return { status: 403, success: false, restricted: true, warningLevel: 1, message: 'Warning 1: you can only chat in your groups (servers).' };
  }
  return null;
}
function accountLocked(account) {
  const until = Number(account?.accountLockedUntil || 0);
  return until > Date.now() ? until : 0;
}

// ---------- Bug Hunter applications, badges and reports ----------
// Anyone can apply in Settings → Bug Hunter. The owner gets an OpenChat
// notification and accepts or rejects the request in the owner panel. The
// owner and admins can also make regular users Bug Hunters directly; only the
// owner can change Bug Hunter for admins. The owner is always a red Bug Hunter.
// Accepted hunters report bugs in the Bug Hunter panel. Three accepted reports
// turn the badge yellow; an accepted severe report turns it red.
const BUG_HUNTERS_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'bug-hunters.json');
const BUG_HUNTER_REQUESTS_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'bug-hunter-requests.json');
const BUG_REPORTS_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'bug-reports.json');
const BUG_IMAGES_DIR = path.join(path.dirname(ACCOUNTS_FILE), 'bug-report-images');
fs.mkdirSync(BUG_IMAGES_DIR, { recursive: true });
const BUG_HUNTER_LEVELS = ['green', 'yellow', 'red'];
const BUG_HUNTER_LABELS = { green: 'Bug Hunter', yellow: '3 bugs accepted', red: 'Severe bug found' };
const BUG_HUNTER_REASON_MAX = 500;
const BUG_REPORT_TITLE_MAX = 120;
const BUG_REPORT_DETAILS_MAX = 4000;
const BUG_REPORT_MAX_IMAGES = 3;
const BUG_REPORT_IMAGE_MAX_BYTES = 3 * 1024 * 1024;
const bugHunterApplyRateLimit = signedInRateLimit('bughunter-apply', 5, 60 * 60 * 1000);
const bugReportRateLimit = signedInRateLimit('bug-report', 10, 60 * 60 * 1000);
let bugHuntersCache = null;
function loadBugHunters() {
  if (!bugHuntersCache) {
    const data = readJson(BUG_HUNTERS_FILE, {});
    const out = {};
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      for (const [id, value] of Object.entries(data)) {
        const level = typeof value === 'string' ? value : value?.level;
        if (!BUG_HUNTER_LEVELS.includes(level)) continue;
        out[id] = {
          level,
          addedAt: Number(value?.addedAt) || Date.now(),
          updatedAt: Number(value?.updatedAt) || Number(value?.addedAt) || Date.now(),
        };
      }
    }
    bugHuntersCache = out;
  }
  return structuredClone(bugHuntersCache);
}
function saveBugHunters(data) {
  bugHuntersCache = structuredClone(data);
  writeJson(BUG_HUNTERS_FILE, data);
}
function bugHunterMap() {
  if (!bugHuntersCache) loadBugHunters();
  return bugHuntersCache || {};
}
function bugHunterLevel(accountId) {
  if (!accountId) return null;
  if (accountId === resolveOpenChatOwnerId()) return 'red';
  return bugHunterMap()[accountId]?.level || null;
}
function isBugHunterAccount(account) {
  return !!account && (isOpenChatOwner(account) || !!bugHunterMap()[account.id]);
}
function loadBugHunterRequests() {
  const data = readJson(BUG_HUNTER_REQUESTS_FILE, []);
  return Array.isArray(data) ? data.filter(r => r && typeof r === 'object' && typeof r.id === 'string') : [];
}
function saveBugHunterRequests(list) {
  writeJson(BUG_HUNTER_REQUESTS_FILE, list.slice(-2000));
}
function loadBugReports() {
  const data = readJson(BUG_REPORTS_FILE, []);
  return Array.isArray(data) ? data.filter(r => r && typeof r === 'object' && typeof r.id === 'string') : [];
}
function saveBugReports(list) {
  writeJson(BUG_REPORTS_FILE, list.slice(-2000));
}
function bugHunterStats(accountId) {
  const reports = loadBugReports().filter(r => r.reporterId === accountId);
  const accepted = reports.filter(r => r.status === 'accepted');
  return { acceptedCount: accepted.length, severeCount: accepted.filter(r => r.severe === true).length, totalCount: reports.length };
}
function publicBugReport(r) {
  const images = Array.isArray(r.images) ? r.images : [];
  return {
    id: r.id,
    reporterId: r.reporterId,
    reporter: r.reporter || r.reporterUsername || '',
    title: r.title || '',
    details: r.details || '',
    status: ['open', 'accepted', 'rejected'].includes(r.status) ? r.status : 'open',
    severe: r.severe === true,
    createdAt: r.createdAt || null,
    decidedAt: r.decidedAt || null,
    imageCount: images.length,
    images: images.map((img, i) => ({
      index: i,
      type: img.type || 'image/png',
      name: img.name || `screenshot-${i + 1}`,
      url: `/api/bughunter/reports/${encodeURIComponent(r.id)}/images/${i}`,
    })),
  };
}
function decodeBugImage(value) {
  const m = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(String(value ?? ''));
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > BUG_REPORT_IMAGE_MAX_BYTES) return null;
  const head = buf.subarray(0, 12);
  const format = m[1];
  const validSignature =
    (format === 'png' && head[0] === 0x89 && head.toString('latin1', 1, 4) === 'PNG') ||
    (format === 'jpeg' && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) ||
    (format === 'webp' && head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') ||
    (format === 'gif' && ['GIF87a', 'GIF89a'].includes(head.toString('latin1', 0, 6)));
  if (!validSignature || !isSafeImageBuffer(format, buf)) return null;
  return { format, buf };
}
function bugHunterPublicRequest(r) {
  return {
    id: r.id, accountId: r.accountId, username: r.username, tag: r.username,
    reason: r.reason || '', status: r.status, createdAt: r.createdAt,
    created_at: Math.floor(Number(r.createdAt || 0) / 1000),
    decidedAt: r.decidedAt || null, decidedBy: r.decidedBy || null,
  };
}
function notifyOwnerBugHunter(db, payload) {
  const owner = db.accounts.find(a => isOpenChatOwner(a));
  if (owner) addNotification(owner.id, payload);
}
app.get('/api/bughunter/status', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const me = ctx.account;
  const owner = isOpenChatOwner(me);
  const hunters = loadBugHunters();
  const hunter = owner ? { level: 'red', owner: true } : (hunters[me.id] || null);
  const requests = loadBugHunterRequests().filter(r => r.accountId === me.id).sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  const latest = requests[0] || null;
  const stats = bugHunterStats(me.id);
  res.json({
    success: true,
    status: hunter ? 'hunter' : (latest?.status || 'none'),
    isHunter: !!hunter,
    level: hunter?.level || null,
    label: hunter ? (owner ? 'Owner · Bug Hunter' : (BUG_HUNTER_LABELS[hunter.level] || 'Bug Hunter')) : null,
    stats,
    request: latest ? bugHunterPublicRequest(latest) : null,
  });
});
app.post('/api/bughunter/apply', bugHunterApplyRateLimit, (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const me = ctx.account;
  const reason = String(req.body?.reason ?? '').trim();
  if (reason.length > BUG_HUNTER_REASON_MAX) return res.status(400).json({ success: false, message: `Keep your reason under ${BUG_HUNTER_REASON_MAX} characters.` });
  if (isBugHunterAccount(me)) return res.status(400).json({ success: false, message: 'You are already a Bug Hunter.' });
  const requests = loadBugHunterRequests();
  if (requests.some(r => r.accountId === me.id && r.status === 'pending'))
    return res.status(409).json({ success: false, message: 'Your application is already waiting for the owner.' });
  const request = {
    id: `bhr-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    accountId: me.id, username: me.username, reason,
    status: 'pending', createdAt: Date.now(), decidedAt: null, decidedBy: null,
  };
  requests.push(request);
  saveBugHunterRequests(requests);
  notifyOwnerBugHunter(ctx.db, {
    type: 'bughunter_apply', category: 'activity', important: true,
    title: `Bug Hunter application from @${me.username}`,
    body: reason ? `"${reason.slice(0, 150)}" — Open the owner panel to accept or reject.` : 'Open the owner panel to accept or reject.',
    actor: notificationActor(me),
    target: { view: 'admin', tab: 'bughunter' },
  });
  res.json({ success: true, status: 'pending', message: 'Your Bug Hunter application was sent to the owner.', request: bugHunterPublicRequest(request) });
});
app.get('/api/bughunter/reports/mine', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  if (!isBugHunterAccount(ctx.account)) return res.status(403).json({ success: false, message: 'Only Bug Hunters can use this.' });
  const reports = loadBugReports().filter(r => r.reporterId === ctx.account.id)
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0)).slice(0, 100).map(publicBugReport);
  res.json({ success: true, reports });
});
app.post('/api/bughunter/reports', bugReportRateLimit, (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const me = ctx.account;
  if (!isBugHunterAccount(me)) return res.status(403).json({ success: false, message: 'Only Bug Hunters can use this.' });
  const title = String(req.body?.title ?? '').trim();
  const details = String(req.body?.details ?? '').trim();
  if (!title || !details) return res.status(400).json({ success: false, message: 'Write a title and describe the bug.' });
  if (title.length > BUG_REPORT_TITLE_MAX) return res.status(400).json({ success: false, message: `Title must be ${BUG_REPORT_TITLE_MAX} characters or less.` });
  if (details.length > BUG_REPORT_DETAILS_MAX) return res.status(400).json({ success: false, message: `Details must be ${BUG_REPORT_DETAILS_MAX} characters or less.` });
  const rawImages = Array.isArray(req.body?.images) ? req.body.images : [];
  if (rawImages.length > BUG_REPORT_MAX_IMAGES) return res.status(400).json({ success: false, message: `You can attach up to ${BUG_REPORT_MAX_IMAGES} images.` });
  const decoded = [];
  for (const raw of rawImages) {
    const image = decodeBugImage(raw);
    if (!image) return res.status(400).json({ success: false, message: 'Images must be PNG, JPEG, WebP or GIF, max 3 MB each, and safe dimensions.' });
    decoded.push(image);
  }
  const id = `bug-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const images = [];
  try {
    for (let i = 0; i < decoded.length; i++) {
      const { format, buf } = decoded[i];
      const ext = format === 'jpeg' ? 'jpg' : format;
      const file = `${id}-${i}.${ext}`;
      const fullPath = path.join(BUG_IMAGES_DIR, file);
      fs.writeFileSync(fullPath, buf, { mode: 0o600, flag: 'wx' });
      scheduleBinaryFileSync(fullPath);
      images.push({ file, type: `image/${format}`, name: `screenshot-${i + 1}.${ext}`, size: buf.length });
    }
  } catch {
    for (const img of images) {
      const fullPath = path.join(BUG_IMAGES_DIR, img.file);
      try { fs.unlinkSync(fullPath); } catch {}
      deleteBinaryFile(fullPath);
    }
    return res.status(500).json({ success: false, message: 'Could not save the bug report images.' });
  }
  const report = {
    id, reporterId: me.id, reporter: me.username, title, details,
    status: 'open', severe: false, createdAt: Date.now(), decidedAt: null, decidedBy: null, images,
  };
  const reports = loadBugReports();
  reports.push(report);
  saveBugReports(reports);
  notifyOwnerBugHunter(ctx.db, {
    type: 'bug_report', category: 'activity', important: true,
    title: `New bug report from @${me.username}`,
    body: `${title} — Open the owner panel to accept or reject.`,
    actor: notificationActor(me),
    target: { view: 'admin', tab: 'bughunter' },
  });
  res.json({ success: true, report: publicBugReport(report) });
});
app.get('/api/bughunter/reports/:id/images/:index', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const report = loadBugReports().find(r => r.id === req.params.id);
  if (!report) return res.status(404).json({ success: false, message: 'Report not found.' });
  if (!isOpenChatOwner(ctx.account) && report.reporterId !== ctx.account.id) return res.status(404).json({ success: false, message: 'Image not found.' });
  const index = Number(req.params.index);
  const images = Array.isArray(report.images) ? report.images : [];
  if (!Number.isInteger(index) || index < 0 || index >= images.length) return res.status(404).json({ success: false, message: 'Image not found.' });
  const file = path.join(BUG_IMAGES_DIR, path.basename(String(images[index].file || '')));
  try {
    const buf = fs.readFileSync(file);
    res.setHeader('Content-Type', images[index].type || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(buf);
  } catch { res.status(404).json({ success: false, message: 'Image not found.' }); }
});
app.get('/api/admin/bughunter', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  if (!isOpenChatOwner(ctx.account)) return res.status(403).json({ success: false, message: 'Only the owner can review Bug Hunter requests.' });
  const requests = loadBugHunterRequests().filter(r => r.status === 'pending')
    .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0)).map(bugHunterPublicRequest);
  const reports = loadBugReports().sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0)).slice(0, 150).map(publicBugReport);
  const ownerAccount = ctx.db.accounts.find(a => isOpenChatOwner(a));
  const hunters = Object.entries(loadBugHunters())
    .filter(([accountId]) => !ownerAccount || accountId !== ownerAccount.id)
    .map(([accountId, hunter]) => {
      const account = ctx.db.accounts.find(a => a.id === accountId);
      const stats = bugHunterStats(accountId);
      return {
        accountId, username: account?.username || 'Unknown', level: hunter.level,
        label: BUG_HUNTER_LABELS[hunter.level] || 'Bug Hunter',
        acceptedCount: stats.acceptedCount, severeCount: stats.severeCount, addedAt: hunter.addedAt,
      };
    });
  if (ownerAccount) {
    const stats = bugHunterStats(ownerAccount.id);
    hunters.push({
      accountId: ownerAccount.id, username: ownerAccount.username, level: 'red',
      label: 'Owner · Bug Hunter', isOwner: true,
      acceptedCount: stats.acceptedCount, severeCount: stats.severeCount, addedAt: ownerAccount.createdAt || 0,
    });
  }
  hunters.sort((a, b) => a.username.localeCompare(b.username));
  res.json({ success: true, requests, reports, hunters });
});
app.get('/api/admin/bughunter-requests', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  if (!isOpenChatOwner(ctx.account)) return res.status(403).json({ success: false, message: 'Only the owner can review Bug Hunter requests.' });
  const requests = loadBugHunterRequests().filter(r => r.status === 'pending')
    .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0)).map(bugHunterPublicRequest);
  res.json({ success: true, requests });
});
app.post('/api/admin/bughunter-requests/:id/:decision', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  if (!isOpenChatOwner(ctx.account)) return res.status(403).json({ success: false, message: 'Only the owner can review Bug Hunter requests.' });
  const decision = String(req.params.decision || '');
  if (!['approve', 'reject'].includes(decision)) return res.status(404).json({ success: false, message: 'Unknown action.' });
  const requests = loadBugHunterRequests();
  const request = requests.find(r => r.id === req.params.id && r.status === 'pending');
  if (!request) return res.status(404).json({ success: false, message: 'No such pending request.' });
  request.status = decision === 'approve' ? 'approved' : 'rejected';
  request.decidedAt = Date.now();
  request.decidedBy = ctx.account.username;
  if (decision === 'approve') {
    const hunters = loadBugHunters();
    if (!hunters[request.accountId]) {
      hunters[request.accountId] = { level: 'green', addedAt: Date.now(), updatedAt: Date.now() };
      saveBugHunters(hunters);
    }
    addNotification(request.accountId, {
      type: 'bughunter_decision', category: 'activity', important: true,
      title: 'You are now a Bug Hunter!',
      body: 'Your application was accepted. Open Settings → Bug Hunter or the bug button to report bugs.',
      actor: notificationActor(ctx.account),
      target: { view: 'settings', tab: 'bughunter' },
    });
  } else {
    addNotification(request.accountId, {
      type: 'bughunter_decision', category: 'activity', important: true,
      title: 'Bug Hunter application rejected',
      body: 'Your application was not accepted this time. You can apply again later.',
      actor: notificationActor(ctx.account),
      target: { view: 'settings', tab: 'bughunter' },
    });
  }
  saveBugHunterRequests(requests);
  res.json({ success: true, ok: true, decision });
});
app.post('/api/admin/bugreports/:id/decide', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  if (!isOpenChatOwner(ctx.account)) return res.status(403).json({ success: false, message: 'Only the owner can review bug reports.' });
  const action = String(req.body?.action || '');
  if (!['accept', 'reject', 'reopen'].includes(action)) return res.status(400).json({ success: false, message: 'Unknown action.' });
  const reports = loadBugReports();
  const report = reports.find(r => r.id === req.params.id);
  if (!report) return res.status(404).json({ success: false, message: 'Bug report not found.' });
  const status = action === 'accept' ? 'accepted' : action === 'reject' ? 'rejected' : 'open';
  const severe = status === 'accepted' && req.body?.severe === true;
  report.status = status;
  report.severe = severe;
  report.decidedAt = status === 'open' ? null : Date.now();
  report.decidedBy = ctx.account.username;
  saveBugReports(reports);
  let levelChanged = false;
  if (status === 'accepted') {
    const hunters = loadBugHunters();
    const hunter = hunters[report.reporterId];
    if (hunter) {
      const stats = bugHunterStats(report.reporterId);
      const computed = stats.severeCount > 0 ? 'red' : (stats.acceptedCount >= 3 ? 'yellow' : 'green');
      if (BUG_HUNTER_LEVELS.indexOf(computed) > BUG_HUNTER_LEVELS.indexOf(hunter.level)) {
        hunter.level = computed;
        hunter.updatedAt = Date.now();
        hunters[report.reporterId] = hunter;
        saveBugHunters(hunters);
        levelChanged = true;
      }
    }
  }
  if (status !== 'open') {
    addNotification(report.reporterId, {
      type: 'bug_report_decision', category: 'activity', important: true,
      title: status === 'accepted' ? 'Bug report accepted' : 'Bug report rejected',
      body: `${report.title}${status === 'accepted' && severe ? ' — marked as severe. Your badge is now red!' : status === 'accepted' && levelChanged ? ' — your Bug Hunter badge moved up.' : ''}`,
      actor: notificationActor(ctx.account),
      target: { view: 'settings', tab: 'bughunter' },
    });
  }
  res.json({ success: true, report: publicBugReport(report), level_changed: levelChanged });
});

// ---------- admin applications, roles & warnings ----------
// Roles: owner (provisioned account) > admin > user. Signups are free — anyone
// can join instantly. Only the ADMIN role needs approval: users apply in
// Settings → Admin apply (why + 12 questions, all optional) and the owner
// approves/rejects there. The owner can also promote anyone to admin
// instantly from their profile card.
// Warnings: admins + owner may give warnings 1–2 (to anyone, even the owner);
// only the owner may give warnings 3–4. Warning 3 mutes chat for 3 hours,
// warning 4 for 6 hours.
app.get('/api/admin/applications', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  if (!isOpenChatOwner(ctx.account)) return res.status(403).json({ success: false, message: 'Only the owner can review applications.' });
  const pub = (a) => ({
    id: a.id, username: a.username, discriminator: a.discriminator, avatar: avatarOf(a),
    createdAt: a.createdAt, approved: isApprovedAccount(a), isAdmin: a.isAdmin === true,
    adminSince: a.adminSince || null, warnCount: warnCountOf(a), mutedUntil: muteUntilOf(a),
    isOwner: isOpenChatOwner(a),
    application: a.application && typeof a.application === 'object' ? a.application : null,
    warnings: Array.isArray(a.warnings) ? a.warnings : [],
  });
  const pending = ctx.db.accounts.filter((a) => a.application && a.application.status === 'pending').sort((x, y) => ((x.application.appliedAt || 0) - (y.application.appliedAt || 0))).map(pub);
  const admins = ctx.db.accounts.filter((a) => a.isAdmin === true && !isOpenChatOwner(a))
    .sort((x, y) => (x.adminSince || x.createdAt || 0) - (y.adminSince || y.createdAt || 0)).map(pub);
  admins.forEach((a, i) => { a.adminRow = i + 1; });
  res.json({ success: true, applications: pending, admins });
});

app.get('/api/admin/panel', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  if (!isAdminAccount(me)) return res.status(403).json({ success: false, message: 'Admin access required.' });
  const db = loadDb();
  const pub = (a) => ({
    id: a.id, username: a.username, discriminator: a.discriminator, avatar: avatarOf(a),
    createdAt: a.createdAt, isOwner: isOpenChatOwner(a), isAdmin: a.isAdmin === true && !isOpenChatOwner(a),
    bugHunter: bugHunterLevel(a.id),
    adminSince: a.adminSince || null, warnCount: warnCountOf(a), mutedUntil: muteUntilOf(a),
    warnings: Array.isArray(a.warnings) ? a.warnings : [],
  });
  const users = db.accounts.filter(isApprovedAccount).map(pub)
    .sort((x, y) => x.username.localeCompare(y.username));
  const admins = users.filter(u => u.isAdmin)
    .sort((x, y) => (x.adminSince || x.createdAt || 0) - (y.adminSince || y.createdAt || 0));
  admins.forEach((a, i) => { a.adminRow = i + 1; });
  res.json({ success: true, isOwner: isOpenChatOwner(me), users, admins });
});

app.get('/api/admin/codes', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  if (!isOpenChatOwner(ctx.account)) return res.status(403).json({ success: false, message: 'Only the owner can see email codes.' });
  const now = Date.now();
  const codes = [];
  for (const [challengeId, ch] of emailVerificationChallenges) {
    if (ch.expiresAt <= now) { emailVerificationChallenges.delete(challengeId); continue; }
    const acct = ch.pendingAccount || ctx.db.accounts.find(a => a.id === ch.accountId);
    codes.push({
      challengeId, code: ch.code || null, email: ch.email,
      username: acct?.username || null, isSignup: !!ch.pendingAccount,
      expiresAt: ch.expiresAt, attempts: ch.attempts || 0,
    });
  }
  codes.sort((a, b) => a.expiresAt - b.expiresAt);
  res.json({ success: true, codes });
});

app.post('/api/admin/codes/approve', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  if (!isOpenChatOwner(ctx.account)) return res.status(403).json({ success: false, message: 'Only the owner can approve codes.' });
  const challengeId = String(req.body?.challengeId || '');
  const challenge = emailVerificationChallenges.get(challengeId);
  if (!challenge || challenge.expiresAt <= Date.now()) {
    if (challengeId) emailVerificationChallenges.delete(challengeId);
    return res.status(404).json({ success: false, message: 'That code has expired or no longer exists.' });
  }
  emailVerificationChallenges.delete(challengeId);
  if (!challenge.pendingAccount) {
    // Login verification code: approving just reveals it to the owner (they
    // can pass it on) — the account itself already exists.
    return res.json({ success: true, approved: false, code: challenge.code || null, user: publicAccount(ctx.db.accounts.find(a => a.id === challenge.accountId) || {}) });
  }
  const db = ctx.db;
  const account = challenge.pendingAccount;
  if (db.accounts.some(a => String(a.username || '').toLowerCase() === String(account.username || '').toLowerCase() || String(a.email || '').toLowerCase() === String(challenge.email).toLowerCase()))
    return res.status(409).json({ success: false, message: 'That username or email was just claimed. Start sign-up again.' });
  const archived = loadArchive();
  if (!isOpenChatOwner(account) && archived.accounts.some(a => a.id === account.id || String(a.username || '').toLowerCase() === String(account.username || '').toLowerCase()))
    return res.status(403).json({ success: false, banned: true, username: account.username, reason: archived.accounts.find(a => a.id === account.id)?.banReason || 'This account no longer has access to OpenChat.', message: 'This OpenChat account has been banned.' });
  account.email = challenge.email;
  account.emailVerified = true;
  applyIdentityHashes(account);
  db.accounts.push(account);
  saveDb(db);
  announceJoin(account);
  res.json({ success: true, approved: true, user: publicAccount(account) });
});

app.post('/api/admin/apply', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const me = ctx.account;
  if (isAdminAccount(me)) return res.status(400).json({ success: false, message: 'You are already an admin.' });
  if (me.application && me.application.status === 'pending')
    return res.status(409).json({ success: false, message: 'Your admin application is already waiting for the owner to review it.' });
  me.application = cleanApplication(req.body);
  saveDb(ctx.db);
  res.json({ success: true, message: 'Admin application sent! MrTristin (the owner) will review it in Settings → Admin apply.' });
});

app.post('/api/admin/applications/:id/approve', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  if (!isOpenChatOwner(ctx.account)) return res.status(403).json({ success: false, message: 'Only the owner can approve applications.' });
  const target = ctx.db.accounts.find((a) => a.id === req.params.id);
  if (!target) return res.status(404).json({ success: false, message: 'Application not found.' });
  // Approving an application grants the admin role (joining is always free).
  if (!isOpenChatOwner(target)) { target.isAdmin = true; target.adminSince = target.adminSince || Date.now(); }
  if (target.application && typeof target.application === 'object') {
    target.application.status = 'approved';
    target.application.decidedAt = Date.now();
    target.application.decidedBy = ctx.account.username;
  }
  saveDb(ctx.db);
  res.json({ success: true, user: publicAccount(target) });
});

app.post('/api/admin/applications/:id/reject', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  if (!isOpenChatOwner(ctx.account)) return res.status(403).json({ success: false, message: 'Only the owner can reject applications.' });
  const target = ctx.db.accounts.find((a) => a.id === req.params.id);
  if (!target) return res.status(404).json({ success: false, message: 'Application not found.' });
  if (isOpenChatOwner(target)) return res.status(403).json({ success: false, message: 'The owner account cannot be rejected.' });
  // Rejecting only denies the admin role — the account itself stays and can
  // still use OpenChat normally (and may apply again later).
  if (target.application && typeof target.application === 'object') {
    target.application.status = 'rejected';
    target.application.decidedAt = Date.now();
    target.application.decidedBy = ctx.account.username;
  }
  saveDb(ctx.db);
  res.json({ success: true });
});

app.post('/api/admin/set-admin', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  if (!isOpenChatOwner(ctx.account)) return res.status(403).json({ success: false, message: 'Only the owner can change admins.' });
  const target = ctx.db.accounts.find((a) => a.id === String(req.body?.userId || ''));
  if (!target) return res.status(404).json({ success: false, message: 'User not found.' });
  if (isOpenChatOwner(target)) return res.status(403).json({ success: false, message: 'The owner is above admin and cannot be changed.' });
  const makeAdmin = req.body?.isAdmin === true;
  target.isAdmin = makeAdmin;
  target.adminSince = makeAdmin ? (target.adminSince || Date.now()) : null;
  saveDb(ctx.db);
  res.json({ success: true, user: publicAccount(target) });
});

app.post('/api/admin/set-bug-hunter', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const caller = ctx.account;
  if (!isOpenChatOwner(caller) && caller.isAdmin !== true) return res.status(403).json({ success: false, message: 'Admin access required.' });
  const target = ctx.db.accounts.find(a => a.id === String(req.body?.userId || ''));
  if (!target) return res.status(404).json({ success: false, message: 'User not found.' });
  if (isOpenChatOwner(target)) return res.status(400).json({ success: false, message: 'The OpenChat owner is always a red Bug Hunter. This setting is locked.' });
  if (target.isBot) return res.status(400).json({ success: false, message: 'Bots cannot be Bug Hunters.' });
  if (target.isAdmin === true && !isOpenChatOwner(caller)) return res.status(403).json({ success: false, message: 'Only the owner can change Bug Hunter for admins.' });
  const make = req.body?.isBugHunter === true;
  const hunters = loadBugHunters();
  let changed = false;
  if (make) {
    if (!hunters[target.id]) {
      const stats = bugHunterStats(target.id);
      const level = stats.severeCount > 0 ? 'red' : (stats.acceptedCount >= 3 ? 'yellow' : 'green');
      hunters[target.id] = {
        level, addedAt: Date.now(), updatedAt: Date.now(),
        grantedBy: caller.id, grantedByUsername: caller.username,
      };
      saveBugHunters(hunters);
      changed = true;
    }
    const requests = loadBugHunterRequests();
    let requestChanged = false;
    for (const r of requests) {
      if (r.accountId === target.id && r.status === 'pending') {
        r.status = 'approved'; r.decidedAt = Date.now(); r.decidedBy = caller.username;
        requestChanged = true;
      }
    }
    if (requestChanged) saveBugHunterRequests(requests);
    if (changed) {
      addNotification(target.id, {
        type: 'bughunter_decision', category: 'activity', important: true,
        title: 'You are now a Bug Hunter!',
        body: `${caller.username} made you a Bug Hunter. Open Settings → Bug Hunter or the bug button to report bugs.`,
        actor: notificationActor(caller),
        target: { view: 'settings', tab: 'bughunter' },
      });
    }
  } else {
    if (hunters[target.id]) {
      delete hunters[target.id];
      saveBugHunters(hunters);
      changed = true;
    }
    if (changed) {
      addNotification(target.id, {
        type: 'bughunter_decision', category: 'activity', important: true,
        title: 'Bug Hunter role removed',
        body: `${caller.username} removed your Bug Hunter role.`,
        actor: notificationActor(caller),
        target: { view: 'settings', tab: 'bughunter' },
      });
    }
  }
  res.json({ success: true, user: publicAccount(target) });
});

app.post('/api/admin/warn', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const caller = ctx.account;
  const target = ctx.db.accounts.find((a) => a.id === String(req.body?.userId || ''));
  if (!target) return res.status(404).json({ success: false, message: 'User not found.' });
  if (target.id === caller.id) return res.status(400).json({ success: false, message: 'You cannot warn yourself.' });
  if (!Array.isArray(target.warnings)) target.warnings = [];
  const level = warnLevelOf(target) + 1;
  if (level > WARN_MAX_LEVEL) return res.status(409).json({ success: false, message: `${target.username} is already at warning ${WARN_MAX_LEVEL} (the maximum).` });
  const owner = isOpenChatOwner(caller);
  if (level <= 2) {
    if (!owner && caller.isAdmin !== true) return res.status(403).json({ success: false, message: 'Only admins and the owner can give warnings 1–2.' });
  } else if (!owner) {
    return res.status(403).json({ success: false, message: `Warning ${level} can only be given by the owner.` });
  }
  const now = Date.now();
  const hours = WARN_HOURS[level] || 0;
  const muteUntil = hours ? now + hours * 60 * 60 * 1000 : 0;
  const reason = String(req.body?.reason || '').trim().slice(0, 300);
  target.warnings.push({ level, byId: caller.id, byUsername: caller.username, reason, ts: now, muteUntil: muteUntil || null, durationHours: hours || null });
  recomputeWarnEffects(target);
  if (level >= 6 && muteUntil) { target.lockNoticeAt = muteUntil; target.lockNotifiedAt = null; }
  saveDb(ctx.db);
  addNotification(target.id, {
    type: 'warning', category: 'activity', important: true,
    title: `Warning ${level} from ${caller.username}`,
    body: reason || (level >= 6 ? `Your account is locked for ${hours} hours. You will be notified when it is ready again.`
      : muteUntil ? `You cannot chat for ${hours} hours.`
      : level === 1 ? 'Warning 1: you can only chat in your groups (servers).'
      : level === 2 ? 'Warning 2: you can only chat in direct messages.'
      : `This is warning ${level} of ${WARN_MAX_LEVEL}.`),
    actor: { id: caller.id, username: caller.username, avatar: avatarOf(caller), avatarOutline: caller.avatarOutline || 'none', isBot: false },
    target: { view: 'server', channel: 'general' },
  });
  res.json({ success: true, user: publicAccount(target), warnCount: target.warnings.length, warnLevel: warnLevelOf(target), level, mutedUntil: muteUntilOf(target), lockedUntil: Number(target.accountLockedUntil || 0) });
});

app.post('/api/admin/warnings/clear', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const caller = ctx.account;
  if (!isOpenChatOwner(caller) && caller.isAdmin !== true)
    return res.status(403).json({ success: false, message: 'Only admins and the owner can remove warnings.' });
  const target = ctx.db.accounts.find((a) => a.id === String(req.body?.userId || ''));
  if (!target) return res.status(404).json({ success: false, message: 'User not found.' });
  if (!Array.isArray(target.warnings)) target.warnings = [];
  const level = req.body?.level != null ? Number(req.body.level) : null;
  if (level != null && (!Number.isInteger(level) || level < 1 || level > WARN_MAX_LEVEL))
    return res.status(400).json({ success: false, message: 'Warning level must be 1–' + WARN_MAX_LEVEL + '.' });
  const before = target.warnings.length;
  target.warnings = level == null ? [] : target.warnings.filter(w => Number(w.level) !== level);
  recomputeWarnEffects(target);
  if (!accountLocked(target)) { target.lockNoticeAt = null; target.lockNotifiedAt = null; }
  saveDb(ctx.db);
  addNotification(target.id, {
    type: 'warning_cleared', category: 'activity', important: true,
    title: level == null ? 'Your warnings were cleared' : `Warning ${level} was removed`,
    body: level == null ? `${caller.username} cleared all your warnings. Your chat/access restrictions from warnings are lifted.`
      : `${caller.username} removed warning ${level} from your account.${accountLocked(target) ? '' : ' Your chat/access restrictions were recomputed.'}`,
    actor: { id: caller.id, username: caller.username, avatar: avatarOf(caller), avatarOutline: caller.avatarOutline || 'none', isBot: false },
    target: { view: 'server', channel: 'general' },
  });
  res.json({ success: true, removed: before - target.warnings.length, user: publicAccount(target), warnCount: target.warnings.length, warnLevel: warnLevelOf(target), mutedUntil: muteUntilOf(target), lockedUntil: Number(target.accountLockedUntil || 0) });
});

// ---------- scoped secrets (for bots) ----------
// A secret is separate from any id: bots present it to /api/bot/secret to read
// and send only inside the scope it was minted for (an account, a DM thread, a
// DM message, a server, or a channel). Secrets are copyable by right-click in
// the web app, but only by: yourself for your own profile, the owner for any
// account, admins for admin accounts, DM participants for DM/message secrets,
// and the server owner for server/channel secrets. Treat secrets like
// passwords — anyone holding one can act inside its scope.
const SECRETS_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'secrets.json');
function loadSecrets() {
  const d = readJson(SECRETS_FILE, {});
  return {
    account: d?.account && typeof d.account === 'object' ? d.account : {},
    dm: d?.dm && typeof d.dm === 'object' ? d.dm : {},
    dmMessages: d?.dmMessages && typeof d.dmMessages === 'object' ? d.dmMessages : {},
    servers: d?.servers && typeof d.servers === 'object' ? d.servers : {},
    channels: d?.channels && typeof d.channels === 'object' ? d.channels : {},
  };
}
function saveSecrets(d) { writeJson(SECRETS_FILE, d); }
function newSecret() { return 'ocsecret_' + crypto.randomBytes(24).toString('hex'); }
function secretEntry(store, bucket, key, viewer, extra = {}) {
  let e = store[bucket][key];
  if (!e || typeof e.secret !== 'string') {
    e = { secret: newSecret(), byId: viewer.id, byUsername: viewer.username, ts: Date.now(), ...extra };
    store[bucket][key] = e;
    saveSecrets(store);
  }
  return e;
}
function findDmSecretContext(messageId, viewerId) {
  const dms = readJson(DM_FILE, {});
  for (const [key, list] of Object.entries(dms)) {
    if (!key.split('|').includes(viewerId)) continue;
    const m = (list || []).find(x => x.id === messageId);
    if (m) return { key, message: m, other: key.split('|').find(id => id !== viewerId) };
  }
  return null;
}

app.post('/api/secrets/get-or-create', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const me = ctx.account, db = ctx.db, store = loadSecrets();
  const { scope } = req.body || {};
  const deny = () => res.status(403).json({ success: false, message: 'You cannot copy that secret.' });
  if (scope === 'account') {
    const target = db.accounts.find(a => a.id === String(req.body?.accountId || ''));
    if (!target) return res.status(404).json({ success: false, message: 'Account not found.' });
    const can = target.id === me.id || isOpenChatOwner(me) || (isAdminAccount(me) && target.isAdmin === true);
    if (!can) return deny();
    return res.json({ success: true, secret: secretEntry(store, 'account', target.id, me).secret });
  }
  if (scope === 'dm') {
    const other = String(req.body?.dmWith || '');
    if (!other || other === me.id || !areFriends(me.id, other)) return deny();
    const key = dmKey(me.id, other);
    return res.json({ success: true, secret: secretEntry(store, 'dm', key, me, { dmKey: key, withId: other }).secret });
  }
  if (scope === 'dmMessage') {
    const found = findDmSecretContext(String(req.body?.messageId || ''), me.id);
    if (!found) return deny();
    return res.json({ success: true, secret: secretEntry(store, 'dmMessages', found.message.id, me, { dmKey: found.key, withId: found.other, messageId: found.message.id }).secret });
  }
  if (scope === 'server') {
    const serverId = String(req.body?.serverId || '');
    if (serverId === 'main') {
      if (!isOpenChatOwner(me)) return deny();
      return res.json({ success: true, secret: secretEntry(store, 'servers', 'main', me, { serverId: 'main' }).secret });
    }
    const srv = loadServers().servers.find(s => s.id === serverId);
    if (!srv || srv.ownerId !== me.id) return deny();
    return res.json({ success: true, secret: secretEntry(store, 'servers', serverId, me, { serverId }).secret });
  }
  if (scope === 'channel') {
    const channelId = String(req.body?.channelId || '');
    let serverId = String(req.body?.serverId || '');
    if (!serverId && channelId.includes(':')) serverId = channelId.split(':')[0];
    if (!serverId || serverId === 'main') {
      if (!isOpenChatOwner(me)) return deny();
      return res.json({ success: true, secret: secretEntry(store, 'channels', 'main|' + channelId, me, { serverId: 'main', channelId }).secret });
    }
    const srv = loadServers().servers.find(s => s.id === serverId);
    if (!srv || srv.ownerId !== me.id || !srv.channels.some(c => `${serverId}:${c.id}` === channelId)) return deny();
    return res.json({ success: true, secret: secretEntry(store, 'channels', serverId + '|' + channelId, me, { serverId, channelId }).secret });
  }
  return res.status(400).json({ success: false, message: 'Unknown secret scope.' });
});

function findSecret(secret) {
  if (typeof secret !== 'string' || !secret.startsWith('ocsecret_')) return null;
  const store = loadSecrets();
  for (const bucket of ['account', 'dm', 'dmMessages', 'servers', 'channels'])
    for (const [key, e] of Object.entries(store[bucket]))
      if (e && e.secret === secret) return { scope: bucket, key, entry: e };
  return null;
}

// Bot API: { secret, action: 'profile'|'messages'|'send', ... }
// messages: { channel } or { dmWith } or { messageId } (dmMessage scope reads one message)
// send:     { content, channel } or { content, dmWith }
app.post('/api/bot/secret', (req, res) => {
  const found = findSecret(req.body?.secret);
  if (!found) return res.status(401).json({ success: false, message: 'Invalid secret.' });
  const db = loadDb();
  const actor = db.accounts.find(a => a.id === found.entry.byId);
  if (!actor || !isApprovedAccount(actor)) return res.status(403).json({ success: false, message: 'Secret owner account is not available.' });
  const scope = found.scope, e = found.entry, action = String(req.body?.action || '');
  const denyScope = () => res.status(403).json({ success: false, message: 'This secret cannot do that.' });
  const author = { id: actor.id, username: actor.username, discriminator: actor.discriminator || '', avatar: avatarOf(actor) || null, avatarOutline: actor.avatarOutline || 'none' };
  const pushChannel = (chat, channel, content) => {
    const list = (chat.messages[channel] ??= []);
    const ts = Math.max(Date.now(), (list.at(-1)?.ts ?? 0) + 1);
    const msg = { id: `${ts}-${crypto.randomBytes(3).toString('hex')}`, ts, content, author, replyTo: null, attachment: null, reactions: {}, pinned: false, editedAt: null, seenBy: [actor.id] };
    list.push(msg);
    if (list.length > 500) list.splice(0, list.length - 500);
    return msg;
  };
  const pushDm = (dms, key, content) => {
    const list = (dms[key] ??= []);
    const ts = Math.max(Date.now(), (list.at(-1)?.ts ?? 0) + 1);
    const msg = { id: `${ts}-${crypto.randomBytes(3).toString('hex')}`, ts, content, author, replyTo: null, attachment: null, reactions: {}, pinned: false, editedAt: null, seenBy: [actor.id] };
    list.push(msg);
    if (list.length > 500) list.splice(0, list.length - 500);
    return msg;
  };

  if (action === 'profile') {
    if (scope !== 'account') return denyScope();
    return res.json({ success: true, user: publicAccount(actor), profile: cardOf(actor) });
  }

  // Resolve the requested target and check it sits inside the secret's scope.
  const reqChannel = String(req.body?.channel || '');
  const reqDmWith = String(req.body?.dmWith || '');
  const reqMessageId = String(req.body?.messageId || '');
  let mode = null; // 'channel' | 'dm' | 'message'
  let channel = '', dmWith = '', msgId = '';
  if (scope === 'account') {
    if (reqChannel) { mode = 'channel'; channel = reqChannel; }
    else if (reqMessageId) { mode = 'message'; msgId = reqMessageId; }
    else if (reqDmWith) { mode = 'dm'; dmWith = reqDmWith; }
  } else if (scope === 'dm') {
    dmWith = reqDmWith || e.withId;
    if (!dmWith || dmKey(actor.id, dmWith) !== e.dmKey) return denyScope();
    mode = 'dm';
  } else if (scope === 'dmMessages') {
    if (action === 'read' || action === 'messages') { mode = 'message'; msgId = e.messageId; }
    else if (action === 'send') { mode = 'dm'; dmWith = e.withId; }
    else return denyScope();
  } else if (scope === 'servers') {
    if (!reqChannel) return denyScope();
    const inServer = e.serverId === 'main' ? !reqChannel.includes(':') : reqChannel.startsWith(e.serverId + ':');
    if (!inServer) return denyScope();
    mode = 'channel'; channel = reqChannel;
  } else if (scope === 'channels') {
    if (reqChannel !== e.channelId) return denyScope();
    mode = 'channel'; channel = reqChannel;
  }
  if (!mode) return denyScope();

  if (action === 'read' || action === 'messages') {
    if (mode === 'channel') {
      const chat = loadChat();
      if (!channelAccess(actor, channel, chat)) return denyScope();
      const list = Array.isArray(chat.messages[channel]) ? chat.messages[channel] : [];
      return res.json({ success: true, messages: withAuthorAvatars(list.slice(-100)) });
    }
    if (mode === 'dm') {
      const key = dmKey(actor.id, dmWith);
      const dms = readJson(DM_FILE, {});
      return res.json({ success: true, messages: withAuthorAvatars((dms[key] ?? []).slice(-100)) });
    }
    const dms = readJson(DM_FILE, {});
    let m = null;
    if (e.dmKey && dms[e.dmKey]) m = (dms[e.dmKey] || []).find(x => x.id === msgId);
    if (!m) for (const [k2, list2] of Object.entries(dms)) {
      if (!k2.split('|').includes(actor.id)) continue;
      m = (list2 || []).find(x => x.id === msgId);
      if (m) break;
    }
    if (!m) return res.status(404).json({ success: false, message: 'Message not found.' });
    return res.json({ success: true, messages: withAuthorAvatars([m]) });
  }

  if (action === 'send') {
    const content = String(req.body?.content || '').trim().slice(0, 2000);
    if (!content) return res.status(400).json({ success: false, message: 'Empty message.' });
    const restriction = activeChatRestriction(actor, mode === 'dm' ? 'dm' : 'channel', mode === 'channel' && channel.includes(':'));
    if (restriction) return res.status(restriction.status).json(restriction);
    if (mode === 'channel') {
      const chat = loadChat();
      if (!channelAccess(actor, channel, chat)) return denyScope();
      const msg = pushChannel(chat, channel, content);
      saveChat(chat);
      return res.json({ success: true, message: msg });
    }
    if (mode === 'dm') {
      if (!areFriends(actor.id, dmWith)) return denyScope();
      const key = dmKey(actor.id, dmWith);
      const dms = readJson(DM_FILE, {});
      const msg = pushDm(dms, key, content);
      writeJson(DM_FILE, dms);
      addNotification(dmWith, {
        type: 'direct_message', category: 'activity', important: false,
        title: `Message from ${actor.username}`, body: content,
        actor: { id: actor.id, username: actor.username, avatar: avatarOf(actor) || null, avatarOutline: actor.avatarOutline || 'none', isBot: false },
        target: { view: 'dm', dm: actor.id },
      });
      return res.json({ success: true, message: msg });
    }
    return denyScope();
  }
  return res.status(400).json({ success: false, message: 'Unknown action. Use profile, messages, or send.' });
});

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
  const ctx = actorUser(req, res); if (!ctx) return;
  res.json({ success: true, channels: loadChat().channels, isOwner: isOpenChatOwner(ctx.account) });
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
  const ctx = actorUser(req, res); if (!ctx) return;
  const channel = String(req.query.channel || '');
  const chat = loadChat();
  if (!channelAccess(ctx.account, channel, chat)) return res.status(404).json({ success: false, message: 'Channel not found.' });
  const list = Array.isArray(chat.messages[channel]) ? chat.messages[channel] : [];
  if (markSeen(list, ctx.account.id)) saveChat(chat);
  const before = Number(req.query.before || 0);
  const filtered = before > 0 ? list.filter(m => Number(m.ts || 0) < before) : list;
  const page = filtered.slice(-100);
  res.json({ success: true, messages: withAuthorAvatars(page), hasMore: filtered.length > page.length });
});
app.post('/api/chat/messages', channelMessageRateLimit, asyncHandler(async (req, res) => {
  const ctx = actorUser(req, res); if (!ctx) return;
  const a = ctx.account;
  const restriction = activeChatRestriction(a, 'channel', String(req.body?.channel ?? '').includes(':')); if (restriction) return res.status(restriction.status).json(restriction);
  if (localBlocked(a) && String(req.body?.channel ?? '').includes(':')) return res.status(403).json({ success: false, localRestricted: true, message: LOCAL_MSG });
  const channel = String(req.body?.channel ?? '');
  const content = String(req.body?.content ?? '').trim().slice(0, 2000);
  const attachment = validAttachment(req.body?.attachment);
  const chat = loadChat();
  const access = channelAccess(a, channel, chat);
  if ((!content && !attachment) || !access)
    return res.status(400).json({ success: false, message: 'Bad message.' });
  const badWord = checkBadWords(ctx, content, 'send'); if (badWord) return res.status(badWord.status).json(badWord.body);
  const list = (chat.messages[channel] ??= []);
  const replyTarget = req.body?.replyToId ? list.find((m) => m.id === String(req.body.replyToId)) : null;
  const ts = Math.max(Date.now(), (list.at(-1)?.ts ?? 0) + 1);
  list.push({ id: `${ts}-${crypto.randomBytes(3).toString('hex')}`, ts, content,
    author: ctx.author,
    replyTo: replyTarget ? { id: replyTarget.id, username: replyTarget.author?.username || 'Unknown', content: String(replyTarget.content || '').slice(0, 180) } : null,
    attachment, reactions: {}, pinned: false, editedAt: null, seenBy: seenByAuthor(ctx) });
  if (list.length > 500) list.splice(0, list.length - 500);
  const message = list[list.length - 1];
  const savedChat = saveChat(chat);
  res.json({ success: true, message });
  savedChat?.catch(() => {});
  // Notifications are not needed to confirm the send. Do them after the reply
  // so the sender never waits for the fan-out to other accounts.
  setImmediate(() => { try { notifyChannelMessage(a, channel, content, access); } catch {} });
  ownerLog('MSG', `[${logField(access.serverName || (loadServerConfig().name + ' (main)'))}] #${logField(access.channelName)} <- ${whoLabel(ctx.author, a)}`);
}));
app.patch('/api/chat/messages/:id', asyncHandler(async (req, res) => {
  const ctx = actorUser(req, res); if (!ctx) return;
  const a = ctx.account, selfId = ctx.author.id;
  const channel = String(req.query.channel ?? '');
  const chat = loadChat();
  if (!channelAccess(a, channel, chat)) return res.status(404).json({ success: false, message: 'Channel not found.' });
  const list = Array.isArray(chat.messages[channel]) ? chat.messages[channel] : [];
  const message = list.find((m) => m.id === req.params.id);
  if (!message) return res.status(404).json({ success: false, message: 'Message not found.' });
  const b = req.body ?? {};
  if (b.content !== undefined) {
    if (message.author.id !== selfId) return res.status(403).json({ success: false, message: 'You can only edit your own messages.' });
    const content = String(b.content).trim().slice(0, 2000);
    if (!content) return res.status(400).json({ success: false, message: 'Message cannot be empty.' });
    const badWord = checkBadWords(ctx, content, 'edit'); if (badWord) return res.status(badWord.status).json(badWord.body);
    message.content = content; message.editedAt = Date.now();
  }
  if (typeof b.pinned === 'boolean') {
    if (message.author?.id !== selfId && !isOpenChatOwner(a)) return res.status(403).json({ success: false, message: 'You can only pin your own messages.' });
    message.pinned = b.pinned;
  }
  if (typeof b.reaction === 'string') {
    if (!ALLOWED_REACTIONS.has(b.reaction)) return res.status(400).json({ success: false, message: 'Unsupported reaction.' });
    message.reactions ??= {};
    const users = Array.isArray(message.reactions[b.reaction]) ? message.reactions[b.reaction] : [];
    message.reactions[b.reaction] = users.includes(selfId) ? users.filter((id) => id !== selfId) : [...users, selfId];
    if (!message.reactions[b.reaction].length) delete message.reactions[b.reaction];
  }
  await saveChat(chat);
  res.json({ success: true, message });
}));
app.delete('/api/chat/messages/:id', asyncHandler(async (req, res) => {
  const ctx = actorUser(req, res); if (!ctx) return;
  const chat = loadChat();
  if (!channelAccess(ctx.account, String(req.query.channel ?? ''), chat)) return res.status(404).json({ success: false, message: 'Not found.' });
  const list = chat.messages[String(req.query.channel)] ?? [];
  const i = list.findIndex((m) => m.id === req.params.id && m.author.id === ctx.author.id);
  if (i < 0) return res.status(404).json({ success: false, message: 'Not found.' });
  list.splice(i, 1);
  await saveChat(chat);
  res.json({ success: true });
}));
app.get('/api/chat/members', (req, res) => {
  const ctx = actorUser(req, res); if (!ctx) return;
  let accounts = loadDb().accounts.filter(isApprovedAccount);
  const serverId = String(req.query.server || '');
  if (serverId) {
    const srv = loadServers().servers.find(x => x.id === serverId);
    if (!srv || (!srv.members.includes(ctx.account.id) && !(ctx.account.ownerId && srv.members.includes(ctx.account.ownerId)) && !isAdminAccount(ctx.account))) return res.status(404).json({ success: false, message: 'Server not found.' });
    accounts = accounts.filter(a => srv.members.includes(a.id) || (ctx.account.ownerId && a.id === ctx.account.ownerId));
  }
  const members = accounts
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
  const raw = JSON.stringify(value, null, 2);
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const temp = path.join(dir, `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  try {
    fs.writeFileSync(temp, raw, { mode: 0o600, flag: 'wx' });
    fs.renameSync(temp, file);
    try { fs.chmodSync(file, 0o600); } catch {}
  } finally {
    try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch {}
  }
  return scheduleDataFileSync(file, raw);
}

// ---------- join announcements ----------
// Posts "{user} Joined OpenChat and OpenChat main server!" in #bot-messages as
// the bot that owns this token (the bot must exist in bots.json).
const WELCOME_BOT_TOKEN = process.env.OPENCHAT_WELCOME_BOT_TOKEN || 'ocbot_c4a495689b6b3df43ea0f57a4d64a05c818e659573c986b1';
function announceJoin(account) {
  try {
    const bot = loadBots().bots.find((b) => b.token === WELCOME_BOT_TOKEN);
    if (!bot) { console.warn('Join announcement skipped: the welcome bot token was not found in bots.json.'); return; }
    const chat = loadChat();
    if (!chat.channels.some((c) => c.id === 'bot-messages')) return;
    const list = (chat.messages['bot-messages'] ??= []);
    const ts = Math.max(Date.now(), (list.at(-1)?.ts ?? 0) + 1);
    list.push({ id: `${ts}-${crypto.randomBytes(3).toString('hex')}`, ts, content: `${account.username} Joined OpenChat and OpenChat main server!`,
      author: botAuthor(bot), replyTo: null, attachment: null, reactions: {}, pinned: false, editedAt: null, seenBy: [bot.id] });
    if (list.length > 500) list.splice(0, list.length - 500);
    saveChat(chat);
    ownerLog('JOIN', `[${logField(loadServerConfig().name)} (main)] new account ${logField(account.username, 40)}`);
  } catch { console.error('OpenChat join announcement failed.'); }
}

// ---------- bots ----------
// Bots are lightweight identities owned by an account. They authenticate with
// a token (ocbot_...) instead of a session and post under their own tag/name.
const BOTS_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'bots.json');
const BOTS_PER_ACCOUNT = 3;
const BOT_TAG_RE = /^[a-zA-Z0-9_.-]{2,32}$/;
function loadBots() {
  const data = readJson(BOTS_FILE, { bots: [] });
  const bots = data && Array.isArray(data.bots) ? data.bots : [];
  return {
    bots: bots.filter((b) => b && typeof b.id === 'string' && typeof b.ownerId === 'string' &&
      typeof b.tag === 'string' && typeof b.token === 'string'),
  };
}
function saveBots(data) { writeJson(BOTS_FILE, data); }
function botIsBrand(bot) { return bot?.isBot === false || bot?.brand === true; }
function publicBot(bot) {
  return {
    id: bot.id,
    tag: bot.tag,
    name: bot.name || bot.tag,
    avatar: bot.avatar || null,
    token: bot.token,
    createdAt: bot.createdAt || null,
    isBot: !botIsBrand(bot),
    brand: botIsBrand(bot),
    kind: botIsBrand(bot) ? 'brand' : 'bot',
  };
}
function newBotToken() { return 'ocbot_' + crypto.randomBytes(24).toString('hex'); }
function botAuthor(bot) {
  return { id: bot.id, username: bot.tag, discriminator: '', avatar: bot.avatar || null, isBot: !botIsBrand(bot), ownerId: bot.ownerId };
}
// A linked account is stored in bots.json AND mirrored as an account in
// accounts.json. The account record holds its profile, friends and servers,
// so it behaves like a normal account while staying linked to its owner.
function botAccountRecord(bot, existing) {
  const isBot = !botIsBrand(bot);
  const base = existing && typeof existing === 'object' ? existing : {};
  return {
    ...base,
    id: bot.id,
    username: bot.tag,
    discriminator: '',
    salt: '',
    passwordHash: null,
    email: null,
    emailVerified: false,
    displayName: bot.name || bot.tag,
    avatar: bot.avatar || base.avatar || DEFAULT_AVATAR,
    avatarOutline: base.avatarOutline || 'none',
    createdAt: bot.createdAt || base.createdAt || Date.now(),
    approved: true,
    isAdmin: false,
    adminSince: null,
    warnings: Array.isArray(base.warnings) ? base.warnings : [],
    isBot,
    brand: !isBot,
    ownerId: bot.ownerId,
    local: false,
    status: STATUSES.includes(base.status) ? base.status : 'online',
    bio: base.bio || '',
    banner: base.banner || null,
    customStatus: base.customStatus || '',
    deviceIds: [],
  };
}
function syncBotAccount(db, bot) {
  const i = db.accounts.findIndex((a) => a.id === bot.id);
  const existing = i >= 0 ? db.accounts[i] : null;
  const rec = botAccountRecord(bot, existing);
  if (i >= 0) db.accounts[i] = rec; else db.accounts.push(rec);
  applyIdentityHashes(rec);
  return rec;
}
function updateBotAccount(db, bot) {
  const account = db.accounts.find((a) => a.id === bot.id);
  if (!account) return syncBotAccount(db, bot);
  account.username = bot.tag;
  account.displayName = bot.name || bot.tag;
  account.avatar = bot.avatar || account.avatar || DEFAULT_AVATAR;
  account.isBot = !botIsBrand(bot);
  account.brand = botIsBrand(bot);
  account.ownerId = bot.ownerId;
  applyIdentityHashes(account);
  return account;
}
function syncBotMirrorFromAccount(account) {
  if (!account || !account.ownerId) return;
  const data = loadBots();
  const bot = data.bots.find((b) => b.id === account.id);
  if (!bot) return;
  let changed = false;
  if (bot.tag !== account.username) { bot.tag = account.username; changed = true; }
  const display = account.displayName || account.username;
  if ((bot.name || bot.tag) !== display) { bot.name = display; changed = true; }
  const nextAvatar = avatarOf(account) || null;
  if ((bot.avatar || null) !== nextAvatar) { bot.avatar = nextAvatar; changed = true; }
  if (changed) saveBots(data);
}
function bearerFor(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}
function botForRequest(req) {
  const token = bearerFor(req);
  if (!token || !token.startsWith('ocbot_')) return null;
  return loadBots().bots.find((b) => b.token === token) || null;
}
// Returns { db, account, bot, author } for a linked-account token or a normal session.
// Linked accounts now use their own account record and identity, linked to the owner.
function actorUser(req, res) {
  const account = chatUser(req, res);
  if (!account) return null;
  let bot = null;
  if (account.isBot) bot = loadBots().bots.find((b) => b.id === account.id) || { id: account.id, tag: account.username, name: account.displayName, ownerId: account.ownerId, avatar: account.avatar };
  return {
    db: null, account, bot,
    author: { id: account.id, username: account.username, displayName: account.displayName || '', discriminator: account.discriminator || '', avatar: avatarOf(account), avatarOutline: account.avatarOutline || 'none', isBot: account.isBot === true, ...(account.ownerId ? { ownerId: account.ownerId } : {}) },
  };
}
// Messages store a lightweight author snapshot. Older messages (and any sent
// before avatars were included) have no avatar, so fill it from the live account
// or bot when the history is read. This also drops the old stock placeholder.
function withAuthorAvatars(messages) {
  if (!Array.isArray(messages) || !messages.length) return messages;
  const db = loadDb();
  const accountsById = new Map(db.accounts.map((a) => [a.id, a]));
  let botsById = null;
  for (const m of messages) {
    if (!m || !m.author) continue;
    const account = accountsById.get(m.author.id);
    if (account) {
      m.author.avatar = avatarOf(account);
      m.author.displayName = account.displayName || '';
      m.author.avatarOutline = account.avatarOutline || 'none';
      continue;
    }
    if (!botsById) botsById = new Map(loadBots().bots.map((b) => [b.id, b]));
    const bot = botsById.get(m.author.id);
    if (bot) { m.author.avatar = bot.avatar || null; m.author.avatarOutline = 'none'; }
  }
  return messages;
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
  if (isOpenChatOwner(account) || account?.ownerId) return null;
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
  if (owner) addNotification(owner.id, { type: 'ban_appeal', title: `Ban appeal from ${account.username}`, body: message.slice(0, 220), actor: notificationActor(account), target: { view: 'admin' }, important: true });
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
    users: db.accounts.filter(a => !isOpenChatOwner(a)).map(a => ({ id: a.id, username: a.username, discriminator: a.discriminator, email: a.email || '', createdAt: a.createdAt, strikeLevel: Number(a.strikeLevel || 0), chatMutedUntil: Number(a.chatMutedUntil || 0), dmMutedUntil: Number(a.dmMutedUntil || 0), isAdmin: a.isAdmin === true, bugHunter: bugHunterLevel(a.id), online: presence(a) !== 'offline', warnCount: warnCountOf(a), warnLevel: warnLevelOf(a), mutedUntil: muteUntilOf(a), lockedUntil: Number(a.accountLockedUntil || 0) })),
    bannedUsers: archived.accounts.map(a => ({ id: a.id, username: a.username, discriminator: a.discriminator, email: isOpenChatOwner(a) ? '' : (a.email || ''), createdAt: a.createdAt, bannedAt: a.bannedAt, banReason: a.banReason || '' })),
    appeals: archived.appeals.filter(a => a.status === 'pending'),
    blockedUsernames: archived.blockedUsernames,
    blockedPasswordCount: archived.blockedPasswordHashes.length,
    blockedPasswordHashes: archived.blockedPasswordHashes,
    server: { ...publicServerConfig(), channels: loadChat().channels.map(c => ({ id:c.id, name:c.name, category:c.cat || 'Text Channels' })) },
  });
});
app.get('/api/admin/overview', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  if (!isOpenChatOwner(me)) return res.status(403).json({ success: false, message: 'Owner access required.' });
  const db = loadDb(), archived = loadArchive();
  const approved = db.accounts.filter(isApprovedAccount);
  const now = Date.now();
  const chat = loadChat();
  const mainMessages = Object.values(chat.messages || {}).reduce((n, l) => n + (Array.isArray(l) ? l.length : 0), 0);
  const dms = readJson(DM_FILE, {});
  const dmMessages = Object.values(dms).reduce((n, l) => n + (Array.isArray(l) ? l.length : 0), 0);
  const servers = loadServers().servers;
  let pendingCodes = 0;
  for (const ch of emailVerificationChallenges.values()) if (ch.expiresAt > now) pendingCodes++;
  const groupsAll = readJson(GROUPS_FILE, {});
  res.json({ success: true, overview: {
    usersJoined: approved.length,
    onlineNow: approved.filter(a => presence(a) !== 'offline').length,
    admins: approved.filter(a => a.isAdmin === true).length,
    pendingAdminApps: approved.filter(a => a.application && a.application.status === 'pending').length,
    pendingCodes,
    pendingAppeals: archived.appeals.filter(a => a.status === 'pending').length,
    bannedUsers: archived.accounts.length,
    totalWarnings: approved.reduce((n, a) => n + warnCountOf(a), 0),
    mutedNow: approved.filter(a => muteUntilOf(a) > now).length,
    lockedNow: approved.filter(a => Number(a.accountLockedUntil || 0) > now).length,
    servers: servers.length,
    serverMembers: servers.reduce((n, s) => n + (s.members?.length || 0), 0),
    bots: loadBots().bots.length,
    groups: Object.values(groupsAll).reduce((n, l) => n + (Array.isArray(l) ? l.length : 0), 0),
    mainMessages, dmMessages,
    channels: chat.channels.length,
  }});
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

// ---------- owner chat log (chat_owner_log.txt) ----------
// Written in the background (batched, non-blocking) so heavy chat traffic never
// slows requests. Only metadata is recorded (time, server, channel, who) -
// never message text. The owner panel reads just the last 25 lines.
const OWNER_LOG_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'chat_owner_log.txt');
const OWNER_LOG_MAX_BYTES = 5 * 1024 * 1024;
const OWNER_LOG_TAIL_LINES = 25;
let ownerLogQueue = [], ownerLogInflight = [], ownerLogTimer = null, ownerLogWriting = false;
function logField(value, max = 60) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim().slice(0, max);
}
function ownerLog(kind, detail) {
  ownerLogQueue.push(`${new Date().toISOString()}  ${logField(kind, 12).padEnd(8)} ${logField(detail, 260)}`);
  if (ownerLogQueue.length > 5000) ownerLogQueue.splice(0, ownerLogQueue.length - 5000);
  if (!ownerLogTimer && !ownerLogWriting) { ownerLogTimer = setTimeout(flushOwnerLog, 250); ownerLogTimer.unref?.(); }
}
async function flushOwnerLog() {
  ownerLogTimer = null;
  if (ownerLogWriting || !ownerLogQueue.length) return;
  ownerLogWriting = true;
  ownerLogInflight = ownerLogQueue; ownerLogQueue = [];
  try {
    try {
      const st = await fs.promises.stat(OWNER_LOG_FILE);
      if (st.size > OWNER_LOG_MAX_BYTES) await fs.promises.rename(OWNER_LOG_FILE, OWNER_LOG_FILE + '.1');
    } catch {}
    await fs.promises.appendFile(OWNER_LOG_FILE, ownerLogInflight.join('\n') + '\n', { mode: 0o600 });
    try {
      const logText = await fs.promises.readFile(OWNER_LOG_FILE, 'utf8');
      scheduleDataFileSync(OWNER_LOG_FILE, logText);
    } catch {}
  } catch { console.error('OpenChat owner log write failed.'); }
  finally {
    ownerLogInflight = []; ownerLogWriting = false;
    if (ownerLogQueue.length && !ownerLogTimer) { ownerLogTimer = setTimeout(flushOwnerLog, 250); ownerLogTimer.unref?.(); }
  }
}
async function readOwnerLogTail() {
  let lines = [];
  try {
    const fh = await fs.promises.open(OWNER_LOG_FILE, 'r');
    try {
      const { size } = await fh.stat();
      const len = Math.min(size, 32 * 1024);
      const buf = Buffer.alloc(len);
      if (len) await fh.read(buf, 0, len, size - len);
      lines = buf.toString('utf8').split('\n');
      if (size > len) lines.shift(); // first line may be cut in half
    } finally { await fh.close(); }
  } catch (err) { if (err.code !== 'ENOENT') throw err; }
  return lines.filter(Boolean).concat(ownerLogInflight, ownerLogQueue).slice(-OWNER_LOG_TAIL_LINES);
}
process.on('exit', () => {
  const rest = [...ownerLogQueue];
  if (rest.length) { try { fs.appendFileSync(OWNER_LOG_FILE, rest.join('\n') + '\n', { mode: 0o600 }); } catch {} }
});
function whoLabel(author, account) {
  const base = `${logField(author?.username || account?.username, 40)}${author?.isBot ? ' (bot)' : (account?.discriminator ? '#' + account.discriminator : '')}`;
  return base;
}
app.get('/api/admin/owner-log', async (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  if (!isOpenChatOwner(me)) return res.status(403).json({ success: false, message: 'Owner access required.' });
  try { res.json({ success: true, file: 'chat_owner_log.txt', lines: await readOwnerLogTail() }); }
  catch { res.status(500).json({ success: false, message: 'Could not read the owner log.' }); }
});

// ---------- user-created servers + one-time join links ----------
// Each server has its own member list and a "general" channel. Channel ids are
// namespaced as "<serverId>:<channelId>" so the existing message routes work.
// An invite link works for exactly one person and never expires.
const SERVERS_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'user-servers.json');
const SERVERS_PER_ACCOUNT = 5;
const SERVER_MAX_MEMBERS = 500;
const OPEN_INVITES_PER_SERVER = 50;
const INVITE_CODE_RE = /^[A-Za-z0-9_-]{12}$/;
function loadServers() {
  const data = readJson(SERVERS_FILE, {});
  return { servers: Array.isArray(data?.servers) ? data.servers : [], invites: Array.isArray(data?.invites) ? data.invites : [] };
}
function saveServers(data) { writeJson(SERVERS_FILE, data); }
function cleanServerText(value, max) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
function validateServerText(name, description) {
  if (name.length < 2 || name.length > 48) return 'Server name must be 2–48 characters.';
  const reserved = new Set(['openchat', String(loadServerConfig().name || '').toLowerCase()]);
  if (reserved.has(name.toLowerCase())) return 'That name is reserved. Choose a different server name.';
  if (findBadWord(name) || findBadWord(description)) return 'Please choose a friendlier name or description.';
  return null;
}
function parseServerIcon(value) {
  if (value === null || value === '') return { ok: true, icon: null };
  const match = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(String(value));
  if (!match) return { ok: false, message: 'Server picture must be PNG, JPEG, WebP or GIF.' };
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length > 512 * 1024) return { ok: false, message: 'Server picture must be 512 KB or smaller.' };
  const head = bytes.subarray(0, 12);
  const validSignature = (match[1] === 'png' && head[0] === 0x89 && head.toString('latin1', 1, 4) === 'PNG') ||
    (match[1] === 'jpeg' && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) ||
    (match[1] === 'webp' && head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP') ||
    (match[1] === 'gif' && ['GIF87a', 'GIF89a'].includes(head.toString('ascii', 0, 6)));
  if (!validSignature || !isSafeImageBuffer(match[1], bytes)) return { ok: false, message: 'That image is invalid or its dimensions are too large (maximum 4096 × 4096).' };
  return { ok: true, icon: String(value) };
}
function publicUserServer(srv, me, accounts) {
  return {
    id: srv.id, name: srv.name, description: srv.description || '', icon: srv.icon || null, ownerId: srv.ownerId,
    ownerName: accounts.find(a => a.id === srv.ownerId)?.username || 'Former member',
    isOwner: srv.ownerId === me.id, memberCount: srv.members.length, createdAt: srv.createdAt,
    isMember: srv.members.includes(me.id),
    canModerate: isAdminAccount(me) && srv.ownerId !== me.id,
    channels: srv.channels.map(c => ({ id: `${srv.id}:${c.id}`, name: c.name, cat: c.cat || 'Text Channels' })),
  };
}
function newInvite(data, serverId, createdBy) {
  let code;
  do { code = crypto.randomBytes(9).toString('base64url'); } while (data.invites.some(i => i.code === code));
  const invite = { code, serverId, createdBy, createdAt: Date.now(), usedBy: null, usedAt: null };
  data.invites.push(invite);
  return invite;
}
// Resolves "<serverId>:<channel>" (or a main-server channel) and checks the
// account may use it. Returns null when it does not exist or is not allowed.
function channelAccess(account, channelId, chat = loadChat()) {
  const id = String(channelId || '');
  const main = chat.channels.find(c => c.id === id);
  if (main) return { serverId: null, serverName: null, channelId: id, channelName: main.name, memberIds: null };
  const m = /^(srv-[a-f0-9-]+):([a-z0-9-]{1,32})$/.exec(id);
  if (!m || !account) return null;
  const srv = loadServers().servers.find(s => s.id === m[1]);
  const channel = srv?.channels.find(c => c.id === m[2]);
  if (!srv || !channel) return null;
  const linkedOwner = account.ownerId && srv.members.includes(account.ownerId) ? account.ownerId : null;
  if (!srv.members.includes(account.id) && !linkedOwner && !isAdminAccount(account)) return null;
  return { serverId: srv.id, serverName: srv.name, channelId: id, channelName: channel.name, memberIds: new Set([...srv.members, ...(linkedOwner ? [linkedOwner] : [])]) };
}
function removeAccountFromServers(accountId) {
  const data = loadServers();
  const owned = new Set(data.servers.filter(s => s.ownerId === accountId).map(s => s.id));
  data.servers = data.servers.filter(s => !owned.has(s.id));
  for (const s of data.servers) s.members = s.members.filter(id => id !== accountId);
  data.invites = data.invites.filter(i => !owned.has(i.serverId) && i.createdBy !== accountId);
  saveServers(data);
  if (owned.size) {
    const chat = loadChat();
    for (const key of Object.keys(chat.messages)) if ([...owned].some(id => key.startsWith(id + ':'))) delete chat.messages[key];
    saveChat(chat);
  }
}
const serverCreateRateLimit = signedInRateLimit('server-create', 5, 60 * 60 * 1000);
const serverEditRateLimit = signedInRateLimit('server-edit', 40, 60 * 60 * 1000);
const inviteCreateRateLimit = signedInRateLimit('invite-create', 30, 60 * 60 * 1000);
const inviteLookupRateLimit = signedInRateLimit('invite-lookup', 200, 10 * 60 * 1000);
const inviteJoinRateLimit = signedInRateLimit('invite-join', 20, 60 * 60 * 1000);

app.get('/api/servers', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const accounts = loadDb().accounts;
  // The owner and admins are invited to every server: they see all of them
  // and can chat/moderate anywhere (see the "All Users" rail dropdown).
  const all = loadServers().servers;
  const visible = isAdminAccount(me) ? all : all.filter(s => s.members.includes(me.id) || (me.ownerId && s.members.includes(me.ownerId)));
  const servers = visible.map(s => publicUserServer(s, me, accounts));
  res.json({ success: true, servers, limit: SERVERS_PER_ACCOUNT });
});
app.get('/api/public/stats', (_req, res) => {
  const accounts = loadDb().accounts.filter(isApprovedAccount);
  const online = accounts.filter(a => presence(a) !== 'offline').length;
  res.json({ success: true, usersJoined: accounts.length, onlineNow: online });
});
app.get('/api/discover', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const db = loadDb();
  const accounts = db.accounts.filter(isApprovedAccount);
  const byId = new Map(accounts.map(a => [a.id, a]));
  const friendsAll = readJson(FRIENDS_FILE, {});
  const rel = friendsAll[me.id] || { friends: [], incoming: [], outgoing: [] };
  const friendSet = new Set(rel.friends || []);
  const degree = new Map();
  for (const [uid, r] of Object.entries(friendsAll))
    for (const f of (r?.friends || [])) degree.set(f, (degree.get(f) || 0) + 1);
  const people = accounts.map(a => {
    const theirs = new Set(friendsAll[a.id]?.friends || []);
    const mutual = [...friendSet].filter(id => theirs.has(id)).length;
    return {
      ...cardOf(a),
      friendCount: degree.get(a.id) || 0,
      mutualFriends: mutual,
      friendState: a.id === me.id ? 'self' : friendSet.has(a.id) ? 'friend' : (rel.incoming || []).includes(a.id) ? 'incoming' : (rel.outgoing || []).includes(a.id) ? 'outgoing' : 'none',
    };
  }).sort((x, y) => x.username.localeCompare(y.username));
  const servers = loadServers().servers.map(s => publicUserServer(s, me, accounts))
    .sort((x, y) => y.memberCount - x.memberCount || x.name.localeCompare(y.name));
  const groupsAll = readJson(GROUPS_FILE, {});
  const groups = Object.entries(groupsAll).flatMap(([ownerId, items]) =>
    (Array.isArray(items) ? items : []).map(g => ({
      id: g.id, name: g.name, description: g.description || '', ownerId,
      ownerName: byId.get(ownerId)?.username || 'Former member',
      memberCount: (g.members || []).length + 1,
      isMember: ownerId === me.id || (g.members || []).includes(me.id),
      mine: ownerId === me.id,
      createdAt: g.createdAt || 0,
    }))).sort((x, y) => y.memberCount - x.memberCount || x.name.localeCompare(y.name));
  const dmReqStore = loadDmReq();
  const dmRequests = dmReqStore.pending.filter(r => r.toId === me.id).map(r => dmReqUserView(r, db));
  res.json({ success: true, servers, people, groups, dmRequests });
});
app.post('/api/servers', serverCreateRateLimit, (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  if (localBlocked(me)) return res.status(403).json({ success: false, localRestricted: true, message: LOCAL_MSG });
  const name = cleanServerText(req.body?.name, 48), description = cleanServerText(req.body?.description, 240);
  const problem = validateServerText(name, description);
  if (problem) return res.status(400).json({ success: false, message: problem });
  const data = loadServers();
  if (data.servers.filter(s => s.ownerId === me.id).length >= SERVERS_PER_ACCOUNT)
    return res.status(409).json({ success: false, message: `You can own up to ${SERVERS_PER_ACCOUNT} servers.` });
  const srv = { id: `srv-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`, name, description, ownerId: me.id, members: [me.id],
    channels: [{ id: 'general', name: 'general', cat: 'Text Channels' }], createdAt: Date.now() };
  data.servers.push(srv);
  const invite = newInvite(data, srv.id, me.id);
  saveServers(data);
  ownerLog('SERVER', `created "${logField(name)}" (${srv.id}) by ${whoLabel(null, me)}`);
  res.json({ success: true, server: publicUserServer(srv, me, [me]), invite: { code: invite.code, path: `/join/${invite.code}` } });
});
app.patch('/api/servers/:id', serverEditRateLimit, (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const data = loadServers(), srv = data.servers.find(s => s.id === req.params.id);
  if (!srv || (!srv.members.includes(me.id) && !isAdminAccount(me))) return res.status(404).json({ success: false, message: 'Server not found.' });
  if (srv.ownerId !== me.id && !isAdminAccount(me)) return res.status(403).json({ success: false, message: 'Only the server owner (or an admin) can change this.' });
  const name = req.body?.name !== undefined ? cleanServerText(req.body.name, 48) : srv.name;
  const description = req.body?.description !== undefined ? cleanServerText(req.body.description, 240) : (srv.description || '');
  const problem = validateServerText(name, description);
  if (problem) return res.status(400).json({ success: false, message: problem });
  srv.name = name; srv.description = description;
  if (req.body?.icon !== undefined) {
    const parsed = parseServerIcon(req.body.icon);
    if (!parsed.ok) return res.status(400).json({ success: false, message: parsed.message });
    srv.icon = parsed.icon;
  }
  saveServers(data);
  res.json({ success: true, server: publicUserServer(srv, me, loadDb().accounts) });
});
app.delete('/api/servers/:id', serverEditRateLimit, (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const data = loadServers(), srv = data.servers.find(s => s.id === req.params.id);
  if (!srv || !srv.members.includes(me.id)) return res.status(404).json({ success: false, message: 'Server not found.' });
  if (srv.ownerId !== me.id) return res.status(403).json({ success: false, message: 'Only the server owner can delete it.' });
  data.servers = data.servers.filter(s => s.id !== srv.id);
  data.invites = data.invites.filter(i => i.serverId !== srv.id);
  saveServers(data);
  const chat = loadChat();
  for (const key of Object.keys(chat.messages)) if (key.startsWith(srv.id + ':')) delete chat.messages[key];
  saveChat(chat);
  ownerLog('SERVER', `deleted "${logField(srv.name)}" (${srv.id}) by ${whoLabel(null, me)}`);
  res.json({ success: true });
});
app.post('/api/servers/:id/join', serverEditRateLimit, (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  if (localBlocked(me)) return res.status(403).json({ success: false, localRestricted: true, message: LOCAL_MSG });
  const data = loadServers(), srv = data.servers.find(s => s.id === req.params.id);
  if (!srv) return res.status(404).json({ success: false, message: 'Server not found.' });
  if (!srv.members.includes(me.id)) {
    if (srv.members.length >= SERVER_MAX_MEMBERS) return res.status(409).json({ success: false, message: 'This server is full.' });
    srv.members.push(me.id);
    saveServers(data);
    ownerLog('JOIN', `[${logField(srv.name)}] ${whoLabel(null, me)} (discover)`);
  }
  res.json({ success: true, server: publicUserServer(srv, me, loadDb().accounts) });
});
app.post('/api/servers/:id/leave', serverEditRateLimit, (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const data = loadServers(), srv = data.servers.find(s => s.id === req.params.id);
  if (!srv || !srv.members.includes(me.id)) return res.status(404).json({ success: false, message: 'Server not found.' });
  if (srv.ownerId === me.id) return res.status(400).json({ success: false, message: 'Owners cannot leave. Delete the server instead.' });
  srv.members = srv.members.filter(id => id !== me.id);
  saveServers(data);
  ownerLog('LEAVE', `[${logField(srv.name)}] ${whoLabel(null, me)}`);
  res.json({ success: true });
});
// New one-time, never-expiring invite link. "main" is the built-in OpenChat server.
app.post('/api/servers/:id/invites', inviteCreateRateLimit, (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const data = loadServers();
  let serverId = 'main', serverName = loadServerConfig().name;
  if (req.params.id === 'main') {
    if (!isOpenChatOwner(me)) return res.status(403).json({ success: false, message: 'Only the OpenChat owner can create links for this server.' });
  } else {
    const srv = data.servers.find(s => s.id === req.params.id);
    if (!srv || (!srv.members.includes(me.id) && !isAdminAccount(me))) return res.status(404).json({ success: false, message: 'Server not found.' });
    if (srv.ownerId !== me.id && !isAdminAccount(me)) return res.status(403).json({ success: false, message: 'Only the server owner or an admin can create invite links.' });
    serverId = srv.id; serverName = srv.name;
  }
  if (data.invites.filter(i => i.serverId === serverId && !i.usedBy).length >= OPEN_INVITES_PER_SERVER)
    return res.status(409).json({ success: false, message: `This server already has ${OPEN_INVITES_PER_SERVER} unused links. Share one of them first.` });
  const invite = newInvite(data, serverId, me.id);
  saveServers(data);
  ownerLog('INVITE', `[${logField(serverName)}] new one-time link by ${whoLabel(null, me)}`);
  res.json({ success: true, invite: { code: invite.code, path: `/join/${invite.code}` } });
});
function inviteView(me, invite, data) {
  if (invite.serverId === 'main') {
    const cfg = publicServerConfig();
    return { code: invite.code, serverId: 'main', name: cfg.name, description: cfg.description, icon: cfg.icon || null, memberCount: loadDb().accounts.length, isMember: true, status: 'member' };
  }
  const srv = data.servers.find(s => s.id === invite.serverId);
  if (!srv) return null;
  const isMember = srv.members.includes(me.id);
  return { code: invite.code, serverId: srv.id, name: srv.name, description: srv.description || '', icon: srv.icon || null, memberCount: srv.members.length, isMember, status: isMember ? 'member' : (invite.usedBy ? 'used' : 'open') };
}
app.get('/api/invites/:code', inviteLookupRateLimit, (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  if (!INVITE_CODE_RE.test(req.params.code)) return res.status(404).json({ success: false, message: 'This invite link is not valid.' });
  const data = loadServers();
  const invite = data.invites.find(i => i.code === req.params.code);
  const view = invite && inviteView(me, invite, data);
  if (!view) return res.status(404).json({ success: false, message: 'This invite link is no longer valid.' });
  res.json({ success: true, invite: view });
});
app.post('/api/invites/:code/join', inviteJoinRateLimit, (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  if (!INVITE_CODE_RE.test(req.params.code)) return res.status(404).json({ success: false, message: 'This invite link is not valid.' });
  const data = loadServers();
  const invite = data.invites.find(i => i.code === req.params.code);
  if (!invite) return res.status(404).json({ success: false, message: 'This invite link is no longer valid.' });
  if (invite.serverId === 'main') return res.json({ success: true, serverId: 'main', already: true });
  const srv = data.servers.find(s => s.id === invite.serverId);
  if (!srv) return res.status(404).json({ success: false, message: 'This invite link is no longer valid.' });
  if (srv.members.includes(me.id)) return res.json({ success: true, serverId: srv.id, already: true });
  if (invite.usedBy) return res.status(410).json({ success: false, message: 'This invite link has already been used.' });
  if (srv.members.length >= SERVER_MAX_MEMBERS) return res.status(409).json({ success: false, message: 'This server is full.' });
  srv.members.push(me.id);
  invite.usedBy = me.id; invite.usedAt = Date.now();
  saveServers(data);
  ownerLog('JOIN', `[${logField(srv.name)}] ${whoLabel(null, me)}`);
  res.json({ success: true, serverId: srv.id, already: false });
});

// Group directories are discoverable for @mentions; edits and deletions remain owner-only.
app.get('/api/groups', (req, res) => {
  const ctx = actorUser(req, res); if (!ctx) return;
  const me = ctx.account;
  const all = readJson(GROUPS_FILE, {}), db = loadDb();
  // Groups are discoverable across OpenChat so mentions resolve for everyone;
  // ownership still controls edit/delete access below.
  const groups = Object.entries(all).flatMap(([ownerId, items]) =>
    (Array.isArray(items) ? items : [])
      .filter(g => ownerId === me.id || (me.ownerId && ownerId === me.ownerId) || (Array.isArray(g.members) && (g.members.includes(me.id) || (me.ownerId && g.members.includes(me.ownerId)))))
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
  return { id: a.id, username: a.username, discriminator: a.discriminator, avatar: avatarOf(a), avatarOutline: a.avatarOutline || 'none' };
}
// ---------- Web Push (notifications even with every tab closed) ----------
// VAPID keys are generated once and stored in push-vapid.json. Payloads are
// encrypted per-subscription with RFC 8291 (aes128gcm) — no dependencies.
const PUSH_SUBS_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'push-subscriptions.json');
const PUSH_KEYS_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'push-vapid.json');
function loadPushSubs() {
  const d = readJson(PUSH_SUBS_FILE, {});
  return d && typeof d === 'object' && !Array.isArray(d) ? d : {};
}
function savePushSubs(d) { writeJson(PUSH_SUBS_FILE, d); }
function vapidKeys() {
  const d = readJson(PUSH_KEYS_FILE, null);
  if (d && d.publicKey && d.privateKey) return d;
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pub = publicKey.export({ type: 'spki', format: 'der' }).slice(-65);
  const rec = { publicKey: pub.toString('base64url'), privateKey: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64url') };
  writeJson(PUSH_KEYS_FILE, rec);
  return rec;
}
function hkdfExpand(prk, info, len) {
  let out = Buffer.alloc(0), t = Buffer.alloc(0);
  for (let counter = 1; out.length < len; counter++) {
    t = crypto.createHmac('sha256', prk).update(Buffer.concat([t, Buffer.from(info), Buffer.from([counter])])).digest();
    out = Buffer.concat([out, t]);
  }
  return out.slice(0, len);
}
function encryptPushPayload(receiverPubB64, authB64, plaintext) {
  const receiverPub = Buffer.from(receiverPubB64, 'base64url');
  const auth = Buffer.from(authB64, 'base64url');
  const eph = crypto.createECDH('prime256v1');
  eph.generateKeys();
  const senderPub = eph.getPublicKey();
  const shared = eph.computeSecret(receiverPub);
  const salt = crypto.randomBytes(16);
  const prk1 = crypto.createHmac('sha256', auth).update(shared).digest();
  const prk = crypto.createHmac('sha256', salt).update(prk1).digest();
  const info = Buffer.concat([salt.length ? Buffer.from('WebPushInfo\0') : Buffer.alloc(0), receiverPub, senderPub]);
  const cek = hkdfExpand(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), info]), 16);
  const nonce = hkdfExpand(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), info]), 12);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const enc = Buffer.concat([cipher.update(Buffer.from(plaintext, 'utf8')), cipher.final()]);
  const header = Buffer.concat([salt, Buffer.from([0, 16, 0, 0, senderPub.length]), senderPub]);
  return { body: Buffer.concat([header, enc, cipher.getAuthTag()]), senderPub };
}
async function sendWebPush(sub, payloadObj) {
  const { body, senderPub } = encryptPushPayload(sub.keys.p256dh, sub.keys.auth, JSON.stringify(payloadObj));
  const keys = vapidKeys();
  const privKey = crypto.createPrivateKey({ key: Buffer.from(keys.privateKey, 'base64url'), format: 'der', type: 'pkcs8' });
  const audience = new URL(sub.endpoint).origin;
  const now = Math.floor(Date.now() / 1000);
  const enc = v => Buffer.from(v).toString('base64url');
  const signingInput = `${enc(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))}.${enc(JSON.stringify({ aud: audience, exp: now + 12 * 3600, sub: 'mailto:owner@openchat.local' }))}`;
  const sig = crypto.sign('sha256', Buffer.from(signingInput), { key: privKey, dsaEncoding: 'ieee-p1363' });
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${signingInput}.${enc(sig)}, k=${keys.publicKey}`,
      'Crypto-Key': `p256dh=${senderPub.toString('base64url')}`,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '3600',
    },
    body,
  });
  return res.status;
}
async function sendPushToUser(userId, payload) {
  const all = loadPushSubs();
  const subs = Array.isArray(all[userId]) ? all[userId] : [];
  if (!subs.length) return;
  const alive = [];
  for (const sub of subs) {
    try {
      const st = await sendWebPush(sub, payload);
      if (st !== 404 && st !== 410) alive.push(sub);
    } catch { alive.push(sub); }
  }
  if (alive.length !== subs.length) { all[userId] = alive; savePushSubs(all); }
}
app.get('/api/push/public-key', (_req, res) => res.json({ success: true, key: vapidKeys().publicKey }));
app.post('/api/push/subscribe', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const sub = req.body?.subscription;
  if (!sub || !sub.endpoint || !sub.keys?.p256dh || !sub.keys?.auth)
    return res.status(400).json({ success: false, message: 'Invalid subscription.' });
  const all = loadPushSubs();
  const list = Array.isArray(all[ctx.account.id]) ? all[ctx.account.id] : [];
  const rest = list.filter(s => s.endpoint !== sub.endpoint);
  rest.push({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } });
  all[ctx.account.id] = rest.slice(-10);
  savePushSubs(all);
  res.json({ success: true });
});
app.post('/api/push/unsubscribe', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const endpoint = String(req.body?.endpoint || '');
  const all = loadPushSubs();
  if (Array.isArray(all[ctx.account.id])) all[ctx.account.id] = all[ctx.account.id].filter(s => s.endpoint !== endpoint);
  savePushSubs(all);
  res.json({ success: true });
});

function makeNotification(data) {
  const category = ['mention', 'group', 'activity'].includes(data.category) ? data.category : 'activity';
  return {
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
  };
}
function pushNotificationPayload(saved) {
  return { title: saved.title, body: saved.body, url: '/', type: saved.type, tag: 'openchat-' + saved.id };
}
function addNotification(userId, data) {
  if (!userId) return;
  const all = readJson(NOTIFICATIONS_FILE, {});
  const list = Array.isArray(all[userId]) ? all[userId] : [];
  const saved = makeNotification(data);
  list.push(saved);
  if (list.length > 200) list.splice(0, list.length - 200);
  all[userId] = list;
  writeJson(NOTIFICATIONS_FILE, all);
  sendPushToUser(userId, pushNotificationPayload(saved)).catch(() => {});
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
function collectMessageMentionTargets(sender, content, target, scopeIds = null) {
  const accounts = loadDb().accounts.filter(a => !scopeIds || scopeIds.has(a.id));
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
function notifyChannelMessage(sender, channel, content, access = null) {
  const target = { view: 'server', channel };
  if (access?.serverId) target.server = access.serverId;
  const where = access?.serverId ? `${access.serverName} › #${access.channelName}` : `#${channel}`;
  const targeted = collectMessageMentionTargets(sender, content, target, access?.memberIds || null);
  const all = readJson(NOTIFICATIONS_FILE, {});
  const pushes = [];
  for (const recipient of loadDb().accounts) {
    if (recipient.id === sender.id) continue;
    if (access?.memberIds && !access.memberIds.has(recipient.id)) continue;
    const category = targeted.get(recipient.id) || 'activity';
    const mention = category === 'mention', group = category === 'group';
    const saved = makeNotification({
      type: mention ? 'mention' : group ? 'group_mention' : 'channel_message',
      category,
      important: mention,
      title: mention ? `You were mentioned in ${where}` : group ? `Group mention in ${where}` : where,
      body: `${sender.username}: ${content}`,
      actor: notificationActor(sender),
      target,
    });
    const list = Array.isArray(all[recipient.id]) ? all[recipient.id] : [];
    list.push(saved);
    if (list.length > 200) list.splice(0, list.length - 200);
    all[recipient.id] = list;
    pushes.push({ userId: recipient.id, payload: pushNotificationPayload(saved) });
  }
  // One file write for all recipients instead of one write per account.
  if (pushes.length) writeJson(NOTIFICATIONS_FILE, all);
  for (const p of pushes) sendPushToUser(p.userId, p.payload).catch(() => {});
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
  const list = Array.isArray(all[me.id]) ? all[me.id].slice(-300).reverse() : [];
  withAuthorAvatars(list.map((x) => x && x.message).filter(Boolean));
  res.json({ success: true, messages: list });
});
app.post('/api/messages/saved', (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  const scope = req.body?.scope === 'dm' ? 'dm' : 'channel';
  const messageId = String(req.body?.messageId ?? '');
  let conversation = '', message = null;
  if (scope === 'channel') {
    conversation = String(req.body?.channel ?? '');
    const chat = loadChat();
    if (!channelAccess(me, conversation, chat)) return res.status(404).json({ success: false, message: 'Channel not found.' });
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
    if (!channelAccess(me, conversation, chat)) return res.status(404).json({ success: false, message: 'Channel not found.' });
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
  const ctx = actorUser(req, res); if (!ctx) return;
  const me = ctx.account;
  const db = loadDb();
  const r = readJson(FRIENDS_FILE, {})[me.id] ?? { friends: [], incoming: [], outgoing: [] };
  const pick = (ids) => ids.map((id) => db.accounts.find((a) => a.id === id)).filter(Boolean).map(userCard);
  res.json({ success: true, friends: pick(r.friends), incoming: pick(r.incoming), outgoing: pick(r.outgoing) });
});

app.post('/api/friends/request', friendRequestRateLimit, (req, res) => {
  const me = chatUser(req, res); if (!me) return;
  if (localBlocked(me)) return res.status(403).json({ success: false, localRestricted: true, message: LOCAL_MSG });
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

// Seen ticks: every message carries seenBy (account ids that have fetched the
// conversation/channel). The author is recorded at send time; anyone else
// fetching the list marks the message seen. Clients show ✓ sent / ✓✓ seen.
function markSeen(list, readerId) {
  if (!readerId) return false;
  let changed = false;
  for (const m of list) {
    if (!m || typeof m !== 'object') continue;
    if (!Array.isArray(m.seenBy)) m.seenBy = [];
    if (m.author?.id === readerId || m.seenBy.includes(readerId)) continue;
    m.seenBy.push(readerId);
    changed = true;
  }
  return changed;
}
function seenByAuthor(ctx) {
  return [...new Set([ctx.author?.id, ctx.account?.id].filter(Boolean))];
}

function dmKey(a, b) { return [a, b].sort().join('|'); }
// DM requests: you can DM someone who is not your friend, but the first
// message becomes a request they must accept before the thread opens.
const DMREQ_FILE = path.join(path.dirname(ACCOUNTS_FILE), 'dm-requests.json');
function loadDmReq() {
  const d = readJson(DMREQ_FILE, {});
  return {
    pending: Array.isArray(d?.pending) ? d.pending : [],
    accepted: Array.isArray(d?.accepted) ? d.accepted : [],
  };
}
function saveDmReq(d) { return writeJson(DMREQ_FILE, d); }
function dmAccepted(a, b) { return areFriends(a, b) || loadDmReq().accepted.includes(dmKey(a, b)); }
function dmReqUserView(r, db) {
  const from = db.accounts.find(a => a.id === r.fromId);
  return {
    fromId: r.fromId, toId: r.toId, content: r.content || '', ts: r.ts || 0,
    from: from ? cardOf(from) : null,
  };
}
app.get('/api/dm/requests', (req, res) => {
  const ctx = actorUser(req, res); if (!ctx) return;
  const me = ctx.account, db = loadDb(), store = loadDmReq();
  res.json({
    success: true,
    incoming: store.pending.filter(r => r.toId === me.id).map(r => dmReqUserView(r, db)),
    outgoing: store.pending.filter(r => r.fromId === me.id).map(r => dmReqUserView(r, db)),
  });
});
app.post('/api/dm/requests/accept', (req, res) => {
  const ctx = actorUser(req, res); if (!ctx) return;
  const me = ctx.account, fromId = String(req.body?.fromId || '');
  const store = loadDmReq();
  const idx = store.pending.findIndex(r => r.fromId === fromId && r.toId === me.id);
  if (idx < 0) return res.status(404).json({ success: false, message: 'No such DM request.' });
  const [req1] = store.pending.splice(idx, 1);
  const key = dmKey(me.id, fromId);
  if (!store.accepted.includes(key)) store.accepted.push(key);
  saveDmReq(store);
  // Deliver the held first message into the thread now that it is accepted.
  if (req1.content || req1.attachment) {
    const dms = readJson(DM_FILE, {});
    const list = (dms[key] ??= []);
    const ts = Math.max(Date.now(), (list.at(-1)?.ts ?? 0) + 1);
    list.push({ id: `${ts}-${crypto.randomBytes(3).toString('hex')}`, ts, content: req1.content || '', author: req1.author, replyTo: null, attachment: req1.attachment || null, reactions: {}, pinned: false, editedAt: null, seenBy: [req1.fromId] });
    if (list.length > 500) list.splice(0, list.length - 500);
    writeJson(DM_FILE, dms);
  }
  addNotification(fromId, {
    type: 'dm_request_accepted', category: 'activity', important: true,
    title: 'DM request accepted',
    body: `${me.username} accepted your DM request. You can DM now.`,
    actor: { id: me.id, username: me.username, avatar: avatarOf(me) || null, avatarOutline: me.avatarOutline || 'none', isBot: false },
    target: { view: 'dm', dm: me.id },
  });
  res.json({ success: true });
});
app.post('/api/dm/requests/decline', (req, res) => {
  const ctx = actorUser(req, res); if (!ctx) return;
  const me = ctx.account, fromId = String(req.body?.fromId || '');
  const store = loadDmReq();
  const before = store.pending.length;
  store.pending = store.pending.filter(r => !(r.fromId === fromId && r.toId === me.id));
  saveDmReq(store);
  res.json({ success: true, removed: before - store.pending.length });
});

function areFriends(a, b) { return !!readJson(FRIENDS_FILE, {})[a]?.friends?.includes(b); }

app.get('/api/dm/messages', (req, res) => {
  const ctx = actorUser(req, res); if (!ctx) return;
  const me = ctx.account;
  const other = String(req.query.with ?? '');
  if (!dmAccepted(me.id, other) && !loadDmReq().pending.some(r => (r.fromId === me.id || r.toId === me.id) && (r.fromId === other || r.toId === other)))
    return res.status(403).json({ success: false, message: 'You can only message friends, or accept a DM request first.' });
  const dms = readJson(DM_FILE, {});
  const key = dmKey(me.id, other);
  const list = dms[key] ?? [];
  if (markSeen(list, me.id)) { dms[key] = list; writeJson(DM_FILE, dms); }
  const beforeDm = Number(req.query.before || 0);
  const filteredDm = beforeDm > 0 ? list.filter(m => Number(m.ts || 0) < beforeDm) : list;
  const pageDm = filteredDm.slice(-100);
  res.json({ success: true, messages: withAuthorAvatars(pageDm), hasMore: filteredDm.length > pageDm.length });
});
app.post('/api/dm/messages', dmMessageRateLimit, asyncHandler(async (req, res) => {
  const ctx = actorUser(req, res); if (!ctx) return;
  const me = ctx.account;
  const restriction = activeChatRestriction(me, 'dm'); if (restriction) return res.status(restriction.status).json(restriction);
  if (localBlocked(me)) return res.status(403).json({ success: false, localRestricted: true, message: LOCAL_MSG });
  const to = String(req.body?.to ?? '');
  const content = String(req.body?.content ?? '').trim().slice(0, 2000);
  const attachment = validAttachment(req.body?.attachment);
  if (!content && !attachment) return res.status(400).json({ success: false, message: 'Empty message.' });
  if (!dmAccepted(me.id, to)) {
    // First contact with a non-friend becomes a DM request: hold the message
    // until they accept (delivered then, via /api/dm/requests/accept).
    const recipient0 = loadDb().accounts.find(account => account.id === to);
    if (!recipient0 || !isApprovedAccount(recipient0)) return res.status(404).json({ success: false, message: 'User not found.' });
    const store = loadDmReq();
    let pend = store.pending.find(r => r.fromId === ctx.author.id && r.toId === to);
    if (!pend) {
      pend = { fromId: ctx.author.id, accountId: me.id, toId: to, content, attachment, author: ctx.author, ts: Date.now() };
      store.pending.push(pend);
    } else { pend.content = content; pend.attachment = attachment; pend.ts = Date.now(); }
    const savedDmRequest = saveDmReq(store);
    addNotification(to, {
      type: 'dm_request', category: 'activity', important: true,
      title: `DM request from ${ctx.author.username}`,
      body: content || 'sent you a DM request',
      actor: { id: ctx.author.id, username: ctx.author.username, avatar: avatarOf(ctx.author) || avatarOf(me), avatarOutline: ctx.author.avatarOutline || me.avatarOutline || 'none', isBot: !!ctx.author.isBot },
      target: { view: 'friends' },
    });
    savedDmRequest?.catch(() => {});
    return res.json({ success: true, dmRequestSent: true, message: 'DM request sent — they need to accept it before you can DM.' });
  }
  const dms = readJson(DM_FILE, {});
  const list = (dms[dmKey(me.id, to)] ??= []);
  const replyTarget = req.body?.replyToId ? list.find((m) => m.id === String(req.body.replyToId)) : null;
  const ts = Math.max(Date.now(), (list.at(-1)?.ts ?? 0) + 1);
  list.push({ id: `${ts}-${crypto.randomBytes(3).toString('hex')}`, ts, content,
    author: ctx.author,
    replyTo: replyTarget ? { id: replyTarget.id, username: replyTarget.author?.username || 'Unknown', content: String(replyTarget.content || '').slice(0, 180) } : null,
    attachment, reactions: {}, pinned: false, editedAt: null, seenBy: seenByAuthor(ctx) });
  if (list.length > 500) list.splice(0, list.length - 500);
  const message = list[list.length - 1];
  const savedDms = writeJson(DM_FILE, dms);
  res.json({ success: true, message });
  savedDms?.catch(() => {});
  ownerLog('DM', `direct message <- ${whoLabel(ctx.author, me)}`);
  // Send the notification after the reply so the sender is not kept waiting.
  setImmediate(() => {
    try {
      const recipient = loadDb().accounts.find(account => account.id === to);
      const mentioned = userIsMentioned(recipient, content);
      const senderName = ctx.author.username;
      addNotification(to, {
        type: 'direct_message', category: mentioned ? 'mention' : 'activity', important: mentioned,
        title: mentioned ? `${senderName} mentioned you` : `Message from ${senderName}`,
        body: content, actor: { id: ctx.author.id, username: senderName, avatar: avatarOf(ctx.author) || avatarOf(me), avatarOutline: ctx.author.avatarOutline || me.avatarOutline || 'none', isBot: !!ctx.bot }, target: { view: 'dm', dm: me.id }
      });
    } catch {}
  });
}));
app.patch('/api/dm/messages/:id', asyncHandler(async (req, res) => {
  const ctx = actorUser(req, res); if (!ctx) return;
  const me = ctx.account, selfId = ctx.author.id;
  const other = String(req.query.with ?? '');
  if (!areFriends(me.id, other)) return res.status(403).json({ success: false, message: 'You can only message friends.' });
  const dms = readJson(DM_FILE, {});
  const list = dms[dmKey(me.id, other)] ?? [];
  const message = list.find((m) => m.id === req.params.id);
  if (!message) return res.status(404).json({ success: false, message: 'Message not found.' });
  const b = req.body ?? {};
  if (b.content !== undefined) {
    if (message.author.id !== selfId) return res.status(403).json({ success: false, message: 'You can only edit your own messages.' });
    const content = String(b.content).trim().slice(0, 2000);
    if (!content) return res.status(400).json({ success: false, message: 'Message cannot be empty.' });
    message.content = content; message.editedAt = Date.now();
  }
  if (typeof b.pinned === 'boolean') {
    if (message.author?.id !== selfId) return res.status(403).json({ success: false, message: 'You can only pin your own messages.' });
    message.pinned = b.pinned;
  }
  if (typeof b.reaction === 'string') {
    if (!ALLOWED_REACTIONS.has(b.reaction)) return res.status(400).json({ success: false, message: 'Unsupported reaction.' });
    message.reactions ??= {};
    const users = Array.isArray(message.reactions[b.reaction]) ? message.reactions[b.reaction] : [];
    message.reactions[b.reaction] = users.includes(selfId) ? users.filter((id) => id !== selfId) : [...users, selfId];
    if (!message.reactions[b.reaction].length) delete message.reactions[b.reaction];
  }
  dms[dmKey(me.id, other)] = list; await writeJson(DM_FILE, dms);
  res.json({ success: true, message });
}));
app.delete('/api/dm/messages/:id', asyncHandler(async (req, res) => {
  const ctx = actorUser(req, res); if (!ctx) return;
  const me = ctx.account;
  const other = String(req.query.with ?? '');
  const dms = readJson(DM_FILE, {});
  const list = dms[dmKey(me.id, other)] ?? [];
  const i = list.findIndex((m) => m.id === req.params.id && m.author.id === ctx.author.id);
  if (i < 0) return res.status(404).json({ success: false, message: 'Not found.' });
  list.splice(i, 1);
  await writeJson(DM_FILE, dms);
  res.json({ success: true });
}));

// ---------- account settings (profile, avatar, password, sessions) ----------
function authed(req, res) {
  const db = loadDb();
  const account = accountForToken(db, req);
  if (!account) {
    const td = testDoneHit(req);
    if (td) { res.status(403).json({ success: false, testDone: true, username: td.username, message: 'test done by mrpower' }); return null; }
    res.status(401).json({ success: false, message: 'Not signed in.' }); return null;
  }
  if (!isApprovedAccount(account)) {
    res.status(403).json({ success: false, pendingApproval: true, message: 'Your account is waiting for owner approval.' });
    return null;
  }
  const lockedUntilB = accountLocked(account);
  if (lockedUntilB) {
    res.status(403).json({ success: false, accountLocked: true, until: lockedUntilB, message: 'Your account is locked. You cannot access OpenChat until the lock expires.' });
    return null;
  }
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
    const file = path.join(AVATAR_DIR, `${avatarBase(id)}.${ext}`);
    try { fs.unlinkSync(file); } catch {}
    deleteBinaryFile(file);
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
  if (b.displayName !== undefined) {
    const name = String(b.displayName).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 32);
    if (name && findBadWord(name)) return bad('Please choose a friendlier display name.');
    if (name && !isOpenChatOwner(account) && (name.toLowerCase() === OPENCHAT_OWNER_USERNAME || name.toLowerCase() === 'openchat'))
      return res.status(403).json({ success: false, message: 'That display name is reserved.' });
    account.displayName = name;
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
  if (b.profileEffect !== undefined) {
    const effect = String(b.profileEffect);
    if (!PROFILE_EFFECTS.has(effect)) return bad('Choose one of the listed profile effects.');
    account.profileEffect = effect;
  }
  if (b.avatarOutline !== undefined) {
    const value = String(b.avatarOutline);
    const ringStyles = new Set(['none', 'rainbow', 'gold', 'rose', 'ocean', 'neon-pink', 'neon-green', 'aurora', 'fire', 'ice', 'galaxy', 'pulse', 'dashed']);
    if (!ringStyles.has(value) && !/^#[0-9a-f]{6}$/i.test(value)) return bad('Choose a listed avatar ring or enter a hex colour like #7c5cff.');
    account.avatarOutline = value.startsWith('#') ? value.toLowerCase() : value;
  }
  if (b.avatarEmojis !== undefined) {
    const allowed = new Set(['🍉','🍍','🍓','🍒','🍋','🍇','🍑','🥝','🥭','🍌','🍎','🍐','🌶️','🍄','🌸','🌻','⭐','🔥','💎','👑','🦋','🐱','🎀','⚡','❄️','🌈']);
    if (!Array.isArray(b.avatarEmojis) || b.avatarEmojis.length > 3) return bad('You can add up to 3 emojis around your picture.');
    const picked = b.avatarEmojis.map(e => String(e));
    if (picked.some(e => !allowed.has(e))) return bad('Pick emojis from the list.');
    account.avatarEmojis = [...new Set(picked)];
  }
  applyIdentityHashes(account);
  saveDb(db);
  syncBotMirrorFromAccount(account);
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
    syncBotMirrorFromAccount(account);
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
  scheduleBinaryFileSync(avatarFile);
  account.avatar = `/avatars/${avatarBase(account.id)}.${ext}?v=${Date.now()}`;
  saveDb(db);
  syncBotMirrorFromAccount(account);
  res.json({ success: true, user: publicAccount(account) });
});

function removeBannerFiles(id) {
  for (const ext of ['png', 'jpg', 'webp']) {
    const file = path.join(AVATAR_DIR, `${avatarBase(id)}-banner.${ext}`);
    try { fs.unlinkSync(file); } catch {}
    deleteBinaryFile(file);
  }
}
app.post('/api/account/banner', avatarRateLimit, (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const { db, account } = ctx;
  const data = req.body?.data;
  if (data === null) {
    removeBannerFiles(account.id); account.bannerImage = null; saveDb(db);
    return res.json({ success: true, user: publicAccount(account) });
  }
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(data ?? ''));
  if (!m) return res.status(400).json({ success: false, message: 'Send a PNG, JPEG or WebP image.' });
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 1024 * 1024) return res.status(413).json({ success: false, message: 'Banner is too large (max 1 MB).' });
  const head = buf.subarray(0, 12);
  const validSignature =
    (m[1] === 'png' && head[0] === 0x89 && head.toString('latin1', 1, 4) === 'PNG') ||
    (m[1] === 'jpeg' && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) ||
    (m[1] === 'webp' && head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP');
  if (!validSignature || !isSafeImageBuffer(m[1], buf)) return res.status(400).json({ success: false, message: 'That image is invalid or its dimensions are too large (maximum 4096 × 4096).' });
  removeBannerFiles(account.id);
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const file = path.join(AVATAR_DIR, `${avatarBase(account.id)}-banner.${ext}`);
  const temp = `${file}.${process.pid}.${crypto.randomBytes(5).toString('hex')}.tmp`;
  try { fs.writeFileSync(temp, buf, { mode: 0o600, flag: 'wx' }); fs.renameSync(temp, file); }
  finally { try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch {} }
  scheduleBinaryFileSync(file);
  account.bannerImage = `/avatars/${avatarBase(account.id)}-banner.${ext}?v=${Date.now()}`;
  saveDb(db);
  res.json({ success: true, user: publicAccount(account) });
});

// ---------- bot management (owner session required) ----------
function ownedBot(data, ownerId, id) {
  const bot = data.bots.find((b) => b.id === id && b.ownerId === ownerId);
  return bot || null;
}
function validateBotAvatar(value) {
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(value ?? ''));
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 512 * 1024) return null;
  const head = buf.subarray(0, 12);
  const validSignature =
    (m[1] === 'png' && head[0] === 0x89 && head.toString('latin1', 1, 4) === 'PNG') ||
    (m[1] === 'jpeg' && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) ||
    (m[1] === 'webp' && head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP');
  if (!validSignature || !isSafeImageBuffer(m[1], buf)) return null;
  return { ext: m[1] === 'jpeg' ? 'jpg' : m[1], buf };
}
app.get('/api/account/bots', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const data = loadBots();
  res.json({
    success: true,
    bots: data.bots.filter((b) => b.ownerId === ctx.account.id).map(publicBot),
    limit: BOTS_PER_ACCOUNT,
    allowed: !ctx.account.isBot && !ctx.account.ownerId,
  });
});
app.post('/api/account/bots', profileUpdateRateLimit, (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const { db, account } = ctx;
  if (account.isBot || account.ownerId) return res.status(403).json({ success: false, message: 'Linked accounts cannot create bots or brand accounts.' });
  const tag = String(req.body?.tag ?? '').trim().replace(/^@+/, '');
  if (!BOT_TAG_RE.test(tag))
    return res.status(400).json({ success: false, message: 'Tag must be 2–32 letters, numbers, dots, dashes or underscores.' });
  const wantBrand = req.body?.isBot === false || String(req.body?.kind ?? '').toLowerCase() === 'brand';
  const data = loadBots();
  const sameKind = data.bots.filter((b) => b.ownerId === account.id && botIsBrand(b) === wantBrand);
  if (sameKind.length >= BOTS_PER_ACCOUNT)
    return res.status(400).json({ success: false, message: `You can have up to ${BOTS_PER_ACCOUNT} ${wantBrand ? 'brand accounts' : 'bots'}.` });
  const lower = tag.toLowerCase();
  if (data.bots.some((b) => b.tag.toLowerCase() === lower))
    return res.status(409).json({ success: false, message: 'That tag is already taken.' });
  if (db.accounts.some((a) => a.username.toLowerCase() === lower))
    return res.status(409).json({ success: false, message: 'That tag is already used by an account.' });
  const name = String(req.body?.name ?? '').trim().slice(0, 32) || tag;
  const bot = {
    id: `bot-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    ownerId: account.id,
    tag,
    name,
    avatar: null,
    token: newBotToken(),
    createdAt: Date.now(),
    isBot: !wantBrand,
    brand: wantBrand,
  };
  data.bots.push(bot);
  saveBots(data);
  const linked = syncBotAccount(db, bot);
  saveDb(db);
  res.json({ success: true, bot: publicBot(bot), limit: BOTS_PER_ACCOUNT, account: publicAccount(linked) });
});
app.patch('/api/account/bots/:id', profileUpdateRateLimit, (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const { db, account } = ctx;
  const data = loadBots();
  const bot = ownedBot(data, account.id, req.params.id);
  if (!bot) return res.status(404).json({ success: false, message: 'Bot not found.' });
  const b = req.body ?? {};
  if (b.name !== undefined) {
    const name = String(b.name).trim().slice(0, 32);
    if (!name) return res.status(400).json({ success: false, message: 'Display name cannot be empty.' });
    bot.name = name;
  }
  if (b.tag !== undefined) {
    const tag = String(b.tag).trim().replace(/^@+/, '');
    if (!BOT_TAG_RE.test(tag))
      return res.status(400).json({ success: false, message: 'Tag must be 2–32 letters, numbers, dots, dashes or underscores.' });
    const lower = tag.toLowerCase();
    if (data.bots.some((x) => x.id !== bot.id && x.tag.toLowerCase() === lower))
      return res.status(409).json({ success: false, message: 'That bot tag is already taken.' });
    if (db.accounts.some((a) => a.id !== bot.id && a.username.toLowerCase() === lower))
      return res.status(409).json({ success: false, message: 'That tag is already used by an account.' });
    bot.tag = tag;
  }
  saveBots(data);
  updateBotAccount(db, bot);
  saveDb(db);
  res.json({ success: true, bot: publicBot(bot) });
});
app.post('/api/account/bots/:id/token', profileUpdateRateLimit, (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const data = loadBots();
  const bot = ownedBot(data, ctx.account.id, req.params.id);
  if (!bot) return res.status(404).json({ success: false, message: 'Bot not found.' });
  bot.token = newBotToken();
  saveBots(data);
  res.json({ success: true, bot: publicBot(bot) });
});
app.post('/api/account/bots/:id/avatar', avatarRateLimit, (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const data = loadBots();
  const bot = ownedBot(data, ctx.account.id, req.params.id);
  if (!bot) return res.status(404).json({ success: false, message: 'Bot not found.' });
  const value = req.body?.data;
  if (value === null || value === '') {
    removeAvatarFiles(bot.id);
    bot.avatar = null;
  } else {
    const avatar = validateBotAvatar(value);
    if (!avatar) return res.status(400).json({ success: false, message: 'Send a PNG, JPEG or WebP image up to 512 KB.' });
    removeAvatarFiles(bot.id);
    const avatarFile = path.join(AVATAR_DIR, `${avatarBase(bot.id)}.${avatar.ext}`);
    const avatarTemp = `${avatarFile}.${process.pid}.${crypto.randomBytes(5).toString('hex')}.tmp`;
    try {
      fs.writeFileSync(avatarTemp, avatar.buf, { mode: 0o600, flag: 'wx' });
      fs.renameSync(avatarTemp, avatarFile);
    } finally {
      try { if (fs.existsSync(avatarTemp)) fs.unlinkSync(avatarTemp); } catch {}
    }
    scheduleBinaryFileSync(avatarFile);
    bot.avatar = `/avatars/${avatarBase(bot.id)}.${avatar.ext}?v=${Date.now()}`;
  }
  saveBots(data);
  updateBotAccount(db, bot);
  saveDb(db);
  res.json({ success: true, bot: publicBot(bot) });
});
app.delete('/api/account/bots/:id', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const { db, account } = ctx;
  const data = loadBots();
  const bot = ownedBot(data, account.id, req.params.id);
  if (!bot) return res.status(404).json({ success: false, message: 'Bot not found.' });
  data.bots = data.bots.filter((b) => b.id !== bot.id);
  saveBots(data);
  // Remove the linked account record and everything it left behind.
  db.accounts = db.accounts.filter((a) => a.id !== bot.id);
  for (const t of Object.keys(db.sessions)) if (sessionAccountId(db.sessions[t]) === bot.id) delete db.sessions[t];
  delete db.states[bot.id];
  saveDb(db);
  removeAvatarFiles(bot.id); removeBannerFiles(bot.id);
  const fr = readJson(FRIENDS_FILE, {});
  delete fr[bot.id];
  for (const rel of Object.values(fr)) for (const k of ['friends', 'incoming', 'outgoing']) rel[k] = without(rel[k] ?? [], bot.id);
  writeJson(FRIENDS_FILE, fr);
  const notifications = readJson(NOTIFICATIONS_FILE, {});
  delete notifications[bot.id];
  for (const [uid, list] of Object.entries(notifications)) notifications[uid] = (Array.isArray(list) ? list : []).filter((n) => n.actor?.id !== bot.id);
  writeJson(NOTIFICATIONS_FILE, notifications);
  const personalGroups = readJson(GROUPS_FILE, {});
  delete personalGroups[bot.id];
  for (const [uid, groups] of Object.entries(personalGroups)) personalGroups[uid] = (Array.isArray(groups) ? groups : []).map(g => ({ ...g, members: (g.members || []).filter(id => id !== bot.id) }));
  writeJson(GROUPS_FILE, personalGroups);
  removeAccountFromServers(bot.id);
  lastSeen.delete(bot.id);
  res.json({ success: true });
});
app.post('/api/account/bots/:id/signin', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const data = loadBots();
  const bot = ownedBot(data, ctx.account.id, req.params.id);
  if (!bot) return res.status(404).json({ success: false, message: 'Bot not found.' });
  res.json({ success: true, token: bot.token, tag: bot.tag, name: bot.name, isBot: !botIsBrand(bot) });
});

app.post('/api/account/password', passwordChangeRateLimit, (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const { db, account } = ctx;
  if (account.ownerId || account.isBot) return res.status(403).json({ success: false, message: 'Linked accounts do not have a password. Switch back to your main account to manage them.' });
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
  if (account.ownerId || account.isBot) return res.status(403).json({ success: false, message: 'Switch back to your main account to delete a linked account.' });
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
  removeAvatarFiles(account.id); removeBannerFiles(account.id);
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
  const botData = loadBots();
  const removedBotIds = botData.bots.filter((b) => b.ownerId === account.id).map((b) => b.id);
  botData.bots = botData.bots.filter((b) => b.ownerId !== account.id);
  saveBots(botData);
  if (removedBotIds.length) {
    const fresh = loadDb();
    fresh.accounts = fresh.accounts.filter((a) => !removedBotIds.includes(a.id));
    for (const t of Object.keys(fresh.sessions)) if (removedBotIds.includes(sessionAccountId(fresh.sessions[t]))) delete fresh.sessions[t];
    for (const id of removedBotIds) { delete fresh.states[id]; removeAvatarFiles(id); removeBannerFiles(id); removeAccountFromServers(id); }
    saveDb(fresh);
  }
  removeAccountFromServers(account.id);
  lastSeen.delete(account.id);
  res.json({ success: true });
});

// ---------- game activity ----------
const POPULAR_GAMES = [
  'Minecraft', 'Fortnite', 'Roblox', 'Valorant', 'League of Legends', 'Counter-Strike 2', 'Apex Legends',
  'Call of Duty: Warzone', 'Overwatch 2', 'Grand Theft Auto V', 'Genshin Impact', 'Rocket League', 'Dota 2',
  'Among Us', 'Terraria', 'Elden Ring', 'The Witcher 3', 'Cyberpunk 2077', 'Red Dead Redemption 2',
  "Baldur's Gate 3", 'Stardew Valley', 'Fall Guys', 'Rainbow Six Siege', 'PUBG: Battlegrounds', 'Hollow Knight',
  'Lethal Company', 'Palworld', 'EA Sports FC 25', 'Brawl Stars', 'Helldivers 2',
];
const GAME_NAME_MAX = 40;
const GAME_CUSTOM_MAX = 20;
const GAME_MAX_AGE = 12 * 60 * 60 * 1000;
const customGamesOf = (a) => Array.isArray(a.customGames) ? a.customGames.filter((g) => typeof g === 'string') : [];
function cleanGameName(raw) {
  const name = String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (!name || name.length > GAME_NAME_MAX) return { error: `A game name must be 1-${GAME_NAME_MAX} characters.` };
  return { name };
}
function gamesPayload(account) {
  const playing = account.playingGame && Date.now() - Number(account.playingSince || 0) <= GAME_MAX_AGE
    ? account.playingGame : null;
  return { success: true, presets: POPULAR_GAMES, mine: customGamesOf(account), playing, max_custom: GAME_CUSTOM_MAX };
}
app.get('/api/games', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  res.json(gamesPayload(ctx.account));
});
app.post('/api/games/custom', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const { db, account } = ctx;
  const cleaned = cleanGameName(req.body?.name);
  if (cleaned.error) return res.status(400).json({ success: false, message: cleaned.error });
  const mine = customGamesOf(account);
  const known = new Set([...POPULAR_GAMES, ...mine].map((g) => g.toLowerCase()));
  if (!known.has(cleaned.name.toLowerCase())) {
    if (mine.length >= GAME_CUSTOM_MAX) return res.status(400).json({ success: false, message: `You can add up to ${GAME_CUSTOM_MAX} games of your own.` });
    account.customGames = [...mine, cleaned.name];
    saveDb(db);
  }
  res.json(gamesPayload(account));
});
app.post('/api/games/custom/remove', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const { db, account } = ctx;
  const wanted = String(req.body?.name ?? '').trim().toLowerCase();
  const mine = customGamesOf(account);
  const kept = mine.filter((g) => g.toLowerCase() !== wanted);
  if (kept.length !== mine.length) {
    account.customGames = kept;
    const removedName = mine.find((g) => g.toLowerCase() === wanted);
    if (removedName && String(account.playingGame || '').toLowerCase() === wanted
        && !POPULAR_GAMES.some((g) => g.toLowerCase() === wanted)) {
      account.playingGame = null;
      account.playingSince = null;
    }
    saveDb(db);
  }
  res.json(gamesPayload(account));
});
app.post('/api/games/play', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const { db, account } = ctx;
  const raw = req.body?.name;
  if (raw === null || raw === undefined || String(raw).trim() === '') {
    account.playingGame = null;
    account.playingSince = null;
    saveDb(db);
    return res.json(gamesPayload(account));
  }
  const wanted = String(raw).trim().toLowerCase();
  const match = [...POPULAR_GAMES, ...customGamesOf(account)].find((g) => g.toLowerCase() === wanted);
  if (!match) return res.status(400).json({ success: false, message: 'Pick a game from the list, or add it first.' });
  account.playingGame = match;
  account.playingSince = Date.now();
  saveDb(db);
  res.json(gamesPayload(account));
});

// ---------- login on my phone (one-time QR code) ----------
const QR_LOGIN_TTL = 120 * 1000;
const QR_LOGINS = new Map();
const QR_LOGIN_CODE_RE = /^[A-Za-z0-9_-]{16,64}$/;
function qrEntry(code) {
  if (!QR_LOGIN_CODE_RE.test(String(code || ''))) return null;
  const entry = QR_LOGINS.get(code);
  if (!entry) return null;
  if (entry.expires <= Date.now() && !['approved', 'denied', 'expired'].includes(entry.state)) entry.state = 'expired';
  return entry;
}
function qrPurge() {
  const cutoff = Date.now() - 5 * 60 * 1000;
  for (const [code, entry] of QR_LOGINS) if (entry.expires < cutoff) QR_LOGINS.delete(code);
}
function publicOrigin(req) {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim() || 'https';
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost').split(',')[0].trim();
  return `${proto}://${host}`;
}
app.post('/api/qr-login/create', asyncHandler(async (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const { account } = ctx;
  qrPurge();
  for (const [oldCode, old] of QR_LOGINS) if (old.accountId === account.id) QR_LOGINS.delete(oldCode);
  const code = crypto.randomBytes(24).toString('base64url');
  QR_LOGINS.set(code, { accountId: account.id, expires: Date.now() + QR_LOGIN_TTL, state: 'waiting', pollHash: null, device: '' });
  const loginUrl = `${publicOrigin(req)}/phone-login?code=${encodeURIComponent(code)}`;
  const qr = await QRCode.toDataURL(loginUrl, { width: 260, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#111111', light: '#ffffff' } });
  res.json({ success: true, code, qr, expires_in: Math.floor(QR_LOGIN_TTL / 1000) });
}));
app.get('/api/qr-login/:code/status', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const entry = qrEntry(req.params.code);
  if (!entry || entry.accountId !== ctx.account.id) return res.status(410).json({ success: false, state: 'expired', message: 'This login code has expired.' });
  res.json({ success: true, state: entry.state, device: entry.device || '', expires_in: Math.max(0, Math.floor((entry.expires - Date.now()) / 1000)) });
});
app.delete('/api/qr-login/:code', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const entry = qrEntry(req.params.code);
  if (entry && entry.accountId === ctx.account.id) QR_LOGINS.delete(req.params.code);
  res.json({ success: true });
});
app.post('/api/qr-login/:code/scan', (req, res) => {
  const entry = qrEntry(req.params.code);
  if (!entry) return res.status(410).json({ success: false, message: 'This QR code has expired. Make a new one on your other device.' });
  if (entry.state === 'expired' || entry.expires <= Date.now()) return res.status(410).json({ success: false, message: 'This QR code has expired. Make a new one on your other device.' });
  if (entry.state !== 'waiting') return res.status(409).json({ success: false, message: 'This QR code was already used.' });
  const poll = crypto.randomBytes(24).toString('base64url');
  entry.pollHash = hashSessionToken(poll);
  entry.state = 'scanned';
  entry.device = String(req.headers['user-agent'] || '').slice(0, 200);
  res.json({ success: true, poll, expires_in: Math.max(1, Math.floor((entry.expires - Date.now()) / 1000)) });
});
app.post('/api/qr-login/:code/respond', (req, res) => {
  const ctx = authed(req, res); if (!ctx) return;
  const entry = qrEntry(req.params.code);
  if (!entry || entry.accountId !== ctx.account.id) return res.status(410).json({ success: false, message: 'This request has expired.' });
  if (entry.state === 'expired' || entry.expires <= Date.now()) return res.status(410).json({ success: false, message: 'This request has expired.' });
  if (entry.state !== 'scanned') return res.status(409).json({ success: false, message: 'There is nothing to approve.' });
  entry.state = req.body?.approve === true ? 'approved' : 'denied';
  res.json({ success: true, approved: entry.state === 'approved' });
});
app.post('/api/qr-login/:code/poll', (req, res) => {
  const entry = qrEntry(req.params.code);
  if (!entry) return res.status(410).json({ success: false, status: 'expired', message: 'This QR code has expired. Make a new one on your other device.' });
  if (entry.state === 'expired') return res.status(410).json({ success: false, status: 'expired', message: 'This QR code has expired. Make a new one on your other device.' });
  const supplied = hashSessionToken(String(req.body?.poll || ''));
  if (!entry.pollHash || supplied.length !== entry.pollHash.length || !crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(entry.pollHash))) {
    return res.status(403).json({ success: false, message: 'This request does not belong to this device.' });
  }
  if (entry.state === 'scanned' || entry.state === 'waiting') return res.json({ success: true, status: 'waiting', expires_in: Math.max(0, Math.floor((entry.expires - Date.now()) / 1000)) });
  if (entry.state === 'denied') {
    QR_LOGINS.delete(req.params.code);
    return res.json({ success: true, status: 'denied' });
  }
  if (entry.state === 'approved') {
    QR_LOGINS.delete(req.params.code);
    const db = loadDb();
    const account = db.accounts.find((a) => a.id === entry.accountId);
    if (!account) return res.status(410).json({ success: false, message: 'This account is not available.' });
    if (!isApprovedAccount(account)) return res.status(403).json({ success: false, message: 'This account is not approved yet.' });
    const lockedUntil = accountLocked(account);
    if (lockedUntil) return res.status(403).json({ success: false, accountLocked: true, until: lockedUntil, message: 'This account is locked.' });
    const token = issueToken(db, account.id);
    saveDb(db);
    return res.json({ success: true, status: 'approved', token, user: publicAccount(account) });
  }
  res.status(410).json({ success: false, status: 'expired', message: 'This QR code has expired. Make a new one on your other device.' });
});

// ---------- static frontend ----------
// The full OpenChat app is the main site. The older lightweight chat stays
// available at /classic/ because it speaks the small API in this server.
function sendWeb(res, name) {
  const file = webFile(name);
  if (!file) return res.status(404).send('Not found');
  res.sendFile(file);
}

let desktopExeCache = { mtime: 0, size: 0, sha256: '' };
app.get('/api/desktop/version.json', (_req, res) => {
  const exe = path.join(__dirname, 'desktop', 'OpenChat.exe');
  let sha256 = '', size = 0, version = '1.0.0';
  try {
    const st = fs.statSync(exe);
    size = st.size;
    if (desktopExeCache.mtime !== st.mtimeMs || desktopExeCache.size !== size) {
      sha256 = crypto.createHash('sha256').update(fs.readFileSync(exe)).digest('hex');
      desktopExeCache = { mtime: st.mtimeMs, size, sha256 };
    } else sha256 = desktopExeCache.sha256;
  } catch {}
  try {
    const v = JSON.parse(fs.readFileSync(path.join(__dirname, 'desktop', 'version.json'), 'utf8'));
    if (v && v.version) version = String(v.version);
  } catch {}
  res.setHeader('Cache-Control', 'no-store');
  res.json({ success: true, version, sha256, size, url: '/download/openchat.exe', releasedAt: new Date().toISOString() });
});

app.get('/download/openchat.exe', (_req, res) => {
  const file = path.join(__dirname, 'desktop', 'OpenChat.exe');
  if (!fs.existsSync(file)) return res.status(404).send('OpenChat.exe is not built on this server yet.');
  res.download(file, 'OpenChat.exe');
});

app.get('/', (_req, res) => sendAppIndex(res));
app.get('/index.html', (_req, res) => sendAppIndex(res));
app.get(['/classic', '/classic/'], (_req, res) => {
  // The self-contained classic chat speaks the small API in this server.
  const built = path.join(DIST_DIR, 'classic', 'index.html');
  if (fs.existsSync(built)) return res.sendFile(built);
  res.sendFile(path.join(__dirname, 'public', 'classic', 'index.html'));
});

// Legal pages linked from sign-up and the site footer.
app.get('/terms', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'terms.html')));
app.get('/privacy', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'privacy.html')));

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

if (mongoConfigured()) {
  try {
    const syncDataFiles = [...SEED_DATA_FILES, 'attachments-meta.json', 'gofile-links.json', 'chat_owner_log.txt'];
    const syncBinaryDirs = ['avatars', 'attachments', 'bug-report-images'];
    if (await initMongoSync(path.dirname(ACCOUNTS_FILE), syncDataFiles, syncBinaryDirs)) {
      const restored = await restoreDataFiles();
      console.log(`   Restored ${restored} data file(s) from MongoDB.`);
      const restoredFiles = await restoreBinaryFiles();
      if (restoredFiles) console.log(`   Restored ${restoredFiles} uploaded file(s) from MongoDB.`);
    }
  } catch (err) {
    console.error(`   MongoDB unavailable; using local files only: ${err.message}`);
  }
}
seedDataFiles();
seedAvatarFiles();
try {
  const linkedBots = loadBots().bots;
  if (linkedBots.length) {
    const linkedDb = loadDb();
    let added = 0;
    for (const bot of linkedBots) {
      if (!linkedDb.accounts.some((a) => a.id === bot.id)) { syncBotAccount(linkedDb, bot); added++; }
    }
    if (added) { saveDb(linkedDb); console.log(`   Linked ${added} bot/brand account record(s).`); }
  }
} catch (err) { console.error(`   Could not link bot accounts: ${err.message}`); }
if (mongoReady()) {
  try {
    await flushMongoSync();
    const uploaded = await uploadMissingDataFiles();
    if (uploaded) console.log(`   Uploaded ${uploaded} data file(s) to MongoDB.`);
    const uploadedFiles = await uploadMissingBinaryFiles();
    if (uploadedFiles) console.log(`   Uploaded ${uploadedFiles} uploaded file(s) to MongoDB.`);
    await flushBinarySync();
  } catch (err) {
    console.error(`   MongoDB initial sync failed: ${err.message}`);
  }
}

app.listen(PORT, HOST, () => {
  console.log(`✅ OpenChat V2 serving on http://${HOST}:${PORT}`);
  console.log(`   accounts file: ${ACCOUNTS_FILE}`);
  if (!emailConfigured()) console.warn('   Email verification is not configured; sign-in and registration will wait for BREVO_API_KEY or OPENCHAT_GMAIL_APP_PASSWORD.');
  if (!process.env.OPENCHAT_OWNER_ID) console.warn('   SECURITY: using the repository provisioned owner ID; set OPENCHAT_OWNER_ID to override it on another install.');
});

if (mongoConfigured()) {
  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try { await flushOwnerLog(); } catch {}
    try { await closeMongoSync(); } catch {}
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
