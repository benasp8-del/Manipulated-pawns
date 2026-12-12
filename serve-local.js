'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname);
const port = Number(process.env.MP_PORT) || 8000;
const pages = process.argv.includes('--pages');
const withTests = pages && process.argv.includes('--tests');
const prefix = '/Manipulated-pawns';
const publicRoot = pages ? path.join(root, 'docs') : root;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8'
};

http.createServer((request, response) => {
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end('Method not allowed');
    return;
  }
  let pathname;
  try { pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); }
  catch { response.writeHead(400).end('Bad request'); return; }
  if (pages) {
    if (pathname === prefix) { response.writeHead(308, { Location: prefix + '/' }).end(); return; }
    if (!pathname.startsWith(prefix + '/')) { response.writeHead(404).end('Not found'); return; }
    pathname = pathname.slice(prefix.length);
  }
  let base = publicRoot;
  const filenamePart = pathname === '/' ? '/index.html' : pathname;
  let filename = path.resolve(base, '.' + filenamePart);
  if (withTests && (
    /^\/tests\/(?:browser-reader(?:-fixture|-parity)?\.(?:html|mjs|json)|captured-training-frame\.png|local-training-board\.html)$/.test(pathname)
    || /^\/(?:training-images\/[^/]+\.png|ml-prototype\/(?:independent-test\/[^/]+\.png|independent-test-results\/crops\/\d{2}\/[a-h][1-8]\.png))$/i.test(pathname)
  )) {
    base = root;
    filename = path.resolve(base, '.' + filenamePart);
  }
  if (!filename.startsWith(base + path.sep)) { response.writeHead(403).end('Forbidden'); return; }
  // Match Linux file-name casing in the Pages preview, including on Windows.
  if (pages && filenamePart.split('/').slice(1).some((part, i, parts) => {
    try { return !fs.readdirSync(path.join(base, ...parts.slice(0, i))).includes(part); }
    catch { return true; }
  })) { response.writeHead(404).end('Not found'); return; }
  fs.stat(filename, (statError, stat) => {
    if (statError || !stat.isFile()) { response.writeHead(404).end('Not found'); return; }
    response.writeHead(200, {
      'Content-Type': types[path.extname(filename).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-cache'
    });
    if (request.method === 'HEAD') response.end();
    else fs.createReadStream(filename).pipe(response);
  });
}).listen(port, pages ? '127.0.0.1' : '0.0.0.0', () => {
  process.stdout.write(`Manipulated Pawns available on port ${port}\n`);
});
