// Serves the demo page at http://localhost:8080 (PORT to change it).
// WebAuthn needs a secure context and a domain as relying party: open it as
// localhost, not 127.0.0.1. Only the listed files are served.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const PORT = Number(process.env.PORT ?? 8080);
const here = (p) => new URL(p, import.meta.url);
const FILES = {
  '/': [here('./index.html'), 'text/html; charset=utf-8'],
  '/app.js': [here('./app.js'), 'text/javascript; charset=utf-8'],
  '/passkey.js': [here('./passkey.js'), 'text/javascript; charset=utf-8'],
  '/wallet-client.js': [here('./wallet-client.js'), 'text/javascript; charset=utf-8'],
  '/vendor/stellar-sdk.min.js': [
    here('./node_modules/@stellar/stellar-sdk/dist/stellar-sdk.min.js'),
    'text/javascript; charset=utf-8',
  ],
};

createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  const file = req.method === 'GET' ? FILES[path] : undefined;
  if (!file) {
    res.writeHead(404).end('not found');
    return;
  }
  try {
    const body = await readFile(file[0]);
    res.writeHead(200, { 'content-type': file[1], 'cache-control': 'no-store' }).end(body);
  } catch {
    res.writeHead(500).end('missing file: run npm install');
  }
}).listen(PORT, 'localhost', () => console.log(`Open http://localhost:${PORT}`));
