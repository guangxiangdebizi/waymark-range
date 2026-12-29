// A visitor for tests that cannot see: it looks, clicks, types, asks for what does not exist, and gives up.
import { createInterface } from 'node:readline';
const plan = [{ do: 'watch', ms: 600, every: 200 }, { do: 'drag', along: [[300, 330], [420, 340]] }, { do: 'type', text: 'AB', at: [330, 340] }, { do: 'fly' }, { do: 'give up' }];
for await (const line of createInterface({ input: process.stdin })) { const turn = JSON.parse(line); console.log(JSON.stringify({ id: turn.id, answer: plan[turn.step - 1] })); }
