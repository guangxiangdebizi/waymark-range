// What people did: node people.mjs <folder of --study> [--json]
import { People, summary } from './src/people.mjs';
import { share } from './src/report.mjs';

const [folder, form] = process.argv.slice(2); if (!folder) throw new Error('Which folder?');
const s = summary(new People(folder).all());
if (form === '--json') console.log(JSON.stringify(s, null, 2));
else {
  console.log(`${s.people} people, ${s.finished} to the end, ${s.withdrawn} withdrew.\nRight is out of all that were shown: who skipped or ran out of time did not answer. Rows of one person are not independent; the intervals are too narrow for that reason.\n`);
  console.log(['| kind | level | given | shown | right | skipped | late | median ms | effort 1-5 |', '|---|---:|---:|---:|---:|---:|---:|---:|---:|', ...s.cells.map(c => `| ${c.family} | ${c.level} | ${c.given} | ${c.shown} | ${share(c.right, c.shown)} | ${c.skipped} | ${c.late} | ${c.ms ?? '–'} | ${c.effort ?? '–'} |`)].join('\n'));
}
