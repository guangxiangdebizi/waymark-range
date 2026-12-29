// Waymark's own pointer planner, asked from outside a browser. From a trusted Waymark checkout with its dependencies:
//   npx tsx <range>/paper/generation/waymark.mts   (one request a line in, one path a line out)
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = (file: string) => import(pathToFileURL(join(process.cwd(), file)).href);
const { planPointerPath, SHIPPED_PATH } = await load('src/capabilities/providers/pointerPlan.ts');
const { COMMON_HABITS } = await load('src/core/profileHabits.ts');
const options = process.argv[2] ? JSON.parse(process.argv[2]) : SHIPPED_PATH;

for await (const line of createInterface({ input: process.stdin })) {
  if (!line.trim()) continue;
  const { id, from, to, seed } = JSON.parse(line);
  let state = seed >>> 0; // mulberry32
  const random = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const points = planPointerPath(from, to, options, random, { ...COMMON_HABITS });
  console.log(JSON.stringify({ id, points: points.map((p: any) => ({ x: p.x, y: p.y, dt: p.dt })) }));
}
