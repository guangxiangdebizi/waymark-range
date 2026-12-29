// Sends movements through a real browser and writes down what the page was told: `study.py paths` -> this -> `study.py judge --moves`.
// A page never sees what was sent: Chrome joins what falls into one frame and rounds. People's own movements take the same way,
// otherwise a detector could learn the way instead of the hand.
//   node replay.mjs --paths paths.jsonl --out seen.jsonl [--lanes 4]
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';

const { values: o } = parseArgs({ options: { paths: { type: 'string' }, out: { type: 'string' }, lanes: { type: 'string', default: '4' } } });
const { chromium } = createRequire(new URL('../../arena/package.json', import.meta.url))('playwright-core');
const until = async at => { while (at - performance.now() > 18) await new Promise(r => setTimeout(r, 1)); while (performance.now() < at) await new Promise(r => setImmediate(r)); };
const page = `<!doctype html><meta charset="utf-8"><title>Replay</title><style>html,body{margin:0;height:100%}</style><script>
  let seen = []; const put = (e, click) => seen.push([e.timeStamp, e.clientX, e.clientY, click]);
  addEventListener('mousemove', e => put(e, 0), true); addEventListener('mousedown', e => put(e, 1), true);
  window.take = () => { const s = seen; seen = []; return s; };
  (function frame() { requestAnimationFrame(frame); })();</script>`;
const server = createServer((_q, a) => { a.writeHead(200, { 'content-type': 'text/html' }); a.end(page); });
await new Promise(done => server.listen(0, '127.0.0.1', done));

const done = new Set(existsSync(o.out) ? readFileSync(o.out, 'utf8').split('\n').filter(Boolean).map(l => { const r = JSON.parse(l); return `${r.arm}|${r.row}`; }) : []);
const jobs = readFileSync(o.paths, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(j => !done.has(`${j.arm}|${j.row}`));
// The file holds the arms in a mixed order (study.py): a computer that slows down slows all of them.
const browser = await chromium.launch({ headless: true, args: ['--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'], ...(process.env.ARENA_CHROME ? { executablePath: process.env.ARENA_CHROME } : { channel: 'chrome' }) });
let at = 0, late = 0, sentAll = 0;
await Promise.all(Array.from({ length: Number(o.lanes) }, async () => {
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 } }), tab = await context.newPage(); await tab.goto(`http://127.0.0.1:${server.address().port}/`);
  const cdp = await context.newCDPSession(tab), mouse = (type, x, y, more = {}) => cdp.send('Input.dispatchMouseEvent', { type, x, y, ...more });
  for (;;) {
    const job = jobs[at++]; if (!job) break;
    const [, x0, y0] = job.points[0], end = job.points.at(-1);
    await mouse('mouseMoved', x0, y0); await new Promise(r => setTimeout(r, 60)); await tab.evaluate(() => window.take());
    const began = performance.now(), sent = [];
    for (const [t, x, y] of job.points.slice(1)) { await until(began + t); const behind = performance.now() - began - t; sentAll++; if (behind > 8) late++; sent.push(mouse('mouseMoved', x, y)); }
    sent.push(mouse('mousePressed', end[1], end[2], { button: 'left', clickCount: 1 })); await Promise.all(sent); await mouse('mouseReleased', end[1], end[2], { button: 'left', clickCount: 1 });
    const seen = await tab.evaluate(() => window.take()), press = seen.findIndex(e => e[3]);
    if (press < 0) throw new Error(`No press arrived for ${job.arm} ${job.row}`);
    const upto = seen.slice(0, press + 1), first = upto[0][0];
    // As in the recordings: the place it set off from, one frame before the first event.
    const events = [[0, x0, y0], ...upto.map(([t, x, y]) => [Math.round(t - first + 17), x, y])];
    appendFileSync(o.out, `${JSON.stringify({ arm: job.arm, row: job.row, person: job.person, visit: job.visit, events })}\n`);
  }
  await context.close();
}));
await browser.close(); server.close();
console.log(JSON.stringify({ movements: jobs.length, chrome: 'headless', sent: sentAll, over8msLate: late }));
