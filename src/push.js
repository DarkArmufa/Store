import { createECDH, createPrivateKey, createHash, createCipheriv, hkdfSync, randomBytes, sign } from 'node:crypto';
import { ADMIN, expect } from './common.js';

const b64 = (v) => Buffer.from(v).toString('base64url');
const hkdf = (ikm, salt, info, size) => Buffer.from(hkdfSync('sha256', ikm, salt, info, size));
const hosts = new Set(['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'push.services.mozilla.com', 'web.push.apple.com', 'wns2-par01p.notify.windows.com']);
export function validateSubscription(value) {
  let url;
  try { url = new URL(value?.endpoint); } catch { /* invalid */ }
  expect(value && typeof value === 'object' && url && url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.hash &&
    (hosts.has(url.hostname) || url.hostname.endsWith('.notify.windows.com') || url.hostname.endsWith('.push.apple.com')) &&
    url.href.length <= 4096, 400, 'Layanan push browser tidak didukung. Gunakan Chrome, Firefox, Edge, atau Safari yang kompatibel.');
  const p = value?.keys?.p256dh, a = value?.keys?.auth;
  expect(typeof p === 'string' && /^[A-Za-z0-9_-]{87}$/.test(p) && typeof a === 'string' && /^[A-Za-z0-9_-]{22}$/.test(a), 400, 'Kunci notifikasi tidak valid.');
  const key = Buffer.from(p, 'base64url');
  try { const probe = createECDH('prime256v1'); probe.generateKeys(); probe.computeSecret(key); }
  catch { expect(false, 400, 'Kunci notifikasi tidak valid.'); }
  return { endpoint: url.href, keys: { p256dh: p, auth: a } };
}
export function generateKeys() {
  const ec = createECDH('prime256v1'); ec.generateKeys();
  return { publicKey: b64(ec.getPublicKey()), privateKey: b64(ec.getPrivateKey()) };
}
export async function ensurePushKeys(db) {
  const settings = db.collection('settings');
  await settings.updateOne({ _id: 'push-keys' }, { $setOnInsert: generateKeys() }, { upsert: true });
  return settings.findOne({ _id: 'push-keys' });
}
export function encryptPayload(subscription, payload) {
  const receiver = Buffer.from(subscription.keys.p256dh, 'base64url');
  const auth = Buffer.from(subscription.keys.auth, 'base64url');
  const ec = createECDH('prime256v1'); ec.generateKeys();
  const sender = ec.getPublicKey(), salt = randomBytes(16);
  const ikm = hkdf(ec.computeSecret(receiver), auth, Buffer.concat([Buffer.from('WebPush: info\0'), receiver, sender]), 32);
  const key = hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  const plaintext = Buffer.concat([Buffer.from(JSON.stringify(payload)), Buffer.from([2])]);
  const cipher = createCipheriv('aes-128-gcm', key, nonce);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
  if (encrypted.length > 4096) throw new Error('Push payload too large');
  const header = Buffer.alloc(5); header.writeUInt32BE(4096); header[4] = sender.length;
  return Buffer.concat([salt, header, sender, encrypted]);
}
export function vapidAuthorization(keys, endpoint) {
  const pub = Buffer.from(keys.publicKey, 'base64url');
  const priv = Buffer.from(keys.privateKey, 'base64url');
  const key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33, 65)), d: b64(Buffer.concat([Buffer.alloc(32 - priv.length), priv])) } });
  const jwt = b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' })) + '.' + b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 3600, sub: 'mailto:notifications@example.com' }));
  return 'vapid t=' + jwt + '.' + b64(sign('sha256', Buffer.from(jwt), { key, dsaEncoding: 'ieee-p1363' })) + ', k=' + keys.publicKey;
}
export function recipientFilter(room, senderId) {
  if (room.type === 'dm') return { userId: { $in: room.members.filter((id) => id !== senderId) } };
  if (room.type === 'group') return { userId: { $in: room.members.filter((id) => id !== senderId) } };
  // Public rooms do not broadcast to every account: notify only group and private/admin chats.
  return null;
}
export function makePush(db, { transport = fetch } = {}) {
  const devices = db.collection('push_devices');
  let keysPromise;
  const keys = () => keysPromise ||= ensurePushKeys(db).catch((e) => { keysPromise = null; throw e; });
  async function attach(user, sessionKey, expiresAt, raw) {
    const subscription = validateSubscription(raw);
    const _id = createHash('sha256').update(subscription.endpoint).digest('hex');
    await devices.updateOne({ _id }, { $set: { userId: user.id, sessionKey, expiresAt, subscription } }, { upsert: true });
  }
  async function detach(sessionKey) { if (sessionKey) await devices.deleteMany({ sessionKey }); }
  let running = false;
  const queue = [];
  async function deliver(room, senderId) {
    const filter = recipientFilter(room, senderId);
    if (!filter) return;
    const k = await keys();
    const kind = room.type === 'group' ? 'group' : room.members.includes(ADMIN) ? 'admin' : 'private';
    const payload = { kind, roomId: room._id };
    const current = await db.collection('rooms').findOne({ _id: room._id, active: true }, { projection: { members: 1, type: 1 } });
    if (!current) return;
    const currentFilter = recipientFilter(current, senderId);
    if (!currentFilter) return;
    // A user who left while a notification was queued should not receive it.
    filter.userId.$in = filter.userId.$in.filter(id => currentFilter.userId.$in.includes(id));
    const cursor = devices.find({ ...filter, expiresAt: { $gt: new Date() } });
    let batch = [];
    async function send(device) {
      try {
        const sub = validateSubscription(device.subscription);
        const response = await transport(sub.endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(6000), headers: { Authorization: vapidAuthorization(k, sub.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '300', Urgency: 'normal' }, body: encryptPayload(sub, payload) });
        if (response.status === 404 || response.status === 410) await devices.deleteOne({ _id: device._id, sessionKey: device.sessionKey });
        else if (!response.ok) console.warn('[push] HTTP', response.status);
        await response.body?.cancel();
      } catch (e) { console.warn('[push]', e.name); }
    }
    for await (const device of cursor) {
      batch.push(send(device));
      if (batch.length >= 10) { await Promise.allSettled(batch); batch = []; }
    }
    await Promise.allSettled(batch);
  }
  async function drain() {
    if (running) return;
    running = true;
    try { while (queue.length) { const [room, sender] = queue.shift(); try { await deliver(room, sender); } catch (e) { console.warn('[push queue]', e.name); } } }
    finally { running = false; }
  }
  return { attach, detach, async extend(sessionKey, expiresAt) { await devices.updateMany({ sessionKey }, { $max: { expiresAt } }); }, keys, deliver, notify(room, sender) { if (!recipientFilter(room, sender)) return; if (queue.length >= 500) { console.warn('[push] antrean penuh'); return; } queue.push([room, sender]); void drain(); } };
}
