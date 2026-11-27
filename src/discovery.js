import { ADMIN, expect, field, escapedRegex, pageNumber, imageUrl } from './common.js';
import { profileView, profilesFor } from './profile.js';

const active = { banned: { $ne: true }, deleting: { $ne: true } };
const userProjection = { name: 1 };
export function discoveryRoutes(on, db, auth) {
  const users = db.collection('users'), profiles = db.collection('profiles'), stocks = db.collection('listings');
  on('GET', '/api/discover/users', 'member', async ({ user, query }) => {
    const raw = (query.get('q') || '').trim();
    if (!raw || raw === '@') return { items: [], page: 1, pages: 0, total: 0 };
    const term = field(raw.replace(/^@/, ''), 'Pencarian', 2, 40);
    const page = pageNumber(query.get('page')), size = 20;
    await auth.throttle('discover:' + user.id, 60, 60000);
    const regex = { $regex: escapedRegex(term), $options: 'i' };
    // Reuse the existing Supabase RPCs; no new schema or public policies required.
    // Limit fan-out and ask for a more precise term rather than silently truncating.
    const matches = raw.startsWith('@') ? [] : await profiles.find({ displayName: regex }, { projection: { _id: 1 } }).limit(1001).toArray();
    expect(matches.length <= 1000, 400, 'Terlalu banyak nama yang cocok. Tambahkan huruf agar pencarian lebih spesifik.');
    const filters = [{ name: regex }, { username: regex }];
    if (matches.length) filters.push({ _id: { $in: matches.map(m => m._id) } });
    const filter = { ...active, _id: { $nin: [user.id, ADMIN] }, $or: filters };
    const [rows, total] = await Promise.all([
      users.find(filter, { projection: userProjection }).sort({ name: 1, _id: 1 }).skip((page - 1) * size).limit(size).toArray(),
      users.countDocuments(filter),
    ]);
    const byId = await profilesFor(db, rows.map(r => r._id));
    return { items: rows.map(r => profileView({ id: r._id, name: r.name }, byId.get(r._id))), total, page, pages: Math.ceil(total / size) };
  });
  on('GET', '/api/discover/users/:uid', 'member', async ({ user, params, query }) => {
    const uid = field(params.uid, 'ID pengguna', 1, 100);
    await auth.throttle('discover-profile:' + user.id, 60, 60000);
    const row = uid === ADMIN || uid === '%40admin' ? null : await users.findOne({ _id: uid, ...active }, { projection: userProjection });
    expect(row, 404, 'Profil tidak tersedia.');
    const page = pageNumber(query.get('page')), size = 10, filter = { ownerId: uid };
    const [items, total, byId] = await Promise.all([
      stocks.find(filter, { projection: { title: 1, price: 1, status: 1, categoryId: 1, 'image.version': 1 } }).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * size).limit(size).toArray(),
      stocks.countDocuments(filter), profilesFor(db, [uid]),
    ]);
    return { member: { ...profileView({ id: uid, name: row.name }, byId.get(uid)), own: uid === user.id }, total, page, pages: Math.ceil(total / size), items: items.map(s => ({ id: s._id, title: s.title, price: s.price, status: s.status, categoryId: s.categoryId, image: imageUrl(s.image, '/media/stock/' + s._id) })) };
  });
}
