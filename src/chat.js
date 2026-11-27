import { createHash, randomBytes } from 'node:crypto';
import { profileView, profilesFor } from './profile.js';
import {
  ADMIN,
  MiB,
  expect,
  field,
  id,
  orderedId,
  now,
  option,
  owned,
  upload,
  imageUpdate,
  imageUrl,
  sendFile,
  escapedRegex,
  pageNumber,
} from './common.js';

export function chatRoutes(on, db, config, auth, push) {
  const rooms = db.collection('rooms'),
    messages = db.collection('messages'),
    users = db.collection('users');
  const brief = { projection: { 'avatar.data': 0, inviteToken: 0 } };
  const token = () => randomBytes(32).toString('base64url');
  function isInside(r, u) {
    if (r.type === 'room') return true;
    if (r.type === 'dm') return r.members.includes(u.id);
    return r.members.includes(u.id);
  }
  function groupAdmin(r, uid) {
    return r.type === 'group' && r.members.includes(uid) && (r.groupAdminIds || []).includes(uid) && r.ownerId !== uid;
  }
  function canManage(r, u) {
    return r.type !== 'dm' && isInside(r, u) && (owned(u, r.ownerId) || groupAdmin(r, u.id));
  }
  function canClose(r, u) {
    return r.type === 'group' ? r.ownerId === u.id && isInside(r, u) : canManage(r, u);
  }
  // Recheck permissions in the atomic database write, not just the earlier read.
  function manageFilter(r, u) {
    const filter = { _id: r._id, type: r.type, active: true, ownerId: r.ownerId };
    if (r.type === 'group') {
      filter.members = u.id;
      if (!owned(u, r.ownerId)) filter.groupAdminIds = u.id;
    }
    return filter;
  }
  function memberActions(r, uid, u) {
    const other = r.type === 'group' && r.members.includes(uid) && uid !== u.id && uid !== r.ownerId;
    const manage = other && canManage(r, u);
    return { promote: !!manage && !groupAdmin(r, uid), demote: !!manage && groupAdmin(r, uid),
      kick: !!manage, transfer: !!other && r.ownerId === u.id };
  }
  function present(r, u, profiles = new Map()) {
    const peer = r.type === 'dm' ? r.members.find((x) => x !== u.id) : null;
    const peerProfile = peer ? profileView({ id: peer, name: peer === ADMIN ? 'Admin toko' : r.names[peer], admin: peer === ADMIN }, profiles.get(peer)) : null;
    return {
      id: r._id,
      type: r.type,
      title: peerProfile ? peerProfile.name : r.title,
      description: r.description || '',
      avatar: peerProfile ? peerProfile.avatar : imageUrl(r.avatar, '/media/chat/' + r._id + '/avatar'),
      joined: isInside(r, u),
      count: r.type === 'group' ? r.members.length : null,
      owner: r.ownerId === u.id,
      manage: canManage(r, u),
      groupAdmin: groupAdmin(r, u.id),
      canClose: canClose(r, u),
      adminChat: peer === ADMIN,
      peerId: peer,
      updatedAt: r.updatedAt,
    };
  }
  async function roomFor(rid, user) {
    const r = await rooms.findOne({ _id: rid, active: true }, brief);
    expect(r && isInside(r, user), 404, 'Percakapan tidak ditemukan atau kamu belum menjadi anggota.');
    return r;
  }
  function roomFields(body) {
    return {
      title: field(body.title, 'Nama percakapan', 2, 60),
      description: field(body.description || '', 'Deskripsi', 0, 320),
      ...imageUpdate(body, 'avatar', 2 * MiB),
    };
  }
  on('GET', '/api/chats', 'member', async ({ query, user }) => {
    const tab = option(query.get('tab') || 'inbox', ['inbox', 'room', 'group', 'dm'], 'Jenis chat');
    let filter = { active: true };
    if (tab === 'dm') Object.assign(filter, { type: 'dm', members: user.id });
    if (tab === 'room' || tab === 'group') filter.type = tab;
    if (tab === 'group') filter.members = user.id;
    if (tab === 'inbox') filter.$or = [{ type: 'room' }, { members: user.id }];
    const search = (query.get('q') || '').trim();
    if (search) {
      field(search, 'Pencarian', 1, 60);
      const exp = { $regex: escapedRegex(search), $options: 'i' };
      filter = { $and: [filter, { $or: [{ title: exp }, { searchNames: exp }] }] };
    }
    const p = pageNumber(query.get('page')),
      size = 25;
    const [rows, total] = await Promise.all([
      rooms
        .find(filter, brief)
        .sort({ updatedAt: -1, _id: 1 })
        .skip((p - 1) * size)
        .limit(size)
        .toArray(),
      rooms.countDocuments(filter),
    ]);
    const profiles = await profilesFor(db, rows.filter(r => r.type === 'dm').flatMap(r => r.members));
    return { rooms: rows.map((r) => present(r, user, profiles)), page: p, pages: Math.ceil(total / size) };
  });
  async function groupFor(rid, user) {
    const r = await roomFor(rid, user);
    expect(r.type === 'group', 404, 'Grup tidak ditemukan.');
    return r;
  }
  function memberView(r, uid, row, user, profile) {
    const base = { id: uid, name: uid === ADMIN ? 'Admin toko' : row?.name || 'Akun tidak tersedia', username: uid === ADMIN ? config.adminName : row?.name, admin: uid === ADMIN };
    return { ...profileView(base, profile), owner: r.type === 'group' && r.ownerId === uid, own: user.id === uid,
      groupAdmin: groupAdmin(r, uid), actions: memberActions(r, uid, user),
      available: uid === ADMIN || !!row };
  }
  on('GET', '/api/chats/:id/members', 'member', async ({ params, user, query }) => {
    const r = await groupFor(params.id, user);
    const page = pageNumber(query.get('page')), size = 25;
    const ids = r.members.slice((page - 1) * size, page * size);
    const rows = await users.find({ _id: { $in: ids.filter(x => x !== ADMIN) } }, { projection: { name: 1 } }).toArray();
    const byId = new Map(rows.map(row => [row._id, row]));
    const profiles = await profilesFor(db, ids);
    return { members: ids.map(uid => memberView(r, uid, byId.get(uid), user, profiles.get(uid))), total: r.members.length, page, pages: Math.ceil(r.members.length / size) };
  });
  on('POST', '/api/chats/:id/members/:uid/manage', 'member', async ({ params, user, body }) => {
    const r = await groupFor(params.id, user);
    const uid = params.uid === '%40admin' ? ADMIN : params.uid;
    const action = option(body.action, ['promote', 'demote', 'kick', 'transfer'], 'Aksi anggota');
    expect(r.members.includes(uid), 404, 'Pengguna bukan anggota grup ini.');
    expect(memberActions(r, uid, user)[action], 403, 'Aksi ini tidak diizinkan untuk anggota tersebut.');
    await auth.throttle('group-manage:' + user.id, 60, 60000);
    if (action === 'promote' || action === 'transfer') {
      expect(uid === ADMIN || await users.findOne({ _id: uid }, { projection: { _id: 1 } }), 404, 'Akun tidak tersedia.');
    }
    const filter = { ...manageFilter(r, user), $and: [{ members: uid }] };
    const changes = { $set: { updatedAt: now() } };
    if (action === 'promote') changes.$addToSet = { groupAdminIds: uid };
    if (action === 'demote') changes.$pull = { groupAdminIds: uid };
    if (action === 'kick') changes.$pull = { members: uid, groupAdminIds: uid };
    if (action === 'transfer') {
      // Owner alone may transfer; old owner stays a regular member.
      filter.ownerId = user.id;
      changes.$set.ownerId = uid;
      changes.$pull = { groupAdminIds: uid };
    }
    const result = await rooms.updateOne(filter, changes);
    expect(result.matchedCount, 409, 'Keanggotaan atau izin grup berubah. Buka ulang pengaturan.');
    return { ok: true };
  });
  async function userProfile(r, uid, user, query) {
    const row = uid === ADMIN ? null : await users.findOne({ _id: uid }, { projection: { name: 1 } });
    expect(uid === ADMIN || row, 404, 'Akun tidak tersedia.');
    const stocks = db.collection('listings'), page = pageNumber(query.get('page')), size = 10;
    const filter = { ownerId: uid };
    const [items, total] = await Promise.all([
      stocks.find(filter, { projection: { title: 1, price: 1, status: 1, categoryId: 1, 'image.version': 1 } }).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * size).limit(size).toArray(),
      stocks.countDocuments(filter),
    ]);
    const profiles = await profilesFor(db, [uid]);
    return { member: memberView(r, uid, row, user, profiles.get(uid)), total, page, pages: Math.ceil(total / size),
      items: items.map(s => ({ id: s._id, title: s.title, price: s.price, status: s.status, categoryId: s.categoryId, image: imageUrl(s.image, '/media/stock/' + s._id) })) };
  }
  on('GET', '/api/chats/:id/members/:uid', 'member', async ({ params, user, query }) => {
    const r = await groupFor(params.id, user);
    const uid = params.uid === '%40admin' ? ADMIN : params.uid;
    expect(r.members.includes(uid), 404, 'Pengguna bukan anggota grup ini.');
    return userProfile(r, uid, user, query);
  });
  // Profile access is scoped to an accessible conversation, not an arbitrary user ID.
  on('GET', '/api/chats/:id/profile/:uid', 'member', async ({ params, user, query }) => {
    const r = await roomFor(params.id, user);
    const uid = params.uid === '%40admin' ? ADMIN : params.uid;
    let allowed = r.type !== 'room' && r.members.includes(uid);
    if (!allowed && r.type !== 'dm' && query.get('message')) {
      const mid = field(query.get('message'), 'ID pesan', 1, 90);
      allowed = !!(await messages.findOne({ _id: mid, roomId: r._id, senderId: uid }, { projection: { _id: 1 } }));
    }
    expect(allowed, 404, 'Profil tidak tersedia di percakapan ini.');
    return userProfile(r, uid, user, query);
  });
  on('POST', '/api/chats/direct', 'member', async ({ user, body }) => {
    let peer;
    const target = field(body.target, 'Tujuan chat', 1, 100);
    if (target === ADMIN || target.toLowerCase() === config.adminName.toLowerCase())
      peer = { id: ADMIN, name: 'Admin toko' };
    else {
      const q = body.byId === true ? { _id: target } : { nameKey: target.toLowerCase() };
      const found = await users.findOne(q, { projection: { name: 1, banned: 1, deleting: 1 } });
      expect(found && !found.banned && !found.deleting, 404, 'Akun tujuan tidak tersedia.');
      peer = { id: found._id, name: found.name };
    }
    expect(peer.id !== user.id, 400, 'Pilih pengguna lain untuk memulai chat.');
    const members = [user.id, peer.id].sort(),
      rid = 'dm-' + createHash('sha256').update(members.join('|')).digest('hex');
    const names = { [user.id]: user.admin ? 'Admin toko' : (user.username || user.name), [peer.id]: peer.name };
    const doc = {
      type: 'dm',
      active: true,
      members,
      names,
      searchNames: Object.values(names),
      createdAt: now(),
      updatedAt: now(),
    };
    try {
      await rooms.updateOne({ _id: rid }, { $setOnInsert: doc }, { upsert: true });
    } catch (e) {
      if (e.code !== 11000) throw e;
    }
    return { room: present(await roomFor(rid, user), user, await profilesFor(db, members)) };
  });
  on(
    'POST',
    '/api/chats',
    'member',
    async ({ user, body }) => {
      const type = option(body.type, ['room', 'group'], 'Jenis');
      expect(type === 'group' || user.admin, 403, 'Room publik dikelola admin.');
      await auth.throttle('rooms:' + user.id, 20, 60 * 60000);
      const row = {
        _id: id(),
        ...roomFields(body),
        type,
        ownerId: user.id,
        active: true,
        members: type === 'group' ? [user.id] : [],
        ...(type === 'group' ? { inviteToken: token(), groupAdminIds: [] } : {}),
        createdAt: now(),
        updatedAt: now(),
      };
      await rooms.insertOne(row);
      return { room: present(row, user) };
    },
    3 * MiB,
  );
  on('GET', '/api/chats/:id', 'member', async ({ params, user }) => {
    const r = await roomFor(params.id, user);
    return { room: present(r, user, await profilesFor(db, r.type === 'dm' ? r.members : [])) };
  });
  on(
    'PATCH',
    '/api/chats/:id',
    'member',
    async ({ params, user, body }) => {
      const r = await roomFor(params.id, user);
      expect(canManage(r, user), 403, 'Pengaturan hanya untuk pengelola.');
      const result = await rooms.updateOne(
        manageFilter(r, user),
        { $set: { ...roomFields(body), updatedAt: now() } },
      );
      expect(result.matchedCount, 404, 'Percakapan sudah ditutup.');
      return { ok: true };
    },
    3 * MiB,
  );
  on('DELETE', '/api/chats/:id', 'member', async ({ params, user }) => {
    const r = await roomFor(params.id, user);
    expect(canClose(r, user), 403, 'Hanya pemilik grup atau pengelola room bisa menutup percakapan.');
    const result = await rooms.updateOne(manageFilter(r, user), { $set: { active: false, updatedAt: now() } });
    expect(result.matchedCount, 409, 'Izin percakapan berubah.');
    return { ok: true };
  });
  // Only the current cryptographically random token grants membership. Rotation and join
  // both update the same MongoDB document atomically, including the active flag.
  on('POST', '/api/group-invites/join', 'member', async ({ user, body }) => {
    await auth.throttle('invite-join:' + user.id, 30, 60000);
    const inviteToken = field(body.token, 'Link GB', 43, 43);
    expect(/^[A-Za-z0-9_-]{43}$/.test(inviteToken), 400, 'Link GB tidak valid.');
    const joined = await rooms.findOneAndUpdate(
      { type: 'group', active: true, inviteToken },
      { $addToSet: { members: user.id } },
      { returnDocument: 'after', ...brief },
    );
    expect(joined, 404, 'Link GB expired atau tidak valid. Minta link terbaru dari pengelola grup.');
    return { room: present(joined, user) };
  });
  on('POST', '/api/chats/:id/invite', 'member', async ({ params, user, body }) => {
    const r = await roomFor(params.id, user);
    expect(r.type === 'group' && canManage(r, user), 403, 'Link GB hanya untuk pengelola grup.');
    const action = option(body.action, ['get', 'reset'], 'Aksi');
    const filter = manageFilter(r, user);
    if (action === 'reset') {
      await auth.throttle('invite-reset:' + user.id, 30, 60000);
      const updated = await rooms.findOneAndUpdate(filter, { $set: { inviteToken: token() } },
        { returnDocument: 'after', projection: { inviteToken: 1 } });
      expect(updated, 404, 'Grup tidak tersedia.');
      return { token: updated.inviteToken };
    }
    // Existing groups get their first link on demand; no membership/history migration needed.
    await rooms.updateOne({ ...filter, $or: [{ inviteToken: { $exists: false } }, { inviteToken: null }] },
      { $set: { inviteToken: token() } });
    const current = await rooms.findOne(filter, { projection: { inviteToken: 1 } });
    expect(current?.inviteToken, 404, 'Grup tidak tersedia.');
    return { token: current.inviteToken };
  });
  on('POST', '/api/chats/:id/membership', 'member', async ({ params, user, body }) => {
    const action = option(body.action, ['join', 'leave'], 'Aksi');
    expect(action === 'leave', 403, 'Gabung grup hanya menggunakan Link GB.');
    const r = await roomFor(params.id, user);
    expect(r.type === 'group', 400, 'Pilihan ini hanya untuk grup.');
    expect(r.ownerId !== user.id, 400, 'Pemilik dapat menutup grup dari pengaturan.');
    const result = await rooms.updateOne({ _id: r._id, active: true, members: user.id, ownerId: r.ownerId }, { $pull: { members: user.id, groupAdminIds: user.id } });
    expect(result.matchedCount, 404, 'Grup sudah ditutup.');
    return { ok: true };
  });
  on('GET', '/media/chat/:id/avatar', 'member', async ({ params, user, res }) => {
    const r = await roomFor(params.id, user);
    const found = await rooms.findOne({ _id: r._id, active: true }, { projection: { avatar: 1 } });
    sendFile(res, found?.avatar);
  });
  function viewMessage(m, u, r, profiles = new Map()) {
    const a = m.attachment;
    const profile = profileView({ id: m.senderId, name: m.senderId === ADMIN ? 'Admin toko' : m.name, admin: m.senderId === ADMIN }, profiles.get(m.senderId));
    return {
      id: m._id,
      senderId: m.senderId,
      text: m.text,
      name: profile.name,
      avatar: profile.avatar,
      admin: m.senderId === ADMIN,
      own: m.senderId === u.id,
      canDelete:
        m.senderId === u.id || (u.admin && isInside(r, u)) || (r.type === 'group' && r.ownerId === u.id),
      at: m.createdAt,
      attachment: a
        ? {
            name: a.name,
            type: a.type,
            size: a.size,
            url: '/media/chat/' + r._id + '/' + m._id + '/file',
          }
        : null,
    };
  }
  on('GET', '/api/chats/:id/messages', 'member', async ({ params, query, user }) => {
    const r = await roomFor(params.id, user);
    const filter = { roomId: r._id };
    if (query.get('before')) filter._id = { $lt: field(query.get('before'), 'Kursor', 1, 90) };
    const rows = await messages
      .find(filter, { projection: { 'attachment.data': 0 } })
      .sort({ _id: -1 })
      .limit(41)
      .toArray();
    const profiles = await profilesFor(db, rows.map(m => m.senderId));
    return {
      items: rows
        .slice(0, 40)
        .reverse()
        .map((m) => viewMessage(m, user, r, profiles)),
      more: rows.length > 40,
    };
  });
  on(
    'POST',
    '/api/chats/:id/messages',
    'member',
    async ({ params, user, body }) => {
      const r = await roomFor(params.id, user);
      await auth.throttle('send:' + user.id, 55, 60000);
      const text = field(body.text ?? '', 'Pesan', 0, 3000),
        attachment = upload(body.file, 3 * MiB);
      expect(text || attachment, 400, 'Tulis pesan atau pilih berkas.');
      const nonce = field(body.nonce, 'ID pengiriman', 12, 80);
      expect(/^[A-Za-z0-9-]+$/.test(nonce), 400, 'ID pengiriman tidak valid.');
      const sendKey = createHash('sha256').update([r._id, user.id, nonce].join('|')).digest('hex');
      const msg = {
        _id: orderedId(),
        sendKey,
        roomId: r._id,
        senderId: user.id,
        name: user.admin ? 'Admin toko' : (user.username || user.name),
        text,
        attachment,
        createdAt: now(),
      };
      let saved = msg, inserted = false;
      try {
        await messages.insertOne(msg);
        inserted = true;
      } catch (e) {
        if (e.code !== 11000) throw e;
        saved = await messages.findOne({ sendKey }, { projection: { 'attachment.data': 0 } });
        if (!saved) throw e;
      }
      await rooms.updateOne({ _id: r._id }, { $max: { updatedAt: saved.createdAt } });
      if (inserted) {
        if (config.serverless && push.deliver) { try { await push.deliver(r, user.id); } catch(e) { console.warn('[push]',e.name); } }
        else push.notify(r, user.id);
      }
      return { message: viewMessage(saved, user, r, await profilesFor(db, [user.id])) };
    },
    4_400_000,
  );
  on('DELETE', '/api/chats/:id/messages/:mid', 'member', async ({ params, user }) => {
    const r = await roomFor(params.id, user);
    const m = await messages.findOne(
      { _id: params.mid, roomId: r._id },
      { projection: { senderId: 1 } },
    );
    expect(m, 404, 'Pesan sudah dihapus.');
    expect(viewMessage(m, user, r).canDelete, 403, 'Pesan ini milik pengguna lain.');
    await messages.deleteOne({ _id: m._id, roomId: r._id });
    return { ok: true };
  });
  on('GET', '/media/chat/:id/:mid/file', 'member', async ({ params, user, res }) => {
    const r = await roomFor(params.id, user);
    const m = await messages.findOne(
      { _id: params.mid, roomId: r._id },
      { projection: { attachment: 1 } },
    );
    sendFile(res, m?.attachment);
  });
}
