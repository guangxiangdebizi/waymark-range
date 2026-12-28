// All settings come from environment variables; see README.md for the table.
import { resolve, join } from 'node:path';

const int = (name, fallback) => {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be a non-negative integer, got "${raw}"`);
  return n;
};
const url = (value, port) => { const u = new URL(value); if (port !== undefined) u.port = String(port); return u.origin; };

export const VERSION = '0.5.0';
export const CONSENT_VERSION = '4';
/** Whether a session has agreed to the raw record (version 4). One that began under an older text goes on with what that text said. */
export const agreedToRaw = row => Number(row.consent_version) >= 4;
/** Independent groups of a kind that are needed before anything is concluded about it. */
export const MIN_GROUPS = 20;

/**
 * The site has one or two entries, both in this process and on the same data:
 *   proxied  nginx in front terminates TLS and tells us what it saw (src/server/proxied.mjs); loopback only
 *   direct   we terminate TLS ourselves and see the connection itself (src/server/net.mjs)
 * ARENA_BEHIND_PROXY=1 makes the main ports the proxied entry, as in 0.2; ARENA_DIRECT=1 adds the direct one beside it.
 * Without ARENA_BEHIND_PROXY the main ports are the direct entry.
 */
export function loadConfig() {
  const dataDir = resolve(process.env.ARENA_DATA || './data');
  const port = int('ARENA_PORT', 8443), framePort = int('ARENA_FRAME_PORT', 8444), host = process.env.ARENA_HOST || '127.0.0.1';
  const origin = (process.env.ARENA_ORIGIN || `https://localhost:${port}`).replace(/\/$/, '');
  const frameOrigin = (process.env.ARENA_FRAME_ORIGIN || `https://${new URL(origin).hostname}:${framePort}`).replace(/\/$/, '');
  const behindProxy = process.env.ARENA_BEHIND_PROXY === '1', entries = {};
  if (behindProxy) {
    entries.proxied = { name: 'proxied', origin, frameOrigin, host, port, framePort };
    if (process.env.ARENA_DIRECT === '1') {
      const directPort = int('ARENA_DIRECT_PORT', 8443), directFramePort = int('ARENA_DIRECT_FRAME_PORT', 8444);
      if ([port, framePort].some(p => p === directPort || p === directFramePort)) throw new Error('the direct entry needs ports of its own: ARENA_DIRECT_PORT and ARENA_DIRECT_FRAME_PORT must differ from ARENA_PORT and ARENA_FRAME_PORT');
      entries.direct = { name: 'direct', host: process.env.ARENA_DIRECT_HOST || '0.0.0.0', port: directPort, framePort: directFramePort, origin: url(process.env.ARENA_DIRECT_ORIGIN || origin, process.env.ARENA_DIRECT_ORIGIN ? undefined : directPort), frameOrigin: url(process.env.ARENA_DIRECT_FRAME_ORIGIN || frameOrigin, process.env.ARENA_DIRECT_FRAME_ORIGIN ? undefined : directFramePort) };
    }
  } else entries.direct = { name: 'direct', origin, frameOrigin, host, port, framePort };
  return {
    dataDir, entries, behindProxy,
    certFile: process.env.ARENA_TLS_CERT || join(dataDir, 'tls', 'cert.pem'),
    keyFile: process.env.ARENA_TLS_KEY || join(dataDir, 'tls', 'key.pem'),
    retentionDays: int('ARENA_RETENTION_DAYS', 90),
    asnDb: process.env.ARENA_ASN_DB || '',
    // Set only when a TCP-level proxy in front of the direct entry sends PROXY protocol v1.
    proxyProtocol: process.env.ARENA_PROXY_PROTOCOL === '1',
    // Reads the SYN packet of each direct connection through a small helper (src/server/syn-accept.py). No privilege needed.
    syn: process.env.ARENA_SYN !== '0', python: process.env.ARENA_PYTHON || 'python3',
    // UDP port on which the first QUIC packets of a browser are read (src/server/quic.mjs); 0 turns it off.
    quicPort: entries.direct ? int('ARENA_QUIC_PORT', entries.direct.port) : 0,
    // UDP port of the built-in STUN responder; 0 turns it off.
    stunPort: int('ARENA_STUN_PORT', 3478),
    sessionMaxBytes: int('ARENA_SESSION_MAX_MB', 64) * 1024 * 1024,
    dataMaxBytes: int('ARENA_DATA_MAX_MB', 4096) * 1024 * 1024,
    diskFreeMinBytes: int('ARENA_DISK_FREE_MIN_MB', 1024) * 1024 * 1024,
    maxConnections: int('ARENA_MAX_CONNECTIONS', 500),
    limits: { connections: int('ARENA_CONNECTIONS_PER_ADDRESS', 60), perSecond: int('ARENA_REQUESTS_PER_SECOND', 40), burst: int('ARENA_REQUEST_BURST', 400) }
  };
}
