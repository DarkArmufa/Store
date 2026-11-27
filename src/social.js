import { expect, field, option, id, now } from './common.js';
import { socialKeys } from '../public/js/social-icons.js';

export function socialFields(body) {
  const label = field(body.label, 'Judul link', 1, 64);
  const description = field(body.description ?? '', 'Deskripsi', 0, 180);
  const url = field(body.url, 'URL', 1, 2048);
  let parsed;
  try { parsed = new URL(url); } catch { /* validated below */ }
  expect(parsed && /^https?:\/\//i.test(url) && ['https:', 'http:'].includes(parsed.protocol) && !parsed.username && !parsed.password && !/[\u0000-\u0020\u007f\\]/.test(url), 400, 'Masukkan link HTTP/HTTPS yang valid tanpa username atau password.');
  expect(parsed.href.length <= 2048, 400, 'URL terlalu panjang.');
  expect(Number.isSafeInteger(body.order) && body.order >= 0 && body.order <= 999999, 400, 'Urutan harus angka 0–999999.');
  expect(typeof body.active === 'boolean', 400, 'Status link tidak valid.');
  return { label, description, url: parsed.href, icon: option(body.icon, socialKeys, 'Ikon'), order: body.order, active: body.active };
}
const view = ({ _id, label, description, url, icon, order, active }) => ({ id: _id, label, description, url, icon, order, active });
export async function listSocial(db, all = false) {
  return (await db.collection('social_links').find(all ? {} : { active: true }).sort({ order: 1, createdAt: 1, _id: 1 }).toArray()).map(view);
}
export function socialRoutes(on, db) {
  const links = db.collection('social_links');
  on('GET', '/api/admin/social', 'admin', async () => ({ links: await listSocial(db, true) }));
  on('POST', '/api/admin/social', 'admin', async ({ body }) => {
    const row = { _id: id(), ...socialFields(body), createdAt: now(), updatedAt: now() };
    await links.insertOne(row);
    return { link: view(row) };
  });
  on('PATCH', '/api/admin/social/:id', 'admin', async ({ params, body }) => {
    const result = await links.updateOne({ _id: params.id }, { $set: { ...socialFields(body), updatedAt: now() } });
    expect(result.matchedCount, 404, 'Link tidak ditemukan.');
    return { ok: true };
  });
  on('DELETE', '/api/admin/social/:id', 'admin', async ({ params }) => {
    const result = await links.deleteOne({ _id: params.id });
    expect(result.deletedCount, 404, 'Link tidak ditemukan.');
    return { ok: true };
  });
}
