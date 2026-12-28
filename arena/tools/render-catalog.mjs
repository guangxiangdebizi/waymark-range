// Update only the design document for the selected language.
import { readFileSync, writeFileSync } from 'node:fs';
import { EVENTS, FINGERPRINTS } from '../catalog/catalog.mjs';
import { defaultLang, texts, format } from '../i18n/index.mjs';
const d = texts[defaultLang].table;
const file = new URL(defaultLang === 'zh' ? '../design.zh-CN.md' : '../design.md', import.meta.url), text = readFileSync(file, 'utf8');
const cell = v => String(v).replaceAll('|', '\\|'), code = list => list.map(x => `\`${x}\``).join(' ');
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map(r => `| ${r.map(cell).join(' | ')} |`)].join('\n');
const names = FINGERPRINTS.reduce((n, x) => n + x.n.length, 0);
const out = [
  '### ' + format(d.fingerprints, { names }),
  table(d.fpHead, FINGERPRINTS.map(x => [code(x.n), x.c, x.how + (x.when ? format(d.when, { condition: x.when }) : ''), x.tells, x.from.join(d.join)])),
  '### ' + d.events,
  table(d.eventHead, EVENTS.map(x => [code(x.t), x.file === 'events' ? 'events' : 'extra/events_ext', x.data, x.tells, x.from.join(d.join)]))
].join('\n\n');
const [before, rest] = text.split('<!-- catalog:start -->'), after = rest.split('<!-- catalog:end -->')[1];
writeFileSync(file, `${before}<!-- catalog:start -->\n${out}\n<!-- catalog:end -->${after}`);
console.log(format(d.summary, { rows: FINGERPRINTS.length, names, events: EVENTS.length }));
