import { T } from './i18n.mjs';
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

/** The rows of a CSV file as texts: quotes, line breaks inside them, and a byte order mark are read as Excel reads them. */
export function readCsv(text, separator = ',') {
  const rows = [[]]; let cell = '', quoted = false; text = text.replace(/^\ufeff/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"') quoted = true; else if (c === separator) { rows.at(-1).push(cell); cell = ''; } else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); } else cell += c;
  }
  rows.at(-1).push(cell); if (rows.at(-1).length === 1 && !rows.at(-1)[0]) rows.pop();
  return rows;
}
export const writeCsv = rows => '\ufeff' + rows.map(row => row.map(cell => /[",\n\r]/.test(String(cell)) ? `"${String(cell).replace(/"/g, '""')}"` : String(cell)).join(',')).join('\r\n') + '\r\n';

const xml = text => String(text).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`), plain = text => text.replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n)).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const column = n => (n >= 26 ? column(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + n % 26);
function zip(files) {
  const parts = [], index = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), data = deflateRawSync(raw), path = Buffer.from(name), head = Buffer.alloc(30), entry = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x800, 6); head.writeUInt16LE(8, 8); head.writeUInt32LE(crc32(raw), 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(path.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); head.copy(entry, 6, 4, 30); entry.writeUInt32LE(at, 42); parts.push(head, path, data); index.push(entry, path); at += 30 + path.length + data.length;
  }
  const list = Buffer.concat(index), end = Buffer.alloc(22), n = Object.keys(files).length; end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(n, 8); end.writeUInt16LE(n, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, list, end]);
}
/** A workbook of one sheet: numbers as numbers, every text as text. */
export const writeXlsx = rows => zip({
  '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
  '_rels/.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  'xl/workbook.xml': '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="r1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
  'xl/worksheets/sheet1.xml': `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.map((row, r) => `<row r="${r + 1}">${row.map((cell, c) => typeof cell === 'number' ? `<c r="${column(c)}${r + 1}"><v>${cell}</v></c>` : `<c r="${column(c)}${r + 1}" t="inlineStr"><is><t xml:space="preserve">${xml(cell)}</t></is></c>`).join('')}</row>`).join('')}</sheetData></worksheet>`,
});
function unzip(data) {
  const files = {}; let end = data.length - 22; while (end >= 0 && data.readUInt32LE(end) !== 0x06054b50) end--; if (end < 0) throw new Error(T.noWorkbook);
  for (let n = data.readUInt16LE(end + 10), at = data.readUInt32LE(end + 16); n > 0; n--) {
    const method = data.readUInt16LE(at + 10), size = data.readUInt32LE(at + 20), length = data.readUInt16LE(at + 28), start = data.readUInt32LE(at + 42), name = data.toString('utf8', at + 46, at + 46 + length), from = start + 30 + data.readUInt16LE(start + 26) + data.readUInt16LE(start + 28), body = data.subarray(from, from + size);
    files[name] = (method === 8 ? inflateRawSync(body) : body).toString('utf8'); at += 46 + length + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32);
  }
  return files;
}
/** The first sheet of a workbook: numbers as numbers, texts as texts, and `formulas`, the cells that would calculate something. */
export function readXlsx(data) {
  const files = unzip(data), words = [...(files['xl/sharedStrings.xml'] ?? '').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(m => textOf(m[1])), sheet = files['xl/worksheets/sheet1.xml'] ?? files[Object.keys(files).filter(f => /^xl\/worksheets\//.test(f)).sort()[0]], formulas = [];
  const rows = [...sheet.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map(([, inner = '']) => {
    const row = [];
    for (const [, attrs, body = ''] of inner.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /\br="([A-Z]+)\d+"/.exec(attrs)?.[1], type = /\bt="(\w+)"/.exec(attrs)?.[1], at = ref ? [...ref].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : row.length, value = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1]; if (/<f\b/.test(body)) formulas.push(ref);
      while (row.length < at) row.push(''); row[at] = type === 's' ? words[Number(value)] : type === 'inlineStr' ? textOf(body) : type === 'str' ? plain(value ?? '') : value === undefined ? '' : Number(value);
    }
    return row;
  });
  return { rows, formulas };
}
const textOf = body => [...body.matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map(m => plain(m[1] ?? '')).join('');
