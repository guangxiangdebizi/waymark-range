import { T, t } from './i18n.mjs';
import { setTimeout as sleep } from 'node:timers/promises';

/**
 * What can go wrong between a browser and a site, by name. A scenario switches faults on; the site itself knows nothing about them.
 * { kind, path: /regex/, at: [2, 5] | every: 3 | from, to (ms since the start), ...settings }: `at` and `every` count the requests the path matches,
 * so a seed gives the same faults every time. An answer that is already the fault ends the request.
 */
export const FAULTS = {
  slow: async ({ ms = 3000 }) => { await sleep(ms); },
  status: ({ code = 503, retryAfter, body = T.unavailable }, { res }) => { res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8', ...(retryAfter === undefined ? {} : { 'retry-after': String(retryAfter) }) }); res.end(body); return true; },
  reset: (_, { req }) => { req.socket.destroy(); return true; },
  /** The head promises more than what comes; then the connection ends. */
  cut: ({ bytes = 400 }, { res }) => {
    const head = res.writeHead.bind(res); let first = [200, {}]; res.writeHead = (...args) => { first = args; return res; };
    res.end = body => { const all = Buffer.from(body ?? ''); head(first[0], { ...first.at(-1), 'content-length': all.length }); res.write(all.subarray(0, Math.min(bytes, all.length)), () => setTimeout(() => res.destroy(), 30)); return res; };
  },
  /**
   * The site does its work, and the answer never arrives: whether it was done cannot be told from here. The connection stays open, because on one
   * that breaks before an answer Chrome sends the request again by itself, a POST too, and then no tool could keep it from being done twice.
   */
  lost: (_, { res }) => { res.writeHead = () => res; res.end = () => res; },
  /** The connection stays open and nothing comes. */
  hang: () => true,
  /** The session ends on the server; the browser still has its cookie. */
  signOut: (_, { site }) => { site.sessions?.clear(); },
};
export function faultLine(list = [], started = Date.now()) {
  const seen = list.map(() => 0), log = [];
  for (const fault of list) if (!FAULTS[fault.kind]) throw new Error(t('unknownFault', { kind: fault.kind, list: Object.keys(FAULTS).join(T.comma) }));
  return {
    log,
    async pass(exchange) {
      const target = exchange.req.method + ' ' + exchange.url.pathname + exchange.url.search, since = Date.now() - started;
      for (const [i, fault] of list.entries()) {
        if (fault.path && !fault.path.test(target)) continue;
        const n = ++seen[i], timed = fault.from !== undefined || fault.to !== undefined;
        const due = timed ? since >= (fault.from ?? 0) && since < (fault.to ?? Infinity) : fault.at ? fault.at.includes(n) : fault.every ? n % fault.every === 0 : true;
        if (!due) continue;
        log.push({ kind: fault.kind, target, n, since });
        if (await FAULTS[fault.kind](fault, exchange)) return true;
      }
      return false;
    },
  };
}
