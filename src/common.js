import { randomBytes, randomUUID } from 'node:crypto';

export const ADMIN = '@admin';
export const MiB = 1024 * 1024;
export const id = randomUUID;
export const orderedId = () =>
  Date.now().toString(36).padStart(10, '0') + '-' + randomBytes(10).toString('hex');
export const now = () => new Date();
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function expect(ok, status, message) {
  if (!ok) throw new HttpError(status, message);
}
export function field(v, label, min, max) {
  expect(typeof v === 'string', 400, label + ' tidak valid.');
  const value = v.trim();
  expect(
    value.length >= min && value.length <= max,
    400,
    label + ' harus ' + min + '–' + max + ' karakter.',
  );
  return value;
}
export function username(v) {
  const name = field(v, 'Username', 3, 24);
  expect(
    /^[a-zA-Z0-9_]+$/.test(name),
    400,
    'Username hanya boleh berisi huruf, angka, dan garis bawah.',
  );
  return name;
}
export function gmailKey(v) {
  const mail = field(v, 'Gmail', 6, 254).toLowerCase();
  const match = /^([a-z0-9]+(?:\.[a-z0-9]+)*)(?:\+[a-z0-9._-]+)?@(?:gmail|googlemail)\.com$/.exec(mail);
  expect(match, 400, 'Masukkan alamat Gmail yang valid.');
  return match[1].replaceAll('.', '') + '@gmail.com';
}
export function option(v, values, label) {
  expect(values.includes(v), 400, label + ' tidak valid.');
  return v;
}
export function owned(user, owner) {
  return !!user && (user.id === owner || user.id === ADMIN);
}
export function imageUrl(image, path) {
  return image?.version ? path + '?v=' + image.version : null;
}
function pictureType(b) {
  if (
    b.length >= 24 &&
    b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
    b.toString('ascii', 12, 16) === 'IHDR'
  )
    return 'image/png';
  if (b.length >= 12 && b[0] === 255 && b[1] === 216 && b[2] === 255) return 'image/jpeg';
  if (b.length >= 16 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP')
    return 'image/webp';
  if (b.length >= 13 && ['GIF87a', 'GIF89a'].includes(b.toString('ascii', 0, 6))) return 'image/gif';
  return null;
}
export function upload(file, limit, onlyImage = false) {
  if (file == null) return null;
  expect(typeof file === 'object' && !Array.isArray(file), 400, 'Berkas tidak valid.');
  const name = field(file.name, 'Nama berkas', 1, 180).replace(/[\u0000-\u001f\u007f/\\]/g, '_');
  const encoded = file.base64;
  expect(typeof encoded === 'string' && encoded.length > 0, 400, 'Berkas kosong.');
  expect(encoded.length <= Math.ceil(limit / 3) * 4, 413, 'Berkas terlalu besar.');
  expect(
    encoded.length % 4 === 0 && !/[^A-Za-z0-9+/=]/.test(encoded) && !/=.{2,}/.test(encoded),
    400,
    'Isi berkas tidak valid.',
  );
  const data = Buffer.from(encoded, 'base64');
  expect(
    data.length > 0 && data.length <= limit && data.toString('base64') === encoded,
    400,
    'Isi berkas tidak valid.',
  );
  const image = pictureType(data);
  expect(!onlyImage || image, 400, 'Pilih gambar PNG, JPG, WebP, atau GIF.');
  return { name, type: image || 'application/octet-stream', size: data.length, version: id(), data };
}
export function imageUpdate(body, key, size) {
  if (!Object.hasOwn(body, key)) return {};
  return { [key]: upload(body[key], size, true) };
}
export function sendFile(res, file) {
  expect(file?.data, 404, 'Berkas tidak ditemukan.');
  const bytes = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data.buffer ?? file.data);
  const display = file.type.startsWith('image/') ? 'inline' : 'attachment';
  const fallback = file.name.replace(/[^A-Za-z0-9._-]/g, '_') || 'berkas';
  const utf8 = encodeURIComponent(file.name.toWellFormed()).replace(
    /['()*]/g,
    (c) => '%' + c.charCodeAt(0).toString(16),
  );
  res.writeHead(200, {
    'Content-Type': file.type,
    'Content-Length': bytes.length,
    'Content-Disposition': display + '; filename="' + fallback + "\"; filename*=UTF-8''" + utf8,
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'private, no-store',
  });
  res.end(bytes);
}
export function pageNumber(raw) {
  const n = Number(raw || 1);
  expect(Number.isSafeInteger(n) && n >= 1 && n <= 100000, 400, 'Halaman tidak valid.');
  return n;
}
export const escapedRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
