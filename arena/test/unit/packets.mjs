// Synthetic protocol inputs. No connections, cookies or browser captures.
import { createCipheriv } from 'node:crypto';
import { clientKeys } from '../../src/server/quic.mjs';

export const linuxSyn = Buffer.from([
  '4500003c4567400040061234cb007109c6336401', // IPv4, documentation addresses
  '900101bb0102030400000000a002ffd7abcd0000',
  '0204ffd70402080a11223344000000000103030a'
].join(''), 'hex');

// A minimal TLS 1.3 ClientHello with ALPN h3 and QUIC transport parameters.
// Split it across two standard v1 Initial packets so both delivery orders are tested.
export function initialPair(dcid) {
  const extensions = Buffer.from([
    '002b0003020304', '001000050003026833',
    '00390010', '040480f00000', '010480007530', '1b00', '0f00'
  ].join(''), 'hex');
  const body = Buffer.concat([Buffer.from([3, 3]), Buffer.alloc(32), Buffer.from([0, 0, 2, 19, 1, 1, 0, 0, extensions.length]), extensions]);
  const hello = Buffer.concat([Buffer.from([1, 0, 0, body.length]), body]);
  const { key, iv, hp } = clientKeys(1, dcid);
  return [0, 1].map(number => {
    const half = Math.ceil(hello.length / 2), offset = number * half, piece = hello.subarray(offset, offset + half);
    const header = Buffer.concat([Buffer.from([0xc0, 0, 0, 0, 1, dcid.length]), dcid, Buffer.from([0, 0, 0, 0, number])]);
    header.writeUInt16BE(0x4000 + 1250 - header.length + 1, header.length - 3);
    const plain = Buffer.alloc(1250 - header.length - 16);
    plain.set([6, offset, piece.length]); plain.set(piece, 3);
    const nonce = Buffer.from(iv); nonce[11] ^= number;
    const seal = createCipheriv('aes-128-gcm', key, nonce);
    seal.setAAD(header);
    const data = Buffer.concat([seal.update(plain), seal.final(), seal.getAuthTag()]);
    const mask = createCipheriv('aes-128-ecb', hp, null).update(data.subarray(3, 19));
    header[0] ^= mask[0] & 15; header[header.length - 1] ^= mask[1];
    return Buffer.concat([header, data]);
  });
}
