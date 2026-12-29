// The built-in hands of the challenge range, asked from outside a browser: node range.mjs straight|curve (one request a line in, one path a line out)
import { createInterface } from 'node:readline';
import { MOTIONS } from '../../challenges/src/drive.mjs';
import { rng } from '../../challenges/src/rng.mjs';

for await (const line of createInterface({ input: process.stdin })) {
  if (!line.trim()) continue;
  const { id, from, to, seed } = JSON.parse(line), { points, ms } = MOTIONS[process.argv[2]]([from.x, from.y], [to.x, to.y], rng(`range/${seed}`));
  console.log(JSON.stringify({ id, points: points.map(([x, y]) => ({ x, y, dt: ms / points.length })) }));
}
