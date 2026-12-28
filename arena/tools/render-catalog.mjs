// Writes the catalogue tables into design.md between the two markers.
import { readFileSync, writeFileSync } from 'node:fs';
import { EVENTS, FINGERPRINTS } from '../catalog/catalog.mjs';
const file = new URL('../design.md', import.meta.url), text = readFileSync(file, 'utf8');
const cell = v => String(v).replaceAll('|', '\\|'), code = list => list.map(x => `\`${x}\``).join(' ');
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map(r => `| ${r.map(cell).join(' | ')} |`)].join('\n');
const names = FINGERPRINTS.reduce((n, x) => n + x.n.length, 0);
const out = [`### 指纹类（写入 \`fingerprints.jsonl\`，共 ${names} 个名称）`, table(['名称', '类别', '怎么采', '能暴露什么', '出处'], FINGERPRINTS.map(x => [code(x.n), x.c, x.how + (x.when ? `（仅当${x.when}）` : ''), x.tells, x.from.join('；')])),
  '### 行为类', table(['事件', '写入', '记录什么', '能暴露什么', '出处'], EVENTS.map(x => [code(x.t), x.file === 'events' ? 'events' : 'extra/events_ext', x.data, x.tells, x.from.join('；')]))].join('\n\n');
const [before, rest] = text.split('<!-- catalog:start -->'), after = rest.split('<!-- catalog:end -->')[1];
writeFileSync(file, `${before}<!-- catalog:start -->\n${out}\n<!-- catalog:end -->${after}`);
console.log(`${FINGERPRINTS.length} fingerprint rows (${names} names), ${EVENTS.length} event rows`);
