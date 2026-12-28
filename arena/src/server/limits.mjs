// Limits per visitor address, for a small machine that has other work to do. Kept in memory only, under the full address,
// and forgotten once the address has been quiet for a while.
import { ipv6Prefix64 } from './ip.mjs';

const IDLE_MS = 120_000, MAX_KNOWN = 20_000;

export class AddressLimits {
  constructor({ connections = 60, perSecond = 40, burst = 400 } = {}, now = () => performance.now()) {
    this.max = { connections, perSecond, burst }; this.now = now; this.known = new Map();
  }

  #entry(address) {
    const key = ipv6Prefix64(address); // one household holds a whole /64
    let e = this.known.get(key);
    if (!e) {
      if (this.known.size >= MAX_KNOWN) this.sweep(true);
      this.known.set(key, e = { open: 0, tokens: this.max.burst, at: this.now() });
    }
    return e;
  }

  /** Takes a place for a connection; false when the address holds enough of them. Every true needs one close(). */
  open(address) { const e = this.#entry(address); if (this.max.connections && e.open >= this.max.connections) return false; e.open++; e.at = Math.max(e.at, 0); return true; }
  close(address) { const e = this.known.get(ipv6Prefix64(address)); if (e && e.open > 0) e.open--; }

  /** Takes one request; false when the address asks faster than a browser does. */
  request(address) {
    if (!this.max.perSecond) return true;
    const e = this.#entry(address), now = this.now();
    e.tokens = Math.min(this.max.burst, e.tokens + (now - e.at) / 1000 * this.max.perSecond); e.at = now;
    if (e.tokens < 1) return false;
    e.tokens--;
    return true;
  }

  sweep(force = false) {
    const now = this.now();
    for (const [k, e] of this.known) if (!e.open && now - e.at > IDLE_MS) this.known.delete(k);
    if (force) for (const [k, e] of this.known) { if (this.known.size < MAX_KNOWN) break; if (!e.open) this.known.delete(k); }
  }
}

/** Bytes of request bodies held at once, over all visitors. */
export class Budget {
  constructor(max) { this.max = max; this.used = 0; }
  take(n) { if (this.used + n > this.max) return false; this.used += n; return true; }
  give(n) { this.used -= n; }
}
