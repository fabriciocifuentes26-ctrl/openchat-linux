import fs from 'fs';
import path from 'path';
import { MongoClient } from 'mongodb';

// Render's free filesystem is ephemeral: every restart or deploy resets the
// JSON data files. When MONGODB_URI is set, this module mirrors the JSON data
// files to MongoDB and restores them before the server starts listening.
const COLLECTION = 'data_files';
const JSON_EXT = '.json';
const TEXT_EXT = '.txt';
const MAX_TEXT_BYTES = 6 * 1024 * 1024;

let dataDir = '';
let allowedKeys = new Set();
let client = null;
let activeDb = null;
let collection = null;
let connected = false;
const pending = new Map();
const active = new Map();
const lastUploaded = new Map();
const retryTimers = new Map();

function cleanError(err) {
  return String(err?.message || err || 'unknown error').replace(/\/\/[^@\s/]+@/g, '//<redacted>@');
}

function isSupportedFileKey(key) {
  const low = String(key || '').toLowerCase();
  return low.endsWith(JSON_EXT) || low.endsWith(TEXT_EXT);
}
function isTextKey(key) {
  return String(key || '').toLowerCase().endsWith(TEXT_EXT);
}
function validRawForKey(key, raw) {
  if (typeof raw !== 'string') return false;
  if (isTextKey(key)) return Buffer.byteLength(raw, 'utf8') <= MAX_TEXT_BYTES;
  try { JSON.parse(raw); return true; } catch { return false; }
}

function safeRelativeKey(file) {
  if (!dataDir || !file || !allowedKeys.size) return null;
  const rel = path.relative(dataDir, file);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  if (!isSupportedFileKey(rel)) return null;
  const key = rel.split(path.sep).join('/');
  return allowedKeys.has(key) ? key : null;
}

function isSafeStoredKey(key) {
  if (typeof key !== 'string' || !key || key.startsWith('/') || key.includes('\\')) return false;
  if (!isSupportedFileKey(key)) return false;
  if (!allowedKeys.has(key)) return false;
  return key.split('/').every(part => part && part !== '.' && part !== '..');
}

function writeLocalRaw(file, raw) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const temp = path.join(dir, `.${path.basename(file)}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`);
  try {
    fs.writeFileSync(temp, raw, { mode: 0o600, flag: 'wx' });
    fs.renameSync(temp, file);
    try { fs.chmodSync(file, 0o600); } catch {}
  } finally {
    try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch {}
  }
}

export function mongoConfigured() {
  return !!String(process.env.MONGODB_URI || '').trim();
}

export function mongoReady() {
  return connected && !!collection;
}

export async function initMongoSync(dir, dataFileNames = []) {
  dataDir = dir;
  allowedKeys = new Set(dataFileNames);
  const uri = String(process.env.MONGODB_URI || '').trim();
  if (!uri) return false;
  const dbName = String(process.env.MONGODB_DB || 'openchat').trim() || 'openchat';
  const nextClient = new MongoClient(uri, {
    serverSelectionTimeoutMS: 8000,
    connectTimeoutMS: 8000,
  });
  try {
    await nextClient.connect();
    const nextDb = nextClient.db(dbName);
    const nextCollection = nextDb.collection(COLLECTION);
    await nextCollection.findOne({ _id: '__ping__' });
    client = nextClient;
    activeDb = nextDb;
    collection = nextCollection;
    connected = true;
    console.log(`   MongoDB sync connected (database: ${dbName}).`);
    return true;
  } catch (err) {
    try { await nextClient.close(); } catch {}
    throw new Error(cleanError(err));
  }
}

export async function restoreDataFiles() {
  if (!mongoReady()) return 0;
  const docs = await collection.find({}, { projection: { content: 1 } }).toArray();
  let count = 0;
  for (const doc of docs) {
    const key = String(doc?._id || '');
    if (!isSafeStoredKey(key)) continue;
    const raw = typeof doc.content === 'string' ? doc.content : (isTextKey(key) ? '' : JSON.stringify(doc.content, null, 2));
    if (!validRawForKey(key, raw)) { console.error(`   Skipped invalid MongoDB data: ${key}`); continue; }
    writeLocalRaw(path.join(dataDir, ...key.split('/')), raw);
    lastUploaded.set(key, raw);
    count++;
  }
  return count;
}

async function upload(key, raw) {
  await collection.updateOne(
    { _id: key },
    { $set: { content: raw, updatedAt: new Date() } },
    { upsert: true }
  );
  lastUploaded.set(key, raw);
}

function startDrain(key) {
  if (!mongoReady()) return null;
  const running = active.get(key);
  if (running) return running;
  const task = (async () => {
    while (pending.has(key) && mongoReady()) {
      const raw = pending.get(key);
      pending.delete(key);
      if (lastUploaded.get(key) === raw) continue;
      try {
        await upload(key, raw);
      } catch (err) {
        console.error(`   MongoDB save failed for ${key}: ${cleanError(err)}`);
        if (!pending.has(key)) pending.set(key, raw);
        if (!retryTimers.has(key)) {
          const timer = setTimeout(() => {
            retryTimers.delete(key);
            if (mongoReady() && pending.has(key) && !active.has(key)) startDrain(key);
          }, 5000);
          timer.unref?.();
          retryTimers.set(key, timer);
        }
        break;
      }
    }
  })().finally(() => {
    active.delete(key);
    if (pending.has(key) && mongoReady() && !retryTimers.has(key)) startDrain(key);
  });
  active.set(key, task);
  return task;
}

// Called after every local JSON write. The upload runs in the background and
// coalesces rapid writes to the same file (for example, seen receipts).
export function scheduleDataFileSync(file, raw) {
  if (!mongoReady()) return null;
  const key = safeRelativeKey(file);
  if (!key) return null;
  pending.set(key, raw);
  if (retryTimers.has(key)) {
    clearTimeout(retryTimers.get(key));
    retryTimers.delete(key);
  }
  return startDrain(key);
}

export async function uploadMissingDataFiles() {
  if (!mongoReady()) return 0;
  const entries = fs.readdirSync(dataDir, { withFileTypes: true });
  const docs = await collection.find({}, { projection: { _id: 1 } }).toArray();
  const existing = new Set(docs.map(doc => String(doc._id)));
  let count = 0;
  for (const entry of entries) {
    if (!entry.isFile() || !isSupportedFileKey(entry.name)) continue;
    const key = entry.name;
    if (!allowedKeys.has(key) || existing.has(key)) continue;
    const file = path.join(dataDir, key);
    let raw;
    try { raw = fs.readFileSync(file, 'utf8'); } catch { continue; }
    if (!validRawForKey(key, raw)) continue;
    try { await upload(key, raw); count++; }
    catch (err) { console.error(`   MongoDB upload failed for ${key}: ${cleanError(err)}`); }
  }
  return count;
}

export async function flushMongoSync() {
  if (!mongoReady()) return;
  for (const task of [...active.values()]) {
    try { await task; } catch {}
  }
  for (const key of [...pending.keys()]) {
    if (!active.has(key)) {
      const task = startDrain(key);
      if (task) try { await task; } catch {}
    }
  }
}

export async function queueEmailOutbox(job) {
  if (!mongoReady() || !activeDb) return null;
  const res = await activeDb.collection('email_outbox').insertOne({
    ...job,
    status: 'pending',
    createdAt: new Date(),
  });
  return res.insertedId;
}

export async function closeMongoSync() {
  for (const timer of retryTimers.values()) clearTimeout(timer);
  retryTimers.clear();
  await flushMongoSync();
  const oldClient = client;
  client = null;
  activeDb = null;
  collection = null;
  connected = false;
  if (oldClient) {
    try { await oldClient.close(); } catch {}
  }
}
