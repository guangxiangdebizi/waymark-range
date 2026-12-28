import { randomInt } from 'node:crypto';
import { once } from 'node:events';

// Some Windows port pools hand listen(0) registered service ports such as 1723,
// which a browser will not visit. Bind directly in the IANA dynamic range.
export async function listenForBrowser(server) {
  const first = 49152, size = 65536 - first;
  const start = randomInt(size);
  for (let i = 0; i < size; i++) {
    const port = first + (start + i) % size;
    try {
      server.listen(port, '127.0.0.1');
      await once(server, 'listening');
      return;
    } catch (error) {
      if (!['EADDRINUSE', 'EACCES'].includes(error.code)) throw error;
    }
  }
  throw Error('No available dynamic loopback port');
}
