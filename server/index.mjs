import { createReadStream } from 'node:fs';
import { access, readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createPairingMiddleware } from './pairing.mjs';

const DEFAULT_DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);
const COMPANION_ROUTES = new Set([
  '/phone', '/phone/', '/phone/companion', '/phone/companion/', '/phone/companion/state',
  '/companion-sw.js', '/companion.webmanifest', '/companion-calm.json', '/landscape.png', '/mark-192.png', '/mark-512.png',
  '/api/pair/phone/join', '/api/pair/phone/sync',
  '/api/pair/phone/command', '/api/pair/phone/disconnect',
]);
const PHONE_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'";
const MIME_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.webmanifest', 'application/manifest+json; charset=utf-8'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.ico', 'image/x-icon'],
  ['.mp3', 'audio/mpeg'],
  ['.ogg', 'audio/ogg'],
  ['.wav', 'audio/wav'],
  ['.m4a', 'audio/mp4'],
  ['.mp4', 'video/mp4'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.pdf', 'application/pdf'],
  ['.wasm', 'application/wasm'],
]);

function byteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || !Number.isSafeInteger(size) || size < 1 || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(size - Number(match[2]), 0);
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start < size && end >= start
    ? { start, end }
    : null;
}

function simpleResponse(response, status, message, headers = {}) {
  response.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  response.end(message);
}

async function serveStatic(request, response, root) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return simpleResponse(response, 405, 'Method not allowed');
  }
  let pathname;
  try {
    pathname = decodeURIComponent(request.url.split('?')[0]);
  } catch {
    return simpleResponse(response, 400, 'Invalid path');
  }
  if (!pathname.startsWith('/') || /[\\:\u0000]/.test(pathname) ||
      pathname.split('/').some((segment) => segment.startsWith('.'))) {
    return simpleResponse(response, 404, 'Not found');
  }
  const phoneCompanion = pathname === '/phone/companion' || pathname === '/phone/companion/';
  if (pathname === '/' || pathname === '/phone' || pathname === '/phone/' || phoneCompanion) pathname = '/index.html';
  const filename = resolve(root, '.' + pathname);
  if (!filename.startsWith(root + sep)) return simpleResponse(response, 404, 'Not found');
  const item = await stat(filename).catch(() => null);
  if (!item?.isFile()) return simpleResponse(response, 404, 'Not found');

  const contentType = MIME_TYPES.get(extname(filename).toLowerCase()) ?? 'application/octet-stream';
  const range = request.headers.range ? byteRange(request.headers.range, item.size) : null;
  if (request.headers.range && !range) {
    return simpleResponse(response, 416, 'Range not satisfiable', { 'Content-Range': 'bytes */' + item.size });
  }
  const cacheable = /^\/assets\/.+-[A-Za-z0-9_-]{8,}\.[\w]+$/.test(pathname);
  const headers = {
    'Content-Type': contentType,
    'Content-Length': range ? range.end - range.start + 1 : item.size,
    'Cache-Control': cacheable ? 'public, max-age=31536000, immutable' : 'no-cache',
    'Accept-Ranges': 'bytes',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    ...(phoneCompanion ? { 'Content-Security-Policy': PHONE_CSP } : {}),
  };
  if (range) headers['Content-Range'] = 'bytes ' + range.start + '-' + range.end + '/' + item.size;
  response.writeHead(range ? 206 : 200, headers);
  if (request.method === 'HEAD') return response.end();
  const stream = createReadStream(filename, range ?? undefined);
  response.once('close', () => stream.destroy());
  stream.once('error', () => response.destroy());
  stream.pipe(response);
}

export function createStaticServer({ dist = DEFAULT_DIST, tls, pairingMiddleware, companionOnly = false, acceptConnection, ...pairing } = {}) {
  const servePairing = pairingMiddleware ?? createPairingMiddleware(pairing);
  const root = resolve(dist);
  function requestHandler(request, response) {
    const path = request.url?.split('?')[0] ?? '';
    if ((request.method === 'GET' || request.method === 'HEAD') && path === '/phone/companion/state') {
      const header = request.headers.authorization ?? '';
      const token = header.startsWith('Bearer ') ? header.slice(7) : '';
      const view = servePairing.companionState?.(token);
      if (!view) return simpleResponse(response, 401, 'Not paired');
      const body = JSON.stringify(view);
      response.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'",
        'Content-Length': Buffer.byteLength(body),
      });
      response.end(request.method === 'HEAD' ? undefined : body);
      return;
    }
    if (companionOnly) {
      if (acceptConnection && !acceptConnection(request.socket)) return simpleResponse(response, 403, 'Companion link only');
      if (!COMPANION_ROUTES.has(path) && !path.startsWith('/assets/')) {
        return simpleResponse(response, 404, 'Not found');
      }
    }
    void servePairing(request, response, () => serveStatic(request, response, root), { companionOnly }).catch(() => {
      if (response.headersSent) return response.destroy();
      simpleResponse(response, 500, 'Unexpected server error');
    });
  }
  const settings = { requestTimeout: 30_000, headersTimeout: 15_000 };
  return tls ? createHttpsServer({ ...settings, ...tls }, requestHandler) : createServer(settings, requestHandler);
}

export async function listen(server, { host, port }) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  return server.address().port;
}

async function main() {
  const { values } = parseArgs({
    options: {
      host: { type: 'string', default: '127.0.0.1' },
      port: { type: 'string', default: '4173' },
      hostname: { type: 'string' },
      'tls-cert': { type: 'string' },
      'tls-key': { type: 'string' },
    },
  });
  if (Boolean(values['tls-cert']) !== Boolean(values['tls-key'])) {
    throw new Error('Provide both --tls-cert and --tls-key for HTTPS.');
  }
  const port = Number(values.port);
  if (!/^\d+$/.test(values.port) || !Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('Port must be an integer between 0 and 65535.');
  }
  const tls = values['tls-cert'] ? {
    cert: await readFile(values['tls-cert']),
    key: await readFile(values['tls-key']),
  } : null;
  await access(resolve(DEFAULT_DIST, 'index.html')).catch(() => {
    throw new Error('Build the workspace before starting its production server.');
  });
  const lan = !LOOPBACK.has(values.host);
  const server = createStaticServer({ lan, tls, allowedHostname: values.hostname });
  const actualPort = await listen(server, { host: values.host, port });
  const localHost = values.host === '::1' ? '[::1]'
    : values.host === '0.0.0.0' || values.host === '::' ? '127.0.0.1'
    : values.host;
  const hostDisplay = values.hostname || localHost;
  process.stdout.write('StillVoice Workspace: ' + (tls ? 'https://' : 'http://') + hostDisplay + ':' + actualPort + '\n');
  if (!tls && lan) process.stdout.write('Companion is available over HTTP on this LAN. Use a trusted private network.\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  });
}
