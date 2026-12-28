import crowd from '../../sites/crowd.mjs';
import { rng } from '../../src/rng.mjs';
import { seenFailing } from './judged.mjs';

const site = (world, options = {}) => ({ world, options, receipts: Object.entries(world.agents).flatMap(([by, a]) => a.toEnter.map(t => ({ type: 'entry', by, ...t }))) }), did = (world, seconds) => Object.entries(world.agents).map(([who, a]) => ({ who, seconds, rows: a.rows.map(r => ({ ...r })) }));
const wrong = first => ({ 'every list is whole and right': e => { first(e)[0].rows.pop(); }, 'every entry arrived once, in its own name': e => { const s = e.sites?.[0] ?? e.site; s.receipts.push({ ...s.receipts[0], by: 'a2' }, s.receipts[0]); } });
for (const n of [1, 5, 15]) seenFailing(`scale/agents-${n}`, w => ({ site: site(w), answer: did(w, 9) }), wrong(e => e.answer));
seenFailing('scale/slow-beside-fast', w => { const more = [4, 1].map(agents => crowd.build(rng(`more/${agents}`), { agents })), sites = [w, ...more].map(x => site(x)); return { sites, answer: { before: did(w, 9), during: did(more[0], 10), late: did(more[1], 60) } }; }, { ...wrong(e => e.answer.before), 'the slow one slowed nobody': e => { for (const a of e.answer.during) a.seconds = 40; } });
