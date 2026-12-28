// Loaded with --import into a Waymark of a scenario's own: the time this one process sees is the computer's plus what the file in RANGE_CLOCK says.
// So a day passes in a second, and nothing on the computer or in Waymark is changed for it. Timers run as always.
import { readFileSync } from 'node:fs';

const Real = Date, now = Date.now.bind(Date); let shift = 0;
const look = () => { try { const text = readFileSync(process.env.RANGE_CLOCK, 'utf8'); if (text.endsWith('\n')) shift = Number(text) || 0; } catch { /* no file yet */ } };
look(); setInterval(look, 100).unref();
Real.now = () => now() + shift;
globalThis.Date = new Proxy(Real, { construct: (target, args, as) => Reflect.construct(target, args.length ? args : [Real.now()], as), apply: () => new Real(Real.now()).toString() });
