import fs from 'fs';
import path from 'path';
import { MongoClient, GridFSBucket } from 'mongodb';

// Render's free filesystem is ephemeral: every restart or deploy resets the
// JSON data files. When MONGODB_URI is set, this module mirrors the JSON data
// files to MongoDB and restores them before the server starts listening.
const COLLECTION = 'data_files';
const JSON_EXT = '.json';
const TEXT_EXT = '.txt';
const MAX_TEXT_BYTES = 6 * 1024 * 1024;
// Images and other uploaded files live in these folders. They are stored in
// MongoDB GridFS so they survive Render restarts and deploys.
const BINARY_BUCKET = 'assets';

let dataDir = '';
let allowedKeys = new Set();
let binaryDirs = new Set();
let client = null;
let activeDb = null;
let collection = null;
let bucket = null;
let connected = false;
const extraBuckets = new Map();
const pending = new Map();
const active = new Map();
const lastUploaded = new Map();
const retryTimers = new Map();
const binaryQueues = new Map();
const binaryRetryTimers = new Map();
const restoreTasks = new Map();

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

export async function initMongoSync(dir, dataFileNames = [], binaryDirectoryNames = []) {
  dataDir = dir;
  allowedKeys = new Set(dataFileNames);
  binaryDirs = new Set(binaryDirectoryNames);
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
    bucket = new GridFSBucket(nextDb, { bucketName: BINARY_BUCKET });
    connected = true;
    console.log(`   MongoDB sync connected (database: ${dbName}).`);
    return true;
  } catch (err) {
    try { await nextClient.close(); } catch {}
    throw new Error(cleanError(err));
  }
}

export function mongoBinaryReady() {
  return connected && !!bucket;
}

// Shared database handle for feature collections (attachments, gofile_links).
export function getMongoDb() {
  return connected && activeDb ? activeDb : null;
}

// Named GridFS bucket. The default "fs" bucket stores Tier 2 uploads
// (16 MB - 50 MB) as fs.files / fs.chunks documents.
export function getGridFSBucket(bucketName = 'fs') {
  if (!connected || !activeDb) return null;
  let b = extraBuckets.get(bucketName);
  if (!b) {
    b = new GridFSBucket(activeDb, { bucketName });
    extraBuckets.set(bucketName, b);
  }
  return b;
}

function validBinaryKey(key) {
  if (typeof key !== 'string') return false;
  const parts = key.split('/');
  if (parts.length !== 2) return false;
  if (!binaryDirs.has(parts[0])) return false;
  const name = parts[1];
  return !!name && name !== '.' && name !== '..' && !name.includes('\\');
}

function binaryKeyFor(file) {
  if (!dataDir || !file) return null;
  const rel = path.relative(dataDir, file);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  const key = rel.split(path.sep).join('/');
  if (!validBinaryKey(key)) return null;
  const name = key.split('/')[1];
  if (name.startsWith('.') || name.endsWith('.tmp')) return null;
  return key;
}

async function deleteBucketFilesByName(name) {
  const files = await bucket.find({ filename: name }).toArray();
  for (const f of files) {
    try { await bucket.delete(f._id); } catch {}
  }
}

async function uploadBinaryKey(key, file) {
  await deleteBucketFilesByName(key);
  await new Promise((resolve, reject) => {
    const src = fs.createReadStream(file);
    const dst = bucket.openUploadStream(key);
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
    dst.on('finish', () => { if (!done) { done = true; resolve(); } });
    src.pipe(dst);
  });
}

function runBinaryTask(key, task) {
  const prev = binaryQueues.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(task);
  binaryQueues.set(key, next);
  next.catch(() => {}).finally(() => {
    if (binaryQueues.get(key) === next) binaryQueues.delete(key);
  });
  return next;
}

function scheduleBinaryRetry(key) {
  if (binaryRetryTimers.has(key)) return;
  const timer = setTimeout(() => {
    binaryRetryTimers.delete(key);
    if (!mongoBinaryReady() || !validBinaryKey(key)) return;
    runBinaryTask(key, () => doBinaryUpload(key)).catch(() => {});
  }, 5000);
  timer.unref?.();
  binaryRetryTimers.set(key, timer);
}

async function doBinaryUpload(key) {
  if (!mongoBinaryReady()) return false;
  const file = path.join(dataDir, ...key.split('/'));
  if (!fs.existsSync(file)) return false;
  try {
    await uploadBinaryKey(key, file);
    return true;
  } catch (err) {
    console.error(`   MongoDB file save failed for ${key}: ${cleanError(err)}`);
    scheduleBinaryRetry(key);
    return false;
  }
}

// Called after an avatar, banner, attachment or bug image is written to disk.
export function scheduleBinaryFileSync(file) {
  if (!mongoBinaryReady()) return null;
  const key = binaryKeyFor(file);
  if (!key) return null;
  if (binaryRetryTimers.has(key)) {
    clearTimeout(binaryRetryTimers.get(key));
    binaryRetryTimers.delete(key);
  }
  return runBinaryTask(key, () => doBinaryUpload(key));
}

export function deleteBinaryFile(file) {
  if (!mongoBinaryReady()) return null;
  const key = binaryKeyFor(file);
  if (!key) return null;
  if (binaryRetryTimers.has(key)) {
    clearTimeout(binaryRetryTimers.get(key));
    binaryRetryTimers.delete(key);
  }
  return runBinaryTask(key, async () => {
    try { await deleteBucketFilesByName(key); return true; }
    catch (err) { console.error(`   MongoDB file delete failed for ${key}: ${cleanError(err)}`); return false; }
  });
}

async function downloadBucketFile(key, target, fileDoc) {
  let doc = fileDoc;
  if (!doc) {
    const docs = await bucket.find({ filename: key }).sort({ uploadDate: -1 }).limit(1).toArray();
    doc = docs[0];
  }
  if (!doc) throw new Error('File is not in MongoDB.');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = path.join(path.dirname(target), `.${path.basename(target)}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.restore.tmp`);
  try {
    await new Promise((resolve, reject) => {
      const src = bucket.openDownloadStream(doc._id);
      const dst = fs.createWriteStream(temp, { mode: 0o600, flags: 'wx' });
      let done = false;
      const fail = (err) => {
        if (done) return;
        done = true;
        src.destroy();
        dst.destroy();
        reject(err);
      };
      src.on('error', fail);
      dst.on('error', fail);
      dst.on('finish', () => { if (!done) { done = true; resolve(); } });
      src.pipe(dst);
    });
    fs.renameSync(temp, target);
  } catch (err) {
    try { if (fs.existsSync(temp)) fs.unlinkSync(temp); } catch {}
    throw err;
  }
}

function restoreKeyToFile(key, target, fileDoc) {
  const running = restoreTasks.get(key);
  if (running) return running;
  const task = (async () => {
    if (fs.existsSync(target)) return;
    await downloadBucketFile(key, target, fileDoc);
  })().finally(() => {
    if (restoreTasks.get(key) === task) restoreTasks.delete(key);
  });
  restoreTasks.set(key, task);
  return task;
}

// Download one stored file on demand when it is missing from local disk.
export async function restoreBinaryFile(file) {
  if (!mongoBinaryReady()) return false;
  const key = binaryKeyFor(file);
  if (!key) return false;
  if (fs.existsSync(file)) return true;
  try {
    await restoreKeyToFile(key, file, null);
    return fs.existsSync(file);
  } catch (err) {
    return false;
  }
}

export async function restoreBinaryFiles() {
  if (!mongoBinaryReady()) return 0;
  const files = await bucket.find({}).toArray();
  const latest = new Map();
  for (const f of files) {
    const key = String(f.filename || '');
    if (!validBinaryKey(key)) continue;
    const prev = latest.get(key);
    if (!prev || (f.uploadDate && prev.uploadDate && f.uploadDate > prev.uploadDate)) latest.set(key, f);
  }
  let count = 0;
  for (const [key, f] of latest) {
    const target = path.join(dataDir, ...key.split('/'));
    if (fs.existsSync(target)) continue;
    try {
      await restoreKeyToFile(key, target, f);
      count++;
    } catch (err) {
      console.error(`   MongoDB restore failed for ${key}: ${cleanError(err)}`);
    }
  }
  return count;
}

export async function uploadMissingBinaryFiles() {
  if (!mongoBinaryReady()) return 0;
  const docs = await bucket.find({}, { projection: { filename: 1 } }).toArray();
  const existing = new Set(docs.map((f) => String(f.filename || '')));
  let count = 0;
  for (const dirName of binaryDirs) {
    const dir = path.join(dataDir, dirName);
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const key = `${dirName}/${entry.name}`;
      if (!validBinaryKey(key) || existing.has(key)) continue;
      if (entry.name.startsWith('.') || entry.name.endsWith('.tmp')) continue;
      try {
        await uploadBinaryKey(key, path.join(dir, entry.name));
        existing.add(key);
        count++;
      } catch (err) {
        console.error(`   MongoDB file upload failed for ${key}: ${cleanError(err)}`);
      }
    }
  }
  return count;
}

export async function flushBinarySync() {
  for (const timer of binaryRetryTimers.values()) clearTimeout(timer);
  binaryRetryTimers.clear();
  for (let i = 0; i < 5; i++) {
    const tasks = [...binaryQueues.values()];
    if (!tasks.length) break;
    for (const task of tasks) { try { await task; } catch {} }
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
  await flushBinarySync();
  const oldClient = client;
  client = null;
  activeDb = null;
  collection = null;
  bucket = null;
  connected = false;
  extraBuckets.clear();
  if (oldClient) {
    try { await oldClient.close(); } catch {}
  }
}
