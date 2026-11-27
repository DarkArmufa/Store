import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogRoutes } from '../src/catalog.js';

function fixture(used = false) {
  const cat = { _id: 'mlbb', name: 'Mobile Legends', nameKey: 'mobile legends', active: true, image: { data: 'image' } };
  const match = filter => filter._id === cat._id && !(filter.deleted?.$ne === true && cat.deleted);
  const collections = {
    categories: {
      async findOne(filter) { return match(filter) ? cat : null; },
      async updateOne(filter, patch) {
        if (!match(filter)) return { matchedCount: 0 };
        Object.assign(cat, patch.$set);
        for (const k of Object.keys(patch.$unset || {})) delete cat[k];
        return { matchedCount: 1 };
      },
    },
    listings: { async findOne() { return used ? { _id: 'stock' } : null; } },
    settings: {},
  };
  const routes = new Map();
  catalogRoutes((method, path, access, handle) => routes.set(method + ' ' + path, { access, handle }), { collection: name => collections[name] });
  const route = routes.get('DELETE /api/admin/categories/:id');
  return { cat, route, remove: () => route.handle({ params: { id: 'mlbb' } }) };
}

test('Hapus kategori khusus admin, menghapus gambar dan menolak penghapusan ulang', async () => {
  const f = fixture();
  assert.equal(f.route.access, 'admin');
  assert.deepEqual(await f.remove(), { ok: true });
  assert.equal(f.cat.deleted, true);
  assert.equal(f.cat.active, false);
  assert.equal(f.cat.image, undefined);
  assert.equal(f.cat.name, undefined);
  assert.deepEqual(f.cat.nameKey, { deleted: 'mlbb' });
  await assert.rejects(f.remove, { status: 404 });
});

test('Kategori berisi stok tidak dapat dihapus', async () => {
  const f = fixture(true);
  await assert.rejects(f.remove, { status: 409 });
  assert.equal(f.cat.active, true);
  assert.ok(f.cat.image);
});
