// Loaded with --import into every Waymark of the range. Browsers send *.localhost to this computer by themselves; Node asks the system, and Windows knows
// no such names. This does what a line in the hosts file would, so that what Waymark fetches itself finds the made-up sites as well.
import dns from 'node:dns';
import { syncBuiltinESMExports } from 'node:module';

const lookup = dns.lookup, promised = dns.promises.lookup, here = { address: '127.0.0.1', family: 4 }, ours = host => /(^|\.)localhost$/i.test(host);
dns.lookup = (host, options, done) => { if (typeof options === 'function') [options, done] = [{}, options]; if (!ours(host)) return lookup(host, options, done); queueMicrotask(() => options?.all ? done(null, [here]) : done(null, here.address, here.family)); };
dns.promises.lookup = async (host, options) => ours(host) ? options?.all ? [here] : here : promised(host, options);
syncBuiltinESMExports();
