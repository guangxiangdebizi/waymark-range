// The other end of the worker timings in timing.js: when it runs, and the smallest step of its clock.
'use strict';
const absolute = () => performance.timeOrigin + performance.now(), runs = absolute();
let step = Infinity;
for (let i = 0, last = performance.now(); i < 12;) { const t = performance.now(); if (t !== last) { step = Math.min(step, t - last); last = t; i++; } }
postMessage({ runs, step });
onmessage = () => postMessage({ runs: absolute() });
