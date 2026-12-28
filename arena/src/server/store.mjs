// Plain files, one directory per session, so that deleting somebody's data is deleting directories.
//
//   data/invites/<sha256 of token>.json      who may enter, and who that is
//   data/sessions/<id>/session.json          the session row and the hash of its cookie secret
//   data/sessions/<id>/{fingerprints,events,events_ext,tasks,surface,requests}.jsonl and stream.jsonl.gz
//   data/sessions/<id>/parts/, data/pool/    large readings, stored once per content (parts.mjs)
//   data/exports.json                        where exports were written, so that a deletion reaches them too
//   data/deletions.jsonl                     time, reason and number of sessions of each deletion; no ids
import { appendFile, mkdir, readFile, readdir, rename, rm, stat, statfs, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createReadStream, createWriteStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { join, resolve } from 'node:path';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { createGunzip, gzipSync } from 'node:zlib';
import { PARTS, PartStore } from './parts.mjs';

export const sha256 = text => createHash('sha256').update(text).digest('hex');
export const newId = prefix => `${prefix}_${randomBytes(8).toString('hex')}`;
export const FILES = ['fingerprints', 'events', 'events_ext', 'tasks', 'surface', 'stream', 'requests'];
const SESSION_ID = /^s_[0-9a-f]{16}$/;

async function writeJson(file, value) {
  const temp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(temp, JSON.stringify(value, null, 1), { mode: 0o600 });
  await rename(temp, file);
}
const readJson = async (file, fallback) => { try { return JSON.parse(await readFile(file, 'utf8')); } catch (err) { if (err.code === 'ENOENT') return fallback; throw err; } };

/** Rows of a file, or of the packed one beside it. */
export async function* readLines(file) {
  const packed = !existsSync(file) && existsSync(`${file}.gz`);
  if (!packed && !existsSync(file)) return;
  const input = createReadStream(packed ? `${file}.gz` : file), lines = packed ? input.pipe(createGunzip()) : input;
  try {
    for await (const line of createInterface({ input: lines, crlfDelay: Infinity })) {
      if (!line) continue;
      try { yield JSON.parse(line); } catch { /* a line cut off by a crash */ }
    }
  } catch (err) { if (!packed || !/^Z_|unexpected end/i.test(`${err.code} ${err.message}`)) throw err; } // likewise
}
/** Files that are written packed, batch by batch: gzip may be continued by simply adding to it. */
const PACKED = new Set(['stream']);
const fileOf = name => (PACKED.has(name) ? `${name}.jsonl.gz` : `${name}.jsonl`);

/** Runs a job for every item, a few at a time; the results in the order of the items. */
async function together(items, job, width = 16) {
  const out = Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await job(items[i]); } }));
  return out;
}

export class Store {
  constructor(dataDir, { maxBytes = Infinity, minFree = 0 } = {}) {
    this.maxBytes = maxBytes || Infinity; this.minFree = minFree; this.isFull = false;
    this.index = new Map(); // session id -> { stamp, row }, so that a list of all sessions need not read them all again
    this.dir = resolve(dataDir);
    this.invites = join(this.dir, 'invites');
    this.sessions = join(this.dir, 'sessions');
    this.live = new Map(); // session id -> { row, bytes, queue }
    this.parts = new PartStore(this.dir);
  }

  async init() { for (const d of [this.dir, this.invites, this.sessions]) await mkdir(d, { recursive: true, mode: 0o700 }); await this.parts.init(); return this; }

  // ---- invites ----
  async addInvite(invite) {
    const token = randomBytes(24).toString('base64url');
    const row = { invite_id: newId('i'), created_at: new Date().toISOString(), ...invite };
    await writeJson(join(this.invites, `${sha256(token)}.json`), row);
    return { token, invite: row };
  }
  async inviteByToken(token) { return /^[\w-]{16,64}$/.test(token) ? readJson(join(this.invites, `${sha256(token)}.json`), null) : null; }
  async listInvites() {
    const names = (await readdir(this.invites)).filter(n => n.endsWith('.json'));
    return (await Promise.all(names.map(async n => { const row = await readJson(join(this.invites, n), null); return row && { file: join(this.invites, n), row }; }))).filter(Boolean);
  }
  async removeInvites(match) { let n = 0; for (const { file, row } of await this.listInvites()) if (match(row)) { await rm(file, { force: true }); n++; } return n; }

  // ---- sessions ----
  async createSession(row) {
    const session_id = newId('s'), secret = randomBytes(24).toString('base64url');
    const full = { session_id, ...row, secret_hash: sha256(secret) };
    await mkdir(join(this.sessions, session_id), { mode: 0o700 });
    await writeJson(join(this.sessions, session_id, 'session.json'), full);
    this.live.set(session_id, { row: full, bytes: 0, queue: Promise.resolve(), at: Date.now() });
    return { row: full, cookie: `${session_id}.${secret}` };
  }

  /** The session of a cookie, or null. Deleted on disk (by the CLI too) means gone here at once. */
  async sessionByCookie(cookie) {
    const [id, secret] = String(cookie ?? '').split('.');
    if (!SESSION_ID.test(id) || !secret) return null;
    const dir = join(this.sessions, id);
    if (!existsSync(dir)) { this.live.delete(id); return null; }
    let entry = this.live.get(id);
    if (!entry) {
      const row = await readJson(join(dir, 'session.json'), null);
      if (!row) return null;
      let bytes = 0;
      for (const name of FILES) bytes += (await stat(join(dir, fileOf(name))).catch(() => ({ size: 0 }))).size;
      const held = new Set();
      for (const name of await readdir(join(dir, PARTS)).catch(() => [])) { held.add(name.replace(/\.gz$/, '')); bytes += (await stat(join(dir, PARTS, name)).catch(() => ({ size: 0 }))).size; }
      entry = this.live.get(id) ?? { row, bytes, held, queue: Promise.resolve() };
      this.live.set(id, entry);
    }
    const given = Buffer.from(sha256(secret)), want = Buffer.from(entry.row.secret_hash);
    if (given.length !== want.length || !timingSafeEqual(given, want)) return null;
    entry.at = Date.now();
    return entry;
  }

  /** Sessions that nobody uses any more leave the memory; their files are what counts. */
  evictIdle(idleMs = 30 * 60_000, now = Date.now()) { for (const [id, e] of this.live) if (now - (e.at ?? 0) > idleMs) this.live.delete(id); }

  /** Whether there is room for more. Other sites live on this disk too, so it is never filled up. Measured once a minute. */
  async room(now = Date.now()) {
    if (this.measured && now - this.measured.at < 60_000) return this.measured;
    let used = await this.parts.size();
    for (const id of await readdir(this.sessions)) for (const name of await readdir(join(this.sessions, id)).catch(() => [])) used += (await stat(join(this.sessions, id, name)).catch(() => ({ size: 0 }))).size;
    const fs = await statfs(this.dir).catch(() => null), free = fs ? fs.bavail * fs.bsize : Infinity;
    const reason = used >= this.maxBytes ? `the sessions take ${Math.round(used / 1048576)} MB, the limit is ${Math.round(this.maxBytes / 1048576)} MB` : free < this.minFree ? `only ${Math.round(free / 1048576)} MB are free on the disk` : null;
    // Sessions under way may use up the last half of what is kept free, so that nobody is cut off in the middle.
    this.isFull = used >= this.maxBytes * 1.1 || free < this.minFree / 2;
    return (this.measured = { at: now, ok: !reason, reason, used, free });
  }

  /** Appends rows; resolves to false when the session is gone or full. */
  append(entry, name, rows, maxBytes = Infinity) {
    if (!rows.length) return Promise.resolve(true);
    const lines = rows.map(r => JSON.stringify({ session_id: entry.row.session_id, ...r })).join('\n') + '\n', text = PACKED.has(name) ? gzipSync(lines) : lines;
    if (entry.bytes + text.length > maxBytes) { entry.full = true; return Promise.resolve(false); }
    if (!this.measured || Date.now() - this.measured.at > 60_000) void this.room().catch(() => {});
    if (this.isFull) return Promise.resolve(false);
    entry.bytes += text.length;
    const file = join(this.sessions, entry.row.session_id, fileOf(name));
    // The directory is never created here, so a late batch cannot bring a deleted session back.
    const work = entry.queue.then(() => appendFile(file, text, { mode: 0o600 })).then(() => true, err => { if (err.code === 'ENOENT') { this.live.delete(entry.row.session_id); return false; } throw err; });
    entry.queue = work.catch(() => {});
    return work;
  }

  /** Of these hashes, which ones have to be sent: the others are the session's from now on. */
  async takeParts(entry, hashes, maxBytes = Infinity) {
    entry.held ??= new Set();
    const dir = join(this.sessions, entry.row.session_id), here = existsSync(dir), wanted = [...hashes].filter(h => !entry.held.has(h));
    if (here && wanted.length) await this.parts.prepare(dir);
    const sizes = await together(wanted, hash => (here ? this.parts.take(dir, hash) : null));
    wanted.forEach((hash, i) => { if (sizes[i] === null || entry.held.has(hash)) return; if (entry.bytes + sizes[i] > maxBytes) entry.full = true; entry.bytes += sizes[i]; entry.held.add(hash); });
    return wanted.filter((_, i) => sizes[i] === null);
  }
  /** Stores new parts; resolves to their hashes, or to false when the session is gone or full. */
  async addParts(entry, texts, maxBytes = Infinity) {
    entry.held ??= new Set();
    const dir = join(this.sessions, entry.row.session_id);
    if (!this.measured || Date.now() - this.measured.at > 60_000) void this.room().catch(() => {});
    if (this.isFull || !existsSync(dir)) return false;
    if (entry.bytes > maxBytes) { entry.full = true; return false; }
    await this.parts.prepare(dir);
    const stored = await together(texts, text => this.parts.put(dir, text).catch(err => { if (err.code === 'ENOENT') return null; throw err; }));
    if (stored.includes(null)) return false;
    for (const { hash, size } of stored) if (!entry.held.has(hash)) { entry.held.add(hash); entry.bytes += size; }
    return stored.map(s => s.hash);
  }

  async updateSession(entry, patch) {
    Object.assign(entry.row, patch);
    const dir = join(this.sessions, entry.row.session_id);
    entry.queue = entry.queue.then(async () => { if (existsSync(dir)) await writeJson(join(dir, 'session.json'), entry.row); }).catch(() => {});
    await entry.queue;
  }

  async removeSession(id) { this.live.delete(id); await rm(join(this.sessions, id), { recursive: true, force: true }); await this.parts.sweep(); }

  async listSessions() {
    const ids = (await readdir(this.sessions)).filter(n => SESSION_ID.test(n));
    const rows = [], here = new Set(ids);
    for (const id of this.index.keys()) if (!here.has(id)) this.index.delete(id);
    for (let i = 0; i < ids.length; i += 64) await Promise.all(ids.slice(i, i + 64).map(async id => {
      const file = join(this.sessions, id, 'session.json'), s = await stat(file).catch(() => null);
      if (!s) return;
      const stamp = `${s.mtimeMs}/${s.size}/${s.ino}`; // every write is a new file
      let known = this.index.get(id);
      if (known?.stamp !== stamp) { const row = await readJson(file, null); if (!row) return; this.index.set(id, known = { stamp, row }); }
      rows.push(known.row);
    }));
    return rows.sort((a, b) => (a.started_at < b.started_at ? -1 : 1));
  }

  // ---- deletion ----
  async deleteSessions(match, reason) {
    const gone = new Set();
    for (const row of await this.listSessions()) {
      if (!match(row)) continue;
      const dir = join(this.sessions, row.session_id), trash = join(this.sessions, `.deleted-${randomBytes(6).toString('hex')}`);
      this.live.delete(row.session_id);
      await rename(dir, trash); // gone for every reader in one step
      await rm(trash, { recursive: true, force: true });
      gone.add(row.session_id);
    }
    if (gone.size) await this.parts.sweep();
    const exports = await this.scrubExports(gone);
    if (gone.size) await appendFile(join(this.dir, 'deletions.jsonl'), JSON.stringify({ at: new Date().toISOString(), reason, sessions: gone.size }) + '\n', { mode: 0o600 });
    return { sessions: gone.size, exports };
  }

  async deleteParticipant(participantId, reason) {
    const invites = await this.removeInvites(row => row.participant_id === participantId);
    return { ...(await this.deleteSessions(row => row.participant_id === participantId, reason)), invites };
  }

  async purgeOlderThan(days, now = Date.now()) {
    if (!days) return { sessions: 0, exports: { files: 0, lines: 0, missing: [] } };
    return this.deleteSessions(row => now - Date.parse(row.started_at) > days * 86_400_000, 'retention');
  }

  /**
   * Versions up to 0.2.1 wrote the full address of visitors behind nginx into `connection` ("41@203.0.113.77"). Replaces it by
   * a random id in every session and every export on this machine; the rows of one connection keep one id.
   */
  async redactConnections() {
    const known = new Map(), report = { files: 0, rows: 0, missing: [] }, bad = /^\d+@/;
    const files = (await readdir(this.sessions)).filter(n => SESSION_ID.test(n)).map(id => join(this.sessions, id, 'fingerprints.jsonl'));
    for (const dir of await readJson(join(this.dir, 'exports.json'), [])) { if (existsSync(dir)) files.push(join(dir, 'fingerprints.jsonl')); else report.missing.push(dir); }
    for (const file of files.filter(existsSync)) {
      const temp = `${file}.tmp`, out = createWriteStream(temp, { mode: 0o600 });
      let n = 0;
      for await (const row of readLines(file)) {
        if (bad.test(row.connection ?? '')) { const key = `${row.session_id}/${row.connection}`; if (!known.has(key)) known.set(key, randomBytes(4).toString('hex')); row.connection = known.get(key); n++; }
        if (!out.write(JSON.stringify(row) + '\n')) await once(out, 'drain');
      }
      out.end(); await once(out, 'finish');
      if (n) { await rename(temp, file); report.files++; report.rows += n; } else await rm(temp);
    }
    return report;
  }

  // ---- exports ----
  async noteExport(dir) { const file = join(this.dir, 'exports.json'), list = await readJson(file, []); if (!list.includes(dir)) await writeJson(file, [...list, dir]); }

  /** Takes the lines of deleted sessions out of every export made on this machine. */
  async scrubExports(gone) {
    const report = { files: 0, lines: 0, missing: [] };
    if (!gone.size) return report;
    for (const dir of await readJson(join(this.dir, 'exports.json'), [])) {
      if (!existsSync(dir)) { report.missing.push(dir); continue; }
      for (const file of EXPORT_FILES.map(n => join(dir, n)).filter(existsSync)) {
        const temp = `${file}.tmp`, out = createWriteStream(temp, { mode: 0o600 });
        let dropped = 0;
        for await (const row of readLines(file)) { if (gone.has(row.session_id)) { dropped++; continue; } if (!out.write(JSON.stringify(row) + '\n')) await once(out, 'drain'); }
        out.end(); await once(out, 'finish');
        if (dropped) { await rename(temp, file); report.files++; report.lines += dropped; } else await rm(temp);
      }
      // Parts that only the deleted sessions had.
      const left = new Set(), parts = join(dir, 'extra', PARTS);
      for await (const row of readLines(join(dir, 'extra', 'surface.jsonl'))) for (const hash of Object.values(row.parts ?? {})) left.add(hash);
      for (const name of await readdir(parts).catch(() => [])) if (!left.has(name.replace(/\.gz$/, ''))) { await rm(join(parts, name), { force: true }); report.files++; }
    }
    return report;
  }
}
export const EXPORT_FILES = ['sessions.jsonl', 'fingerprints.jsonl', 'events.jsonl', join('extra', 'events_ext.jsonl'), join('extra', 'tasks.jsonl'), join('extra', 'surface.jsonl'), join('extra', 'stream.jsonl'), join('extra', 'requests.jsonl')];
