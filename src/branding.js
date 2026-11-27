import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { defaultSettings } from './database.js';

const template = new URL('../public/index.html', import.meta.url);
const manifestFile = new URL('../public/manifest.webmanifest', import.meta.url);
const fallbackIcon = new URL('../public/assets/favicon.png', import.meta.url);
const allowed = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const metadata = { projection: { 'logo.data': 0, 'favicon.data': 0 } };
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24);

function selected(site) {
  for (const slot of ['favicon', 'logo']) {
    const file = site?.[slot];
    if (file?.version && allowed.has(file.type)) return { slot, file };
  }
  return null;
}
export function brandAssets(site) {
  const custom = selected(site);
  const version = hash(custom ? [custom.slot, custom.file.version] : ['default', 1]);
  const icon = '/site-icon?v=' + version;
  return {
    icon,
    iconType: custom?.file.type || 'image/png',
    touchIcon: custom ? icon : '/assets/app-192.png',
    manifest: '/manifest.webmanifest?v=' + hash([version, site?.name || defaultSettings.name]),
  };
}
function send(req, res, type, value) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value);
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': bytes.length, 'Cache-Control': 'no-store, max-age=0', 'Pragma': 'no-cache' });
  res.end(req.method === 'HEAD' ? undefined : bytes);
}
export async function serveBranding(req, res, pathname, db) {
  if (!['GET','HEAD'].includes(req.method)) return false;
  if (!['/', '/index.html', '/site-icon', '/favicon.ico', '/manifest.webmanifest'].includes(pathname)) return false;
  const settings = db.collection('settings');
  if (pathname === '/site-icon' || pathname === '/favicon.ico') {
    const site = await settings.findOne({ _id: 'store' }, { projection: { logo: 1, favicon: 1 } });
    const custom = selected(site);
    if (custom?.file.data) {
      const data = custom.file.data;
      const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data.buffer ?? data);
      send(req, res, custom.file.type, bytes);
    } else send(req, res, 'image/png', await readFile(fallbackIcon));
    return true;
  }
  const site = await settings.findOne({ _id: 'store' }, metadata);
  const brand = brandAssets(site);
  if (pathname === '/manifest.webmanifest') {
    const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
    manifest.name = site?.name || defaultSettings.name;
    manifest.short_name = manifest.name;
    if (selected(site)) manifest.icons = [{ src: brand.icon, sizes: 'any', type: brand.iconType, purpose: 'any' }];
    send(req, res, 'application/manifest+json; charset=utf-8', JSON.stringify(manifest));
  } else {
    // Only controlled paths and allowlisted MIME types enter the HTML attributes.
    const html = (await readFile(template, 'utf8'))
      .replace('<link rel="icon" type="image/png" href="/assets/favicon.png" />', `<link rel="icon" type="${brand.iconType}" href="${brand.icon}" />`)
      .replace('<link rel="manifest" href="/manifest.webmanifest" />', `<link rel="manifest" href="${brand.manifest}" />`)
      .replace('<link rel="apple-touch-icon" href="/assets/app-192.png" />', `<link rel="apple-touch-icon" href="${brand.touchIcon}" />`);
    send(req, res, 'text/html; charset=utf-8', html);
  }
  return true;
}
