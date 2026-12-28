#!/usr/bin/env node
// Puts together the WebAssembly module that public/fp/timing.js times, and prints it as base64:  node tools/wasm-module.mjs
// Three functions that each count down from n: ints (multiply, add, shift), floats (multiply, square root, divide) and memory
// (add up one word in every 64 bytes of a megabyte and write it back).
const u = n => { const o = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); return o; };
const s = n => { const o = []; for (;;) { const b = n & 127; n >>= 7; if ((n === 0 && !(b & 64)) || (n === -1 && b & 64)) { o.push(b); return o; } o.push(b | 128); } };
const f64 = v => [0x44, ...new Uint8Array(new Float64Array([v]).buffer)], vec = l => [...u(l.length), ...l.flat()], sec = (id, b) => [id, ...u(b.length), ...b], str = t => [...u(t.length), ...Buffer.from(t)];
const I = 0x7f, D = 0x7c, get = i => [0x20, ...u(i)], set = i => [0x21, ...u(i)], tee = i => [0x22, ...u(i)], i32 = n => [0x41, ...s(n)];
const count = body => [0x03, 0x40, ...body, ...get(0), ...i32(1), 0x6b, ...tee(0), 0x0d, 0, 0x0b]; // loop ... n = n - 1; br_if n
const fn = (locals, body) => { const b = [...vec(locals), ...body, 0x0b]; return [...u(b.length), ...b]; };
// ints(n): x = (x * 1103515245 + 12345) ^ (x >>> 7)
const ints = fn([[1, I]], [...count([...get(1), ...i32(1103515245), 0x6c, ...i32(12345), 0x6a, ...get(1), ...i32(7), 0x76, 0x73, ...set(1)]), ...get(1)]);
// floats(n): x = sqrt(x * 1.0000001 + 1) / 1.5
const floats = fn([[1, D]], [...count([...get(1), ...f64(1.0000001), 0xa2, ...f64(1), 0xa0, 0x9f, ...f64(1.5), 0xa3, ...set(1)]), ...get(1)]);
// memory(n): adds up n words of memory in steps of 64 bytes and writes them back
const memory = fn([[2, I]], [...count([...get(0), ...i32(6), 0x74, ...i32(0xfffff), 0x71, ...tee(1), ...get(1), 0x28, 2, 0, ...get(2), 0x6a, ...tee(2), 0x36, 2, 0]), ...get(2)]);
export const MODULE = Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, ...sec(1, vec([[0x60, 1, I, 1, I], [0x60, 1, I, 1, D]])), ...sec(3, vec([[0], [1], [0]])), ...sec(5, vec([[0, 17]])), ...sec(7, vec([[...str('ints'), 0, 0], [...str('floats'), 0, 1], [...str('memory'), 0, 2]])), ...sec(10, vec([ints, floats, memory]))]).toString('base64');

if (process.argv[1] === import.meta.filename) console.log(MODULE);
