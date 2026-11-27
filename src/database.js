import { now, ADMIN } from './common.js';

export const palettes = ['yellow', 'sky', 'mint', 'coral', 'lilac'];
export const icons = ['gamepad', 'cube', 'shield', 'flame', 'diamond', 'swords', 'bolt', 'star'];
const initialCategories = [
  ['mlbb', 'Mobile Legends', 'shield', 'sky'],
  ['free-fire', 'Free Fire', 'flame', 'coral'],
  ['minecraft', 'Minecraft', 'cube', 'mint'],
  ['roblox', 'Roblox', 'diamond', 'lilac'],
  ['lainnya', 'Lainnya', 'gamepad', 'yellow'],
];
export const defaultSettings = {
  name: 'ARMUFA JB',
  tagline: 'Temukan akun pilihanmu, pasang stok sendiri, atau ngobrol langsung sama penjual.',
};
export async function initialize(db, adminName) {
  const collision = await db
    .collection('users')
    .findOne({ nameKey: adminName.toLowerCase() }, { projection: { _id: 1 } });
  if (collision) throw new Error('ADMIN_USERNAME sudah dipakai member. Gunakan username admin lain.');
  await db
    .collection('settings')
    .updateOne({ _id: 'store' }, { $setOnInsert: defaultSettings }, { upsert: true });
  for (const [order, row] of initialCategories.entries()) {
    const [_id, name, icon, color] = row;
    await db
      .collection('categories')
      .updateOne(
        { _id },
        { $setOnInsert: { name, nameKey: name.toLowerCase(), icon, color, order, active: true } },
        { upsert: true },
      );
  }
  await db
    .collection('rooms')
    .updateOne(
      { _id: 'lobi' },
      {
        $setOnInsert: {
          type: 'room',
          title: 'Lobi komunitas',
          description: 'Tempat ngobrol dan kenalan dengan sesama pemain.',
          ownerId: ADMIN,
          members: [],
          active: true,
          createdAt: now(),
          updatedAt: now(),
        },
      },
      { upsert: true },
    );
}
