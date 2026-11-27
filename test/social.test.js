import test from 'node:test';
import assert from 'node:assert/strict';
import { socialFields, socialRoutes, listSocial } from '../src/social.js';
import { socialKeys, socialIcon } from '../public/js/social-icons.js';
import { socialCards, webUrl } from '../public/js/social.js';
const example = { label: 'Channel WA', description: 'Info stok', url: 'https://whatsapp.com/channel/example', icon: 'wa-channel', order: 10, active: true };
function fixture() {
  const rows = new Map();
  const collection = {
    find(filter) { return { sort() { return { async toArray() { return [...rows.values()].filter(r => filter.active === undefined || r.active === filter.active).sort((a,b) => a.order-b.order || a.createdAt-b.createdAt || a._id.localeCompare(b._id)); } }; } }; },
    async insertOne(row) { rows.set(row._id, row); },
    async updateOne(filter, patch) { const row = rows.get(filter._id); if (!row) return { matchedCount: 0 }; Object.assign(row, patch.$set); return { matchedCount: 1 }; },
    async deleteOne(filter) { return { deletedCount: Number(rows.delete(filter._id)) }; },
  };
  const db = { collection(name) { assert.equal(name, 'social_links'); return collection; } };
  const routes = new Map();
  socialRoutes((method, path, access, handle) => routes.set(method + ' ' + path, { access, handle }), db);
  return { db, routes, invoke(key, args = {}) { return routes.get(key).handle(args); } };
}
test('28 ikon sosial lokal didukung dan ikon tidak dikenal ditolak', () => {
  assert.equal(socialKeys.length, 28);
  for (const key of socialKeys) {
    assert.equal(socialFields({ ...example, icon: key }).icon, key);
    assert.match(socialIcon(key), /<svg/);
  }
  for (const icon of ['constructor', '__proto__', '<script>']) assert.throws(() => socialFields({ ...example, icon }), { status: 400 });
});
test('URL aman, urutan dan status divalidasi', () => {
  assert.equal(socialFields({ ...example, url: 'https://t.me/example' }).url, 'https://t.me/example');
  for (const url of ['javascript:alert(1)', 'data:text/html,hi', '//example.org', 'https://u:p@example.org', 'https://a\\b.com', 'https://example.org/\nabc', 'not a URL']) {
    assert.throws(() => socialFields({ ...example, url }), { status: 400 });
    assert.equal(webUrl(url), null);
  }
  for (const order of [-1, 1.5, '1', 1000000]) assert.throws(() => socialFields({ ...example, order }), { status: 400 });
  assert.throws(() => socialFields({ ...example, active: 'true' }), { status: 400 });
});
test('Semua endpoint pengelolaan media sosial berakses admin saja', () => {
  const f = fixture();
  assert.equal(f.routes.size, 4);
  for (const route of f.routes.values()) assert.equal(route.access, 'admin');
});
test('Tambah, edit, urutkan, sembunyikan dan hapus link', async () => {
  const f = fixture();
  const a = (await f.invoke('POST /api/admin/social', { body: example })).link;
  const b = (await f.invoke('POST /api/admin/social', { body: { ...example, label: 'TikTok', icon: 'tiktok', order: 0 } })).link;
  const c = (await f.invoke('POST /api/admin/social', { body: { ...example, active: false } })).link;
  assert.deepEqual((await listSocial(f.db)).map(r => r.id), [b.id, a.id]);
  assert.equal((await f.invoke('GET /api/admin/social')).links.length, 3);
  await f.invoke('PATCH /api/admin/social/:id', { params: { id: a.id }, body: { ...example, label: 'Updated', order: 0, active: false } });
  assert.deepEqual((await listSocial(f.db)).map(r => r.id), [b.id]);
  assert.equal((await listSocial(f.db, true)).find(r => r.id === a.id).label, 'Updated');
  await f.invoke('DELETE /api/admin/social/:id', { params: { id: c.id } });
  assert.equal((await listSocial(f.db, true)).length, 2);
  await assert.rejects(() => f.invoke('DELETE /api/admin/social/:id', { params: { id: c.id } }), { status: 404 });
  await assert.rejects(() => f.invoke('PATCH /api/admin/social/:id', { params: { id: c.id }, body: example }), { status: 404 });
});
test('Render kartu publik menyembunyikan link nonaktif dan mengescape HTML', () => {
  const html = socialCards([{ ...example, label: '<script>bad</script>', description: '"onclick="bad' }, { ...example, label: 'PRIVATE', active: false }, { ...example, url: 'javascript:bad', label: 'UNSAFE' }]);
  assert.match(html, /&lt;script&gt;bad/);
  assert.match(html, /&quot;onclick=&quot;bad/);
  assert.match(html, /rel="noopener noreferrer"/);
  assert.doesNotMatch(html, /<script>|PRIVATE|UNSAFE|javascript:/);
});
