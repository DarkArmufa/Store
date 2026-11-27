import {
  ADMIN,
  MiB,
  expect,
  field,
  id,
  now,
  option,
  owned,
  imageUrl,
  imageUpdate,
  sendFile,
  pageNumber,
  escapedRegex,
} from './common.js';
import { icons, palettes } from './database.js';
import { listSocial } from './social.js';
import { profilesFor } from './profile.js';
import { brandAssets } from './branding.js';

export function catalogRoutes(on, db) {
  const cats = db.collection('categories'),
    stocks = db.collection('listings'),
    settings = db.collection('settings');
  const brief = { projection: { 'image.data': 0 } };
  // Serialize stock writes and category deletion in this server process.
  let categoryWrites = Promise.resolve();
  function categoryWrite(task) {
    return (...args) => {
      const result = categoryWrites.then(() => task(...args));
      categoryWrites = result.catch(() => {});
      return result;
    };
  }
  const catView = (c) => ({ id: c._id, name: c.name, icon: c.icon, color: c.color, active: c.active, image: imageUrl(c.image, '/media/category/' + c._id) });
  async function categories(all = false) {
    return (
      await cats
        .find(all ? { deleted: { $ne: true } } : { active: true, deleted: { $ne: true } }, brief)
        .sort({ order: 1, name: 1 })
        .toArray()
    ).map(catView);
  }
  function brand(s) {
    return {
      name: s.name,
      tagline: s.tagline,
      logo: imageUrl(s.logo, '/media/site/logo'),
      favicon: imageUrl(s.favicon, '/media/site/favicon'),
      ...brandAssets(s),
    };
  }
  function view(s, profiles = new Map()) {
    return {
      id: s._id,
      title: s.title,
      description: s.description,
      price: s.price,
      ownerId: s.ownerId,
      seller: profiles.get(s.ownerId)?.displayName || (s.ownerId === ADMIN ? 'Admin toko' : s.seller),
      source: s.ownerId === ADMIN ? 'admin' : 'member',
      categoryId: s.categoryId,
      status: s.status,
      createdAt: s.createdAt,
      image: imageUrl(s.image, '/media/stock/' + s._id),
    };
  }
  on('GET', '/api/bootstrap', 'optional', async ({ user }) => {
    const [site, list, socialLinks] = await Promise.all([
      settings.findOne({ _id: 'store' }, { projection: { 'logo.data': 0, 'favicon.data': 0 } }),
      categories(true),
      listSocial(db),
    ]);
    return { settings: brand(site), categories: list, socialLinks, user };
  });
  // Public branding only: no account or message data is returned to the worker.
  on('GET', '/api/notification-brand', 'public', async () => {
    const site = await settings.findOne({ _id: 'store' }, { projection: { 'logo.data': 0, 'favicon.data': 0 } });
    return { icon: imageUrl(site?.favicon, '/media/site/favicon') || imageUrl(site?.logo, '/media/site/logo') || '/assets/favicon.png' };
  });
  on('GET', '/media/site/:slot', 'public', async ({ params, res }) => {
    const slot = option(params.slot, ['logo', 'favicon'], 'Gambar');
    const found = await settings.findOne({ _id: 'store' }, { projection: { [slot]: 1 } });
    sendFile(res, found?.[slot]);
  });
  on(
    'PATCH',
    '/api/admin/site',
    'admin',
    async ({ body }) => {
      const edits = {
        name: field(body.name, 'Nama website', 2, 40),
        tagline: field(body.tagline, 'Deskripsi toko', 0, 180),
        ...imageUpdate(body, 'logo', MiB),
        ...imageUpdate(body, 'favicon', MiB),
      };
      await settings.updateOne({ _id: 'store' }, { $set: edits });
      return { ok: true };
    },
    3 * MiB,
  );
  on('GET', '/media/category/:id', 'public', async ({ params, res }) => {
    const found = await cats.findOne({ _id: params.id, deleted: { $ne: true } }, { projection: { image: 1 } });
    sendFile(res, found?.image);
  });
  function categoryFields(body) {
    const name = field(body.name, 'Nama kategori', 2, 36);
    return {
      name,
      nameKey: name.toLowerCase(),
      color: option(body.color, palettes, 'Warna'),
      icon: option(body.icon, icons, 'Ikon'),
      ...imageUpdate(body, 'image', 2 * MiB),
    };
  }
  on('POST', '/api/admin/categories', 'admin', async ({ body }) => {
    const cat = { _id: id(), ...categoryFields(body), active: true, order: 100 };
    await cats.insertOne(cat);
    return { category: catView(cat) };
  }, 3 * MiB);
  on('PATCH', '/api/admin/categories/:id', 'admin', async ({ params, body }) => {
    const changes = categoryFields(body);
    expect(typeof body.active === 'boolean', 400, 'Status kategori tidak valid.');
    const result = await cats.updateOne(
      { _id: params.id, deleted: { $ne: true } },
      { $set: { ...changes, active: body.active } },
    );
    expect(result.matchedCount, 404, 'Kategori tidak ditemukan.');
    return { ok: true };
  }, 3 * MiB);
  on('DELETE', '/api/admin/categories/:id', 'admin', categoryWrite(async ({ params }) => {
    const filter = { _id: params.id, deleted: { $ne: true } };
    expect(await cats.findOne(filter, { projection: { _id: 1 } }), 404, 'Kategori tidak ditemukan.');
    expect(!(await stocks.findOne({ categoryId: params.id }, { projection: { _id: 1 } })), 409,
      'Kategori masih digunakan stok. Pindahkan stok ke kategori lain terlebih dahulu.');
    // Keep only a tombstone so default categories are not recreated on restart.
    // Object-valued nameKey cannot collide with a normal string category name.
    const result = await cats.updateOne(filter, {
      $set: { deleted: true, active: false, nameKey: { deleted: params.id } },
      $unset: { name: '', icon: '', color: '', order: '', image: '' },
    });
    expect(result.matchedCount, 404, 'Kategori tidak ditemukan.');
    return { ok: true };
  }));
  function stockFilter(query, user) {
    const filter = {};
    const scope = query.get('source') || 'all';
    option(scope, ['all', 'admin', 'member', 'mine'], 'Sumber stok');
    if (scope === 'mine') {
      expect(user, 401, 'Masuk untuk melihat stok milikmu.');
      filter.ownerId = user.id;
    }
    if (scope === 'admin') filter.ownerId = ADMIN;
    if (scope === 'member') filter.ownerId = { $ne: ADMIN };
    const category = query.get('category');
    if (category) filter.categoryId = field(category, 'Kategori', 1, 100);
    const status = query.get('status') || 'all';
    option(status, ['all', 'tersedia', 'terjual'], 'Status');
    if (status !== 'all') filter.status = status;
    const term = (query.get('q') || '').trim();
    if (term) {
      field(term, 'Pencarian', 1, 70);
      filter.title = { $regex: escapedRegex(term), $options: 'i' };
    }
    return filter;
  }
  on('GET', '/api/stocks', 'optional', async ({ query, user }) => {
    const filter = stockFilter(query, user),
      page = pageNumber(query.get('page')),
      size = 12;
    const sortBy = option(query.get('sort') || 'new', ['new', 'low', 'high'], 'Urutan');
    const sort =
      sortBy === 'new' ? { createdAt: -1, _id: -1 } : { price: sortBy === 'low' ? 1 : -1, _id: -1 };
    const [items, total] = await Promise.all([
      stocks
        .find(filter, brief)
        .sort(sort)
        .skip((page - 1) * size)
        .limit(size)
        .toArray(),
      stocks.countDocuments(filter),
    ]);
    const profiles = await profilesFor(db, items.map(s => s.ownerId));
    return { items: items.map(s => view(s, profiles)), total, page, pages: Math.ceil(total / size) };
  });
  on('GET', '/api/stocks/:id', 'public', async ({ params }) => {
    const s = await stocks.findOne({ _id: params.id }, brief);
    expect(s, 404, 'Stok ini sudah dihapus atau tidak ditemukan.');
    return { stock: view(s, await profilesFor(db, [s.ownerId])) };
  });
  on('GET', '/media/stock/:id', 'public', async ({ params, res }) => {
    const s = await stocks.findOne({ _id: params.id }, { projection: { image: 1 } });
    sendFile(res, s?.image);
  });
  async function stockFields(body, previous) {
    const categoryId = field(body.categoryId, 'Kategori', 1, 100);
    const cat = await cats.findOne({ _id: categoryId, deleted: { $ne: true } });
    expect(
      cat && (cat.active || previous?.categoryId === categoryId),
      400,
      'Pilih kategori yang masih aktif.',
    );
    const price = body.price;
    expect(
      Number.isSafeInteger(price) && price >= 1 && price <= 999999999999,
      400,
      'Harga harus berupa rupiah bulat dari 1 sampai 999.999.999.999.',
    );
    return {
      title: field(body.title, 'Judul stok', 3, 90),
      description: field(body.description, 'Deskripsi stok', 3, 2400),
      price,
      categoryId,
      status: option(body.status || 'tersedia', ['tersedia', 'terjual'], 'Status stok'),
      ...imageUpdate(body, 'image', 3 * MiB),
      updatedAt: now(),
    };
  }
  on(
    'POST',
    '/api/stocks',
    'member',
    categoryWrite(async ({ user, body }) => {
      const row = {
        _id: id(),
        ownerId: user.id,
        seller: user.admin ? 'Admin toko' : (user.username || user.name),
        createdAt: now(),
        ...(await stockFields(body)),
      };
      await stocks.insertOne(row);
      return { stock: view(row, await profilesFor(db, [user.id])) };
    }),
    4_400_000,
  );
  async function editable(stockId, user) {
    const row = await stocks.findOne({ _id: stockId }, { projection: { ownerId: 1, categoryId: 1 } });
    expect(row, 404, 'Stok tidak ditemukan.');
    expect(owned(user, row.ownerId), 403, 'Stok ini milik penjual lain.');
    return row;
  }
  on(
    'PATCH',
    '/api/stocks/:id',
    'member',
    categoryWrite(async ({ params, user, body }) => {
      const row = await editable(params.id, user);
      const changes = await stockFields(body, row);
      const r = await stocks.updateOne({ _id: row._id, ownerId: row.ownerId }, { $set: changes });
      expect(r.matchedCount, 404, 'Stok sudah dihapus.');
      return { ok: true };
    }),
    4_400_000,
  );
  on('DELETE', '/api/stocks/:id', 'member', async ({ params, user }) => {
    const row = await editable(params.id, user);
    const result = await stocks.deleteOne({ _id: row._id, ownerId: row.ownerId });
    expect(result.deletedCount === 1, 404, 'Stok sudah dihapus atau tidak ditemukan.');
    return { ok: true };
  });
}
