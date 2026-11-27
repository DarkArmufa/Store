import { ADMIN, MiB, expect, field, imageUpdate, imageUrl, sendFile, option, now } from './common.js';

// Profiles are separate from login credentials and legacy unique user indexes.
export const profileProjection = { displayName: 1, 'avatar.version': 1, 'banner.version': 1 };
export function profileView(user, doc) {
  const username = user.username || user.name;
  const path = '/media/profile/' + encodeURIComponent(user.id) + '/';
  return { id: user.id, username, name: doc?.displayName || user.name || username,
    admin: !!user.admin, avatar: imageUrl(doc?.avatar, path + 'avatar'), banner: imageUrl(doc?.banner, path + 'banner') };
}
export async function profileFor(db, user) {
  return profileView(user, await db.collection('profiles').findOne({ _id: user.id }, { projection: profileProjection }));
}
export async function profilesFor(db, ids) {
  if (!ids.length) return new Map();
  const rows = await db.collection('profiles').find({ _id: { $in: [...new Set(ids)] } }, { projection: profileProjection }).toArray();
  return new Map(rows.map(row => [row._id, row]));
}
export function profileRoutes(on, db, auth) {
  const profiles = db.collection('profiles');
  on('GET', '/api/profile/me', 'member', async ({ user }) => ({ user: await profileFor(db, user) }));
  on('PATCH', '/api/profile/me', 'member', async ({ user, body }) => {
    await auth.throttle('profile:' + user.id, 30, 60000);
    const displayName = field(body.name, 'Nama tampilan', 1, 40);
    expect(!/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(displayName), 400, 'Nama tampilan tidak valid.');
    const changes = { displayName, ...imageUpdate(body, 'avatar', MiB), ...imageUpdate(body, 'banner', 2 * MiB), updatedAt: now() };
    await profiles.updateOne({ _id: user.id }, { $set: changes }, { upsert: true });
    return { user: await profileFor(db, { ...user, name: user.username || user.name }) };
  }, 4_400_000);
  on('GET', '/media/profile/:uid/:slot', 'member', async ({ params, res }) => {
    const uid = params.uid === '%40admin' ? ADMIN : params.uid;
    const slot = option(params.slot, ['avatar', 'banner'], 'Gambar profil');
    const row = await profiles.findOne({ _id: uid }, { projection: { [slot]: 1 } });
    sendFile(res, row?.[slot]);
  });
}
