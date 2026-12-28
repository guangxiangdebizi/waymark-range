// A minimal STUN responder (RFC 8489 Binding only). It lets a page learn which address its UDP traffic comes from, which
// shows a browser whose WebRTC does not go through the same exit as its HTTP. No third-party STUN server is involved.
// The responder keeps nothing; the page truncates the address before it reports it, and the server truncates it again.
import dgram from 'node:dgram';
import net from 'node:net';
import { plainIp, v6Groups } from './ip.mjs';

const COOKIE = 0x2112a442;

export function bindingResponse(msg, address, port) {
  if (msg.length < 20 || msg.readUInt16BE(0) !== 0x0001 || msg.readUInt32BE(4) !== COOKIE || msg.readUInt16BE(2) + 20 !== msg.length) return null;
  const ip = plainIp(address), family = net.isIP(ip);
  const raw = family === 4 ? Buffer.from(ip.split('.').map(Number)) : Buffer.concat(v6Groups(ip).map(g => Buffer.from([g >> 8, g & 255])));
  const mask = msg.subarray(4, 20); // cookie followed by the transaction id
  const attr = Buffer.alloc(8 + raw.length);
  attr.writeUInt16BE(0x0020, 0); // XOR-MAPPED-ADDRESS
  attr.writeUInt16BE(4 + raw.length, 2);
  attr[5] = family === 4 ? 1 : 2;
  attr.writeUInt16BE(port ^ (COOKIE >>> 16), 6);
  for (let i = 0; i < raw.length; i++) attr[8 + i] = raw[i] ^ mask[i];
  const head = Buffer.alloc(20);
  head.writeUInt16BE(0x0101, 0);
  head.writeUInt16BE(attr.length, 2);
  mask.copy(head, 4);
  return Buffer.concat([head, attr]);
}

export function startStun(port, host) {
  return new Promise((ok, fail) => {
    const socket = dgram.createSocket(net.isIP(host) === 6 ? 'udp6' : 'udp4');
    socket.on('message', (msg, from) => { const out = bindingResponse(msg, from.address, from.port); if (out) socket.send(out, from.port, from.address); });
    socket.once('error', fail);
    socket.bind(port, host, () => { socket.off('error', fail); socket.on('error', () => {}); ok(socket); });
  });
}
