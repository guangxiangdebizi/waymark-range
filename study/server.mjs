import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function studyServer(language = process.env.RANGE_LANG) {
  const lang = language === 'zh' ? 'zh' : 'en';
  const files = new Map([
    ['/', ['text/html', '<!doctype html><html lang="' + lang + '"><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>' + (lang === 'zh' ? 'Waymark · 验证体验研究' : 'Waymark · Verification study') + '</title>' +
      '<link rel="icon" href="data:,"><link rel="stylesheet" href="/style.css">' +
      '<body><main></main><script type="module" src="/app.mjs"></script></body></html>']]
  ]);
  for (const file of ['style.css', 'protocol.mjs', 'app.mjs', 'labels.mjs']) {
    files.set('/' + file, [file.endsWith('.css') ? 'text/css' : 'text/javascript',
      readFileSync(new URL(file, import.meta.url))]);
  }
  const server = createServer((req, res) => {
    const file = files.get(req.url);
    const status = req.headers.host !== '127.0.0.1:' + server.address().port ? 403
      : !['GET', 'HEAD'].includes(req.method) ? 405 : file ? 200 : 404;
    res.writeHead(status, {
      'Content-Type': (status === 200 ? file[0] : 'text/plain') + '; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
      'Cache-Control': 'no-store',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(status === 200 ? file[1] : '');
  });
  return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const port = Number(process.env.STUDY_PORT ?? 9740);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new RangeError('Invalid STUDY_PORT');
  const server = studyServer();
  server.listen(port, '127.0.0.1', () => {
    console.log('http://127.0.0.1:' + server.address().port + '/');
  });
}
