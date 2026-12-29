import { readFileSync } from 'node:fs';
import { plan } from './protocol.mjs';
import { analyze } from './analyze.mjs';

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === 'plan') {
  console.log(JSON.stringify(plan, null, 2));
} else if (args.length === 3 && args[0] === 'verify' && args[1] === '--input') {
  try {
    const data = JSON.parse(readFileSync(args[2], 'utf8').replace(/^\uFEFF/, ''));
    const report = analyze(data);
    console.log(JSON.stringify(report, null, 2));
    if (!report.allCorrect) process.exitCode = 2;
  } catch {
    console.error('Unreadable or invalid observation bundle. Check the offline schema.');
    process.exitCode = 1;
  }
} else {
  console.error('Use plan or verify --input <sanitized.json>');
  process.exitCode = 1;
}
