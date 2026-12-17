#!/usr/bin/env node
// Local email relay for OpenChat.
// Render free blocks outbound SMTP. The server queues verification codes in
// MongoDB (collection: email_outbox). This script runs on the owner's PC and
// sends pending jobs through Gmail SMTP using the local .env credentials.
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { MongoClient } from 'mongodb';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, '.env'), quiet: true });

const uri = String(process.env.MONGODB_URI || '').trim();
if (!uri) {
  console.error('[email-relay] MONGODB_URI is missing.');
  process.exit(1);
}
const dbName = String(process.env.MONGODB_DB || 'openchat').trim() || 'openchat';
const senderEmail = String(process.env.OPENCHAT_GMAIL_ADDRESS || '').trim();
const senderName = String(process.env.OPENCHAT_GMAIL_NAME || 'OpenChat').trim();
const gmailPassword = String(process.env.OPENCHAT_GMAIL_APP_PASSWORD || '').trim();
if (!senderEmail || !gmailPassword) {
  console.error('[email-relay] Gmail sender credentials are missing in .env.');
  process.exit(1);
}

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000, connectTimeoutMS: 8000 });
await client.connect();
const col = client.db(dbName).collection('email_outbox');

// Recover jobs that were claimed by a previous relay process that stopped.
await col.updateMany(
  { status: 'sending', claimedAt: { $lt: new Date(Date.now() - 2 * 60 * 1000) } },
  { $set: { status: 'pending' } }
);

console.log(`[email-relay] started (${senderEmail})`);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function sendMail(to, code) {
  return new Promise((resolve, reject) => {
    const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    const script = path.join(root, 'tools', 'send_verification_email.py');
    const child = spawn(python, [script], {
      env: {
        ...process.env,
        OPENCHAT_GMAIL_ADDRESS: senderEmail,
        OPENCHAT_GMAIL_NAME: senderName,
        OPENCHAT_GMAIL_APP_PASSWORD: gmailPassword,
      },
      stdio: ['pipe', 'ignore', 'ignore'],
      windowsHide: true,
    });
    let done = false;
    const timer = setTimeout(() => {
      child.kill();
      if (!done) { done = true; reject(new Error('send timed out')); }
    }, 20000);
    child.on('error', () => {
      if (!done) { done = true; clearTimeout(timer); reject(new Error('Python sender could not start')); }
    });
    child.on('close', (exitCode) => {
      if (!done) { done = true; clearTimeout(timer); exitCode === 0 ? resolve() : reject(new Error('Gmail send failed')); }
    });
    child.stdin.end(JSON.stringify({ to, code }));
  });
}

for (;;) {
  try {
    const job = await col.findOne({ status: 'pending' }, { sort: { createdAt: 1 } });
    if (job) {
      const claim = await col.updateOne(
        { _id: job._id, status: 'pending' },
        { $set: { status: 'sending', claimedAt: new Date() } }
      );
      if (claim.modifiedCount === 1) {
        if (job.expiresAt && new Date(job.expiresAt).getTime() < Date.now()) {
          await col.updateOne({ _id: job._id }, { $set: { status: 'expired', failedAt: new Date() } });
        } else {
          try {
            await sendMail(job.to, job.code);
            await col.updateOne({ _id: job._id }, { $set: { status: 'sent', sentAt: new Date() } });
            console.log(`[email-relay] sent a verification code to ${job.to}`);
          } catch (err) {
            await col.updateOne({ _id: job._id }, { $set: { status: 'failed', failedAt: new Date(), error: String(err.message || 'send failed').slice(0, 100) } });
            console.error(`[email-relay] send failed: ${err.message}`);
          }
        }
      }
    }
  } catch (err) {
    console.error(`[email-relay] loop error: ${String(err?.message || err).slice(0, 160)}`);
  }
  await sleep(1500);
}
