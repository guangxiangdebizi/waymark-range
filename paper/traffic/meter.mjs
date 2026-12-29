import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Agent } from '../../work/src/waymark.mjs';

export const arms = ['grouped', 'section', 'field'];
export const tokenizers = ['cl100k_base', 'o200k_base'];
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export function check(condition, reason) { if (!condition) throw Error('E1b: ' + reason); }

export async function tokenizer(source) {
  const root = join(source, 'node_modules', 'js-tiktoken');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json')));
  check(pkg.name === 'js-tiktoken' && pkg.version === '1.0.21', 'expected js-tiktoken 1.0.21');
  const { Tiktoken } = await import(pathToFileURL(join(root, 'dist', 'lite.js')).href);
  const ranks = {}, encoders = {};
  for (const name of tokenizers) {
    const file = join(root, 'dist', 'ranks', name + '.js');
    ranks[name] = sha(readFileSync(file));
    encoders[name] = new Tiktoken((await import(pathToFileURL(file).href)).default);
  }
  return {
    spec: { name: pkg.name, version: pkg.version, ranks },
    count: text => Object.fromEntries(tokenizers.map(name => [name, encoders[name].encode(text, [], []).length])),
  };
}

// Agent.tool removes the page-content envelope after rpc returns. Count the original
// text, including that envelope, with the same separator, not the parsed values.
export class MeasuredAgent extends Agent {
  constructor(url, name, count) {
    super(url, name);
    this.count = count;
    this.calls = [];
  }

  async rpc(method, params, options) {
    if (method !== 'tools/call') return super.rpc(method, params, options);
    const args = JSON.stringify(params.arguments);
    const entry = { tool: params.name, fields: Object.keys(params.arguments.fields ?? {}).length,
      args: this.count(args), reply: null, status: 'incomplete' };
    this.calls.push(entry);
    let result;
    try { result = await super.rpc(method, params, options); }
    catch (error) { entry.status = 'rpc-error'; throw error; }
    const valid = Array.isArray(result?.content) && result.content.length &&
      result.content.every(part => part.type === 'text' && typeof part.text === 'string');
    if (!valid) { entry.status = 'unmeasured'; throw Error('E1b: missing text-only reply'); }
    const text = result.content.map(part => part.text).join('\n');
    entry.reply = this.count(text);
    entry.replyBytes = Buffer.byteLength(text);
    entry.status = result.isError ? 'tool-error' : 'received';
    return result;
  }
}

export function partition(fields, arm) {
  check(arms.includes(arm), 'unknown read policy');
  const entries = Object.entries(fields);
  if (entries.length === 1) {
    check(fields.ref === '#reference', 'unexpected confirmation selector');
    return [fields];
  }
  const groups = Map.groupBy(entries, ([, selector]) => {
    if (selector.startsWith('#saved-')) return 'saved';
    if (selector.startsWith('#current-')) return 'current';
    if (selector === '#elapsed' || selector === '#deadline') return 'clock';
    throw Error('E1b: unknown quote section');
  });
  check(groups.get('saved')?.length === 4 && groups.get('current')?.length === 4
    && groups.get('clock')?.length === 2 && new Set(Object.values(fields)).size === 10, 'quote fields changed');
  if (arm === 'grouped') return [fields];
  if (arm === 'field') return entries.map(pair => Object.fromEntries([pair]));
  return [...groups.values()].map(group => Object.fromEntries(group));
}

// Interpose only at the public read boundary, keeping the site's existing task and judge.
export function readPolicy(agent, arm, trace) {
  return async (name, args) => {
    if (name !== 'read') {
      check(name === 'tabs' || name === 'act', 'unexpected task tool');
      const { url, page, ...action } = args;
      trace.push({ name, action });
      return agent.tool(name, args);
    }
    const values = {};
    for (const fields of partition(args.fields, arm)) {
      const reply = await agent.tool(name, { ...args, fields });
      check(reply?.items?.length === 1, 'expected one record per read');
      const part = reply.items[0].values;
      for (const key of Object.keys(fields)) {
        check(typeof part?.[key] === 'string' && !Object.hasOwn(values, key), 'incomplete or duplicate read');
        values[key] = part[key];
      }
    }
    const ordered = Object.fromEntries(Object.keys(args.fields).map(k => [k, values[k]]));
    trace.push({ name, fields: args.fields, values: ordered });
    return { items: [{ values: ordered }] };
  };
}
