import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { expect, HttpError, MiB } from './common.js';
import { accountRoutes } from './account-admin.js';
import { makeAuth } from './auth.js';
import { catalogRoutes } from './catalog.js';
import { socialRoutes } from './social.js';
import { makePush } from './push.js';
import { chatRoutes } from './chat.js';
import { profileRoutes } from './profile.js';
import { discoveryRoutes } from './discovery.js';
import { serveBranding } from './branding.js';

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};
const policy =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
function json(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}
async function readBody(req, limit) {
  expect(
    req.headers['x-jb-request'] === '1' && req.headers['sec-fetch-site'] !== 'cross-site',
    403,
    'Muat ulang halaman sebelum mengirim.',
  );
  if (!req.headers['content-length'] && !req.headers['transfer-encoding'] && req.body === undefined) return {};
  expect(
    (req.headers['content-type'] || '').split(';')[0].trim() === 'application/json',
    415,
    'Gunakan data JSON.',
  );
  expect(Number(req.headers['content-length'] || 0) <= limit, 413, 'Ukuran unggahan melebihi batas.');
  // Vercel may expose an already-parsed body instead of an unread stream.
  if (req.body !== undefined) {
    let data=req.body;
    if (Buffer.isBuffer(data) || typeof data==='string') {
      expect(Buffer.byteLength(data)<=limit,413,'Ukuran unggahan melebihi batas.');
      try { data=JSON.parse(data.toString()); } catch { throw new HttpError(400,'Isi permintaan tidak valid.'); }
    }
    expect(data && typeof data==='object' && !Array.isArray(data),400,'Data tidak valid.');
    expect(Buffer.byteLength(JSON.stringify(data))<=limit,413,'Ukuran unggahan melebihi batas.');
    return data;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    expect(size <= limit, 413, 'Ukuran unggahan melebihi batas.');
    chunks.push(chunk);
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, 'Isi permintaan tidak valid.');
  }
  expect(data && typeof data === 'object' && !Array.isArray(data), 400, 'Data tidak valid.');
  return data;
}
async function staticFile(req, res, pathname) {
  expect(req.method === 'GET' || req.method === 'HEAD', 405, 'Metode tidak tersedia.');
  if (pathname === '/') pathname = '/index.html';
  expect(
    /^\/(?:assets\/|js\/)?[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/.test(pathname),
    404,
    'Halaman tidak ditemukan.',
  );
  const name = resolve(publicDir, '.' + pathname),
    mime = contentTypes[extname(name)];
  expect(name.startsWith(resolve(publicDir) + sep) && mime, 404, 'Berkas tidak ditemukan.');
  const info = await stat(name).catch(() => null);
  expect(info?.isFile(), 404, 'Berkas tidak ditemukan.');
  res.writeHead(200, { 'Content-Type': mime, 'Content-Length': info.size, 'Cache-Control': 'no-cache' });
  if (req.method === 'HEAD') return res.end();
  await pipeline(createReadStream(name), res);
}
export function makeServer(db, config) {
  const push = makePush(db, { transport: config.pushTransport || fetch });
  const auth = makeAuth(db, config, push),
    routes = [];
  function on(method, path, access, handle, limit = 32 * 1024) {
    routes.push({ method, parts: path.split('/').filter(Boolean), access, handle, limit });
  }
  on('POST', '/api/auth/register', 'public', auth.register);
  on('POST', '/api/auth/login', 'public', auth.login);
  on('POST', '/api/auth/logout', 'public', auth.logout);
  on('GET', '/api/push/key', 'public', async () => ({ publicKey: (await push.keys()).publicKey }));
  on('POST', '/api/push/subscribe', 'member', auth.refreshPush);
  accountRoutes(on, db, config, auth);
  profileRoutes(on, db, auth);
  discoveryRoutes(on, db, auth);
  catalogRoutes(on, db);
  socialRoutes(on, db);
  chatRoutes(on, db, config, auth, push);
  let largeRequests = 0;
  const server = http.createServer(
    { requestTimeout: 90000, headersTimeout: 15000 },
    async (req, res) => {
      let heavy = false;
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'same-origin');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.setHeader('Content-Security-Policy', policy);
      try {
        const url = new URL(req.url, 'http://localhost');
        if (await serveBranding(req, res, url.pathname, db)) return;
        if (!url.pathname.startsWith('/api/') && !url.pathname.startsWith('/media/'))
          return await staticFile(req, res, url.pathname);
        const parts = url.pathname.split('/').filter(Boolean);
        const route = routes.find(
          (r) =>
            r.method === req.method &&
            r.parts.length === parts.length &&
            r.parts.every((p, i) => p.startsWith(':') || p === parts[i]),
        );
        expect(route, 404, 'Alamat tidak ditemukan.');
        const params = {};
        route.parts.forEach((p, i) => {
          if (p.startsWith(':')) params[p.slice(1)] = parts[i];
        });
        const user = route.access === 'public' ? null : await auth.get(req, res);
        if (route.access === 'member' || route.access === 'admin')
          expect(user, 401, 'Masuk untuk melanjutkan.');
        if (route.access === 'admin') expect(user.admin, 403, 'Menu ini khusus admin.');
        const mutation = !['GET', 'HEAD'].includes(req.method);
        if (
          mutation &&
          (Number(req.headers['content-length']) > 256 * 1024 || req.headers['transfer-encoding']) &&
          route.limit >= MiB
        ) {
          expect(largeRequests < 3, 503, 'Unggahan sedang ramai. Coba lagi sebentar.');
          largeRequests++;
          heavy = true;
        }
        const body = mutation ? await readBody(req, route.limit) : {};
        const result = await route.handle({ req, res, user, params, query: url.searchParams, body });
        if (!res.headersSent) json(res, 200, result ?? { ok: true });
      } catch (e) {
        if (res.headersSent || res.destroyed) return;
        if (e instanceof HttpError) return json(res, e.status, { error: e.message });
        if (e.code === 'SG409') return json(res,409,{error:'Kategori masih digunakan atau tidak tersedia.'});
        if (e.code === 11000) return json(res, 409, { error: 'Nama ini sudah dipakai.' });
        console.error('[request]', e.name || 'Error', e.code || '');
        json(res, 500, { error: 'Permintaan gagal diproses. Coba lagi sebentar.' });
      } finally {
        if (heavy) largeRequests--;
      }
    },
  );
  server.on('close', auth.close);
  return server;
}
