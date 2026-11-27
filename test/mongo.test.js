import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { initialize } from '../src/database.js';
import { makeServer } from '../src/http.js';

const uri = process.env.MONGO_URI;
test(
  'Alur HTTP dengan MongoDB, identitas admin, stok, grup, dan akses file',
  { skip: !uri },
  async (t) => {
    const { MongoClient } = await import('mongodb');
    const client = new MongoClient(uri, { promoteBuffers: true, serverSelectionTimeoutMS: 5000 });
    await client.connect();
    const db = client.db('jb_uji_' + randomUUID().replaceAll('-', ''));
    const cfg = { adminName: 'admin_uji', adminPassword: 'a', adminSessionSecret: randomBytes(32).toString('hex'), pushTransport: async () => new Response(null, { status: 201 }) };
    const memberPass = randomBytes(20).toString('hex');
    let server;
    t.after(async () => {
      try {
        if (server?.listening) await new Promise((done) => server.close(done));
        await db.dropDatabase();
      } finally {
        await client.close();
      }
    });
    // Reproduce legacy unique indexes on missing username/email fields.
    const users = db.collection('users');
    await users.createIndex({ username: 1 }, { unique: true });
    await users.createIndex({ gmail: 1 }, { unique: true });
    await users.createIndex({ email: 1 }, { unique: true });
    await users.insertOne({ _id: 'legacy-store-member', name: 'LegacyMember', nameKey: 'legacymember', gmailKey: 'legacymember@gmail.com', salt: 'a'.repeat(32), hash: 'b'.repeat(128) });
    await initialize(db, cfg.adminName);
    const migrated = await users.findOne({ _id: 'legacy-store-member' });
    assert.equal(migrated.username, 'legacymember');
    assert.equal(migrated.gmail, 'legacymember@gmail.com');
    assert.equal(migrated.email, 'legacymember@gmail.com');
    server = makeServer(db, cfg);
    await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
    const url = 'http://127.0.0.1:' + server.address().port;
    function browser() {
      let cookie = '';
      const ec = createECDH('prime256v1'); ec.generateKeys();
      const subscription = { endpoint: 'https://fcm.googleapis.com/fcm/send/' + randomUUID(), keys: { p256dh: ec.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') } };
      return async (path, method = 'GET', data) => {
        const headers = { Cookie: cookie };
        if (method !== 'GET')
          Object.assign(headers, { 'X-JB-Request': '1', 'Content-Type': 'application/json' });
        if (path === '/api/auth/login' || path === '/api/auth/register') data = { subscription, ...data };
        const response = await fetch(url + path, {
          method,
          headers,
          body: method === 'GET' ? undefined : JSON.stringify(data || {}),
        });
        const next = response.headers.get('set-cookie');
        if (next) cookie = next.split(';')[0];
        const value = response.headers.get('content-type')?.startsWith('application/json')
          ? await response.json()
          : Buffer.from(await response.arrayBuffer());
        return { status: response.status, data: value, headers: response.headers };
      };
    }
    const guest = browser(),
      a = browser(),
      b = browser(),
      outsider = browser(),
      admin = browser();
    const creds = (name, mail) => ({ username: name, gmail: mail, password: memberPass });
    assert.equal((await guest('/api/auth/register', 'POST', { ...creds('TanpaIzin', 'tanpaizin@gmail.com'), subscription: null })).status, 400);
    const member = (await a('/api/auth/register', 'POST', creds('Pembeli', 'akunsaya@gmail.com'))).data
      .user;
    assert.ok(member.id);
    const seller = (await b('/api/auth/register', 'POST', creds('Penjual', 'penjualbaru@gmail.com')))
      .data.user;
    assert.ok(seller.id);
    await outsider('/api/auth/register', 'POST', creds('OrangLain', 'akunlain@gmail.com'));
    assert.equal(
      (await guest('/api/auth/register', 'POST', creds('AKUNLAIN', 'a.k.u.n.s.a.y.a+alias@gmail.com')))
        .status,
      409,
    );
    assert.equal(
      (await guest('/api/auth/register', 'POST', creds('PEMBELI', 'bedabanget@gmail.com'))).status,
      409,
    );
    assert.equal(
      (await guest('/api/auth/register', 'POST', creds('ADMIN_UJI', 'adminuji@gmail.com'))).status,
      409,
    );
    const reg = await Promise.all([
      guest('/api/auth/register', 'POST', creds('Bersama', 'bersamasatu@gmail.com')),
      browser()('/api/auth/register', 'POST', creds('BERSAMA', 'bersamadua@gmail.com')),
    ]);
    assert.deepEqual(reg.map((x) => x.status).sort(), [200, 409]);
    const sessionsBefore = await db.collection('sessions').countDocuments();
    assert.equal(
      (await admin('/api/auth/login', 'POST', { username: 'ADMIN_UJI', password: cfg.adminPassword }))
        .data.user.admin,
      true,
    );
    assert.equal(await db.collection('sessions').countDocuments(), sessionsBefore);
    assert.equal(await db.collection('users').findOne({ nameKey: 'admin_uji' }), null);
    // Media sosial: permission, CRUD, public visibility and Mongo persistence.
    const social = { label: 'Channel WA resmi', url: 'https://whatsapp.com/channel/test', description: 'Info toko', icon: 'wa-channel', order: 10, active: true };
    assert.equal((await guest('/api/admin/social')).status, 401);
    assert.equal((await a('/api/admin/social', 'POST', social)).status, 403);
    const socialCreate = await admin('/api/admin/social', 'POST', social);
    assert.equal(socialCreate.status, 200);
    const socialId = socialCreate.data.link.id;
    assert.equal((await guest('/api/bootstrap')).data.socialLinks[0].id, socialId);
    assert.equal((await admin('/api/admin/social/' + socialId, 'PATCH', { ...social, active: false })).status, 200);
    assert.equal((await guest('/api/bootstrap')).data.socialLinks.length, 0);
    assert.equal((await admin('/api/admin/social')).data.links[0].active, false);
    assert.equal((await db.collection('social_links').findOne({ _id: socialId })).label, social.label);
    assert.equal((await admin('/api/admin/social/' + socialId, 'DELETE')).status, 200);
    assert.equal((await admin('/api/admin/social')).data.links.length, 0);

    const persisted = await db.collection('users').findOne({ _id: member.id });
    assert.ok(persisted.hash && persisted.hash !== memberPass && !persisted.password);
    assert.equal(
      (await browser()('/api/auth/login', 'POST', { username: 'pembeli', password: 'salahpass' }))
        .status,
      401,
    );
    assert.equal(
      (await browser()('/api/auth/login', 'POST', { username: 'pembeli', password: memberPass })).status,
      200,
    );
    const pic = await readFile(new URL('../public/assets/favicon.png', import.meta.url)),
      image = { name: 'profil.png', base64: pic.toString('base64') };
    const profileEdit = await a('/api/profile/me', 'PATCH', { name: 'Nama Pembeli', avatar: image, banner: image });
    assert.equal(profileEdit.status, 200);
    assert.equal(profileEdit.data.user.name, 'Nama Pembeli');
    assert.equal(profileEdit.data.user.username, 'Pembeli');
    assert.deepEqual((await b(profileEdit.data.user.avatar)).data, pic);
    assert.equal((await guest(profileEdit.data.user.avatar)).status, 401);
    assert.equal((await a('/api/bootstrap')).data.user.name, 'Nama Pembeli');
    assert.equal((await users.findOne({ _id: member.id })).nameKey, 'pembeli');
    assert.equal((await a('/api/profile/me', 'PATCH', { name: 'Pembeli', avatar: null, banner: null })).status, 200);
    const category = { name: 'Custom Arena', color: 'mint', icon: 'cube', image };
    assert.equal((await a('/api/admin/categories', 'POST', category)).status, 403);
    const cid = (await admin('/api/admin/categories', 'POST', category)).data.category.id;
    const categoryImage = (await guest('/api/bootstrap')).data.categories.find(c => c.id === cid).image;
    assert.deepEqual((await guest(categoryImage)).data, pic);
    assert.equal((await admin('/api/admin/categories/' + cid, 'PATCH', { ...category, active: true, image: null })).status, 200);
    assert.equal((await guest(categoryImage)).status, 404);
    const removable = (await admin('/api/admin/categories', 'POST', { ...category, name: 'Hapus Arena' })).data.category;
    assert.equal((await a('/api/admin/categories/' + removable.id, 'DELETE')).status, 403);
    assert.equal((await admin('/api/admin/categories/' + removable.id, 'DELETE')).status, 200);
    assert.equal((await admin('/api/admin/categories/' + removable.id, 'DELETE')).status, 404);
    assert.equal((await guest(removable.image)).status, 404);
    assert.equal((await guest('/api/bootstrap')).data.categories.some(c => c.id === removable.id), false);
    assert.equal((await admin('/api/admin/categories', 'POST', { ...category, name: 'Hapus Arena' })).status, 200);
    assert.equal((await admin('/api/admin/categories/mlbb', 'DELETE')).status, 200);
    await initialize(db, cfg.adminName);
    assert.equal((await guest('/api/bootstrap')).data.categories.some(c => c.id === 'mlbb'), false);
    const stock = {
      title: 'Akun builder',
      description: 'Koleksi build sendiri',
      price: 35000,
      categoryId: cid,
      status: 'tersedia',
      image,
    };
    const listing = (await b('/api/stocks', 'POST', stock)).data.stock;
    assert.equal(listing.source, 'member');
    assert.equal((await admin('/api/admin/categories/' + cid, 'DELETE')).status, 409);
    assert.deepEqual((await guest(listing.image)).data, pic);
    assert.equal(
      (await admin('/api/stocks', 'POST', { ...stock, title: 'Akun admin' })).data.stock.source,
      'admin',
    );
    assert.equal((await guest('/api/stocks?source=admin')).data.total, 1);
    assert.equal((await guest('/api/stocks?source=member')).data.total, 1);
    assert.equal((await a('/api/stocks/' + listing.id, 'PATCH', stock)).status, 403);
    assert.equal(
      (await b('/api/stocks/' + listing.id, 'PATCH', { ...stock, status: 'terjual' })).status,
      200,
    );
    assert.equal((await guest('/api/stocks?status=terjual')).data.total, 1);
    await admin('/api/admin/categories/' + cid, 'PATCH', { ...category, active: false });
    assert.equal((await b('/api/stocks', 'POST', stock)).status, 400);
    await admin('/api/admin/site', 'PATCH', {
      name: 'Toko uji',
      tagline: 'Katalog baru',
      logo: image,
      favicon: image,
    });
    const boot = (await a('/api/bootstrap')).data;
    assert.equal(boot.settings.name, 'Toko uji');
    assert.deepEqual((await a(boot.settings.favicon)).data, pic);
    const [dm1, dm2] = await Promise.all([
      a('/api/chats/direct', 'POST', { target: seller.id, byId: true }),
      b('/api/chats/direct', 'POST', { target: 'Pembeli' }),
    ]);
    const rid = dm1.data.room.id;
    assert.equal(rid, dm2.data.room.id);
    const path = '/api/chats/' + rid + '/messages';
    const payload = { text: 'Halo', file: image, nonce: randomUUID() };
    const sends = await Promise.all([a(path, 'POST', payload), a(path, 'POST', payload)]);
    assert.equal(sends[0].data.message.id, sends[1].data.message.id);
    assert.equal((await b(path)).data.items.length, 1);
    const media = sends[0].data.message.attachment.url;
    assert.deepEqual((await b(media)).data, pic);
    assert.equal((await outsider(media)).status, 404);
    assert.equal((await admin(media)).status, 404);
    assert.equal((await browser()(media)).status, 401);
    assert.equal(
      (await outsider('/api/chats?tab=dm')).data.rooms.some((x) => x.id === rid),
      false,
    );
    assert.equal((await b(path + '/' + sends[0].data.message.id, 'DELETE')).status, 403);
    const support = (await a('/api/chats/direct', 'POST', { target: '@admin' })).data.room;
    await admin('/api/chats/' + support.id + '/messages', 'POST', {
      text: 'Ada yang bisa dibantu?',
      nonce: randomUUID(),
    });
    assert.equal((await a('/api/chats/' + support.id + '/messages')).data.items[0].admin, true);
    const group = (
      await a('/api/chats', 'POST', { type: 'group', title: 'MC Squad', description: 'Builder' })
    ).data.room;
    const g = '/api/chats/' + group.id,
      gm = g + '/messages';
    assert.equal((await b(gm)).status, 404);
    assert.equal((await b(g)).status, 404);
    assert.equal((await b('/api/chats?tab=group&q=MC')).data.rooms.length, 0);
    assert.equal((await b(g + '/membership', 'POST', { action: 'join' })).status, 403);
    assert.equal((await b(g + '/invite', 'POST', { action: 'get' })).status, 404);
    const oldInvite = (await a(g + '/invite', 'POST', { action: 'get' })).data.token;
    const newInvite = (await a(g + '/invite', 'POST', { action: 'reset' })).data.token;
    assert.notEqual(oldInvite, newInvite);
    assert.equal((await b('/api/group-invites/join', 'POST', { token: oldInvite })).status, 404);
    assert.equal((await b('/api/group-invites/join', 'POST', { token: newInvite })).status, 200);
    assert.equal((await b(g + '/invite', 'POST', { action: 'reset' })).status, 403);
    assert.equal((await admin(g)).status, 404);
    assert.equal((await admin('/api/group-invites/join', 'POST', { token: newInvite })).status, 200);
    assert.equal((await b(gm)).status, 200);
    assert.equal((await b(g, 'PATCH', { title: 'Baru' })).status, 403);
    await a(g, 'PATCH', { title: 'MC Builders', description: 'Komunitas MC', avatar: image });
    const modified = (await b(g)).data.room;
    assert.equal(modified.title, 'MC Builders');
    assert.deepEqual((await b(modified.avatar)).data, pic);
    const txt = { name: 'catatan.txt', base64: Buffer.from('isi file').toString('base64') };
    const file = (await b(gm, 'POST', { text: '', file: txt, nonce: randomUUID() })).data.message
      .attachment;
    const received = await a(file.url);
    assert.equal(received.data.toString(), 'isi file');
    assert.match(received.headers.get('content-disposition'), /^attachment/);
    await b(g + '/membership', 'POST', { action: 'leave' });
    assert.equal((await b(file.url)).status, 404);
    assert.equal((await a('/api/chats', 'POST', { type: 'room', title: 'Admin room' })).status, 403);
    const room = (await admin('/api/chats', 'POST', { type: 'room', title: 'Room resmi' })).data.room;
    assert.equal((await b('/api/chats/' + room.id + '/messages')).status, 200);
    await admin(g, 'DELETE');
    assert.equal((await a(gm)).status, 404);
    await initialize(db, cfg.adminName);
    assert.equal((await a(g)).status, 404);
    const noToken = await fetch(url + '/api/auth/logout', { method: 'POST' });
    assert.equal(noToken.status, 403);
    await admin('/api/auth/logout', 'POST');
    assert.equal((await admin('/api/admin/site', 'PATCH', {})).status, 401);
    await b('/api/stocks/' + listing.id, 'DELETE');
    assert.equal((await browser()('/api/stocks/' + listing.id)).status, 404);
  },
);
