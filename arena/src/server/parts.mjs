// Large readings that are mostly the same from one visit to the next (public/fp/surface.js), stored once per content.
//
//   data/sessions/<id>/parts/<hash>.gz    every part the session refers to
//   data/pool/<hash>.gz                   another name (hard link) of the same file, so that the next session finds it
//
// The file on disk counts its own names. A session therefore always holds everything it needs, deleting it is still
// deleting its directory, and a part that nobody else has is gone with the last name: sweep() removes the pool's name when
// it is the only one left. Where the file system knows no hard links every session gets a copy; only space is lost then.
import { createHash } from 'node:crypto';
import { copyFile, link, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzipSync, gzip } from 'node:zlib';
import { redactIpsDeep } from './ip.mjs';

const pack = promisify(gzip);
export const PARTS = 'parts';
const HASH = /^[0-9a-f]{32}$/;
export const isHash = v => typeof v === 'string' && HASH.test(v);
/** 128 bits of SHA-256, as the page computes it. */
export const partHash = text => createHash('sha256').update(text).digest('hex').slice(0, 32);
const TEXT_MAX = 2 * 1024 * 1024, STRING_MAX = 6000, DEPTH_MAX = 12;

/** Links of this site hold the key of a session or of an invite. */
const cutKeys = text => text.replace(/\/([ik])\/(?!\[token\])[^/?#"'\s\\]+/g, '/$1/[token]').replace(/\bs_[0-9a-f]{16}\.[\w-]{20,}/g, '[key]');
function tidy(v, depth = 0) {
  if (depth > DEPTH_MAX) return null;
  if (typeof v === 'string') return cutKeys(v.length > STRING_MAX ? v.slice(0, STRING_MAX) : v);
  if (Array.isArray(v)) return v.map(x => tidy(x, depth + 1));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [cutKeys(k), tidy(x, depth + 1)]));
  return v;
}
/** The text as it is stored: JSON, without full addresses and keys, whatever the page sent. Throws on anything else. */
export function cleanPart(text) {
  if (typeof text !== 'string' || text.length > TEXT_MAX) throw Object.assign(new Error('bad part'), { status: 400 });
  let value;
  try { value = JSON.parse(text); } catch { throw Object.assign(new Error('a part is not JSON'), { status: 400 }); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Object.assign(new Error('bad part'), { status: 400 });
  return JSON.stringify(redactIpsDeep(tidy(value)));
}

export class PartStore {
  constructor(dataDir) { this.pool = join(dataDir, 'pool'); this.links = true; }
  async init() { await mkdir(this.pool, { recursive: true, mode: 0o700 }); }
  file(hash) { return join(this.pool, `${hash}.gz`); }

  /** The folder for a session's parts. The session's own directory is never made here, so a deleted one does not come back. */
  async prepare(sessionDir) { await mkdir(join(sessionDir, PARTS), { mode: 0o700 }).catch(err => { if (err.code !== 'EEXIST') throw err; }); }
  /** Gives the session a part that somebody sent before; its size, or null when nobody did. */
  async take(sessionDir, hash) {
    const own = join(sessionDir, PARTS, `${hash}.gz`);
    try { await link(this.file(hash), own); } catch (err) {
      if (err.code === 'ENOENT') return null;
      if (err.code !== 'EEXIST') { try { await copyFile(this.file(hash), own); } catch { return null; } }
    }
    return (await stat(own)).size;
  }
  /** Stores a part for the session and offers it to others. */
  async put(sessionDir, text) {
    const hash = partHash(text), own = join(sessionDir, PARTS, `${hash}.gz`), packed = await pack(text);
    try { await writeFile(own, packed, { flag: 'wx', mode: 0o600 }); } catch (err) { if (err.code !== 'EEXIST') throw err; return { hash, size: (await stat(own)).size }; }
    if (this.links) await link(own, this.file(hash)).catch(err => { if (err.code === 'EEXIST') return; if (['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EMLINK'].includes(err.code)) this.links = false; else throw err; });
    return { hash, size: packed.length };
  }

  /** Drops the pool's names of parts that no session has any more. */
  async sweep() {
    let dropped = 0;
    for (const name of await readdir(this.pool).catch(() => [])) { const f = join(this.pool, name), s = await stat(f).catch(() => null); if (s && s.nlink <= 1) { await rm(f, { force: true }); dropped++; } }
    return dropped;
  }
  /** Bytes on disk. What sessions share is counted once. */
  async size() { let n = 0; for (const name of await readdir(this.pool).catch(() => [])) n += (await stat(join(this.pool, name)).catch(() => ({ size: 0 }))).size; return n; }
}

export const readPart = async (sessionDir, hash) => JSON.parse(gunzipSync(await readFile(join(sessionDir, PARTS, `${hash}.gz`))).toString('utf8'));

const REALM = /^[\w-]{1,24}$/, NAME = /^[\w/-]{1,40}$/;
/** One row per realm: which parts it consists of. Only parts that the session really has are named. */
export function cleanSurface(body, held, contexts) {
  if (!Array.isArray(body?.realms) || body.realms.length > 20) throw Object.assign(new Error('bad surface'), { status: 400 });
  const out = [];
  for (const r of body.realms) {
    if (!REALM.test(r?.realm ?? '') || !contexts.has(r.context) || !REALM.test(r.phase ?? '') || !Number.isFinite(r.t_ms) || !r.parts || typeof r.parts !== 'object') continue;
    const parts = Object.fromEntries(Object.entries(r.parts).slice(0, 200).filter(([k, h]) => NAME.test(k) && isHash(h) && held.has(h)));
    if (Object.keys(parts).length) out.push({ context: r.context, realm: r.realm, phase: r.phase, t_ms: Math.round(r.t_ms * 10) / 10, parts });
  }
  return out;
}
