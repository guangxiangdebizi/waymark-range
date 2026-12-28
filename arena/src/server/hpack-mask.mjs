// The header block of an HTTP/2 request as it came over the wire (HPACK, RFC 7541), with the contents of sensitive fields
// blanked. How a client writes its headers (which ones from the table, which ones packed, which ones to be remembered) is
// a trait of its network code; the path, the cookie and the like open a session and are never kept. Nothing is unpacked here.
/** Places in the static table whose values may be kept: everything else is blanked, names that are written out included in that. */
const OPEN = new Set([1, 2, 3, 6, 7, 15, 16, 17, 18, 19, 24, 58]); // :authority :method :scheme accept-* accept cache-control user-agent

/** { bytes, blanked: [[offset, length], ...] }; null when the block does not read as HPACK, and then nothing of it may be kept. */
export function maskBlock(block) {
  const bytes = Buffer.from(block), blanked = [];
  let at = 0;
  const number = bits => { // RFC 7541, 5.1
    const max = (1 << bits) - 1; let v = bytes[at++] & max;
    if (v < max) return v;
    for (let shift = 0; ; shift += 7) { if (at >= bytes.length || shift > 21) throw new Error('bad number'); const b = bytes[at++]; v += (b & 127) * 2 ** shift; if (!(b & 128)) return v; }
  };
  const text = keep => { if (at >= bytes.length) throw new Error('cut'); const length = number(7); if (at + length > bytes.length) throw new Error('cut'); if (!keep && length) { bytes.fill(0, at, at + length); blanked.push([at, length]); } at += length; };
  try {
    while (at < bytes.length) {
      const b = bytes[at];
      if (b & 0x80) number(7); // a whole field from the table: only its place
      else if ((b & 0xe0) === 0x20) number(5); // size of the table
      else { const index = number(b & 0x40 ? 6 : 4); if (index === 0) text(true); text(OPEN.has(index)); }
    }
  } catch { return null; }
  return { bytes, blanked };
}
