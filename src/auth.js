import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { ADMIN, expect, field, gmailKey, id, now, username } from './common.js';

import { validateSubscription } from './push.js';
import { memberAliases, duplicateFields } from './member-schema.js';
import { profileFor } from './profile.js';

const derive = promisify(scrypt);
const digest = (value) => createHash('sha256').update(value).digest();
const tokenKey = (value) => digest(value).toString('hex');
const day = 86400000;
export const sessionLifetime = 90 * day;
const renewAfter = 7 * day;
// Host-only cookies plus a server-side hostname check. Reverse proxy must preserve Host.
export function sessionDomain(req) {
  const host = req.headers.host;
  expect(typeof host === 'string' && /^[a-zA-Z0-9.:[\]-]+$/.test(host), 400, 'Domain tidak valid.');
  let hostname;
  try { hostname = new URL('http://' + host).hostname.toLowerCase().replace(/\.$/, ''); } catch { /* invalid */ }
  expect(hostname, 400, 'Domain tidak valid.');
  return hostname;
}
export function adminRevision(config) {
  return createHmac('sha256', config.adminSessionSecret).update(JSON.stringify([config.adminName.toLowerCase(), config.adminPassword])).digest('hex');
}
export async function cleanAdminSessions(db, config) {
  const revision = adminRevision(config);
  const sessions = db.collection('admin_sessions');
  const active = await sessions.distinct('_id', { revision, expiresAt: { $gt: now() } });
  await db.collection('push_devices').deleteMany({ userId: ADMIN, sessionKey: { $nin: active } });
  await sessions.deleteMany({ $or: [{ revision: { $ne: revision } }, { expiresAt: { $lte: now() } }] });
}
function clientIP(req) {
  return (process.env.VERCEL ? req.headers['x-vercel-forwarded-for']?.split(',')[0]?.trim() || req.headers['x-real-ip'] : null) || req.socket?.remoteAddress || 'unknown';
}
const emptySalt = randomBytes(16).toString('hex');
const publicUser = (user) => ({ id: user._id, name: user.name, admin: false, authVersion: user.authVersion || null });

export function makeAuth(db, config, push) {
  const users = db.collection('users'),
    sessions = db.collection('sessions'),
    adminSessions = db.collection('admin_sessions');
  const admin = { id: ADMIN, name: config.adminName, admin: true };
  const revision = adminRevision(config);
  const limits = new Map();
  const clean = setInterval(() => {
    const time = Date.now();
    for (const [key, entry] of limits) if (entry.until <= time) limits.delete(key);
  }, 60000);
  clean.unref();
  async function throttle(key, max, ms) {
    if (db.throttle) return expect(await db.throttle(key,max,ms),429,'Terlalu banyak percobaan. Coba lagi sebentar.');
    let entry = limits.get(key);
    if (!entry || entry.until <= Date.now()) {
      entry = { n: 0, until: Date.now() + ms };
      limits.set(key, entry);
    }
    expect(++entry.n <= max, 429, 'Terlalu banyak percobaan. Coba lagi sebentar.');
  }
  function cookie(req, res, token, age) {
    const secure =
      req.socket.encrypted || req.headers['x-forwarded-proto']?.split(',')[0].trim() === 'https';
    res.setHeader(
      'Set-Cookie',
      'jb_session=' +
        token +
        '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
        age +
        (secure ? '; Secure' : ''),
    );
  }
  function currentKey(req) {
    const match = /(?:^|;\s*)jb_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '');
    return match ? tokenKey(match[1]) : null;
  }
  async function revoke(req) {
    const key = currentKey(req);
    if (!key) return;
    const domain = sessionDomain(req);
    const [a, m] = await Promise.all([
      adminSessions.deleteOne({ _id: key, domain }),
      sessions.deleteOne({ _id: key, $or: [{ domain }, { domain: { $exists: false } }] }),
    ]);
    if (a.deletedCount || m.deletedCount) await push.detach(key);
  }
  async function begin(req, res, user, subscription) {
    const authVersion = user.authVersion || null;
    if (!user.admin) {
      const current = await users.findOne({ _id: user.id });
      expect(current && !current.banned && !current.deleting && (current.authVersion || null) === authVersion, 403, 'Akun tidak aktif atau kredensial berubah.');
    }
    user = await profileFor(db, user);
    const domain = sessionDomain(req);
    await revoke(req);
    const token = randomBytes(32).toString('hex'), key = tokenKey(token);
    const expiresAt = new Date(Date.now() + sessionLifetime);
    const collection = user.admin ? adminSessions : sessions;
    const record = { _id: key, domain, expiresAt, ...(user.admin ? { revision } : { userId: user.id, authVersion }) };
    await collection.insertOne(record);
    try { await push.attach(user, key, expiresAt, subscription); }
    catch (e) { await collection.deleteOne({ _id: key }); throw e; }
    cookie(req, res, token, sessionLifetime / 1000);
    return { user };
  }
  async function lookup(req) {
    const key = currentKey(req);
    if (!key) return null;
    const filter = { _id: key, domain: sessionDomain(req), expiresAt: { $gt: now() } };
    const a = await adminSessions.findOne({ ...filter, revision });
    if (a) return { session: a, collection: adminSessions, user: await profileFor(db, admin) };
    const session = await sessions.findOne(filter);
    if (!session) return null;
    const user = await users.findOne({ _id: session.userId }, { projection: { name: 1, banned: 1, deleting: 1, authVersion: 1 } });
    return user && !user.banned && !user.deleting && (user.authVersion || null) === (session.authVersion || null) ? { session, collection: sessions, user: await profileFor(db, publicUser(user)) } : null;
  }
  async function get(req, res) {
    const found = await lookup(req);
    if (!found) return null;
    const { session, collection, user } = found;
    // Renew on a real page bootstrap, at most once per week; ordinary API calls do not churn cookies.
    if (res && req.method === 'GET' && req.url.split('?')[0] === '/api/bootstrap' &&
        session.expiresAt.getTime() < Date.now() + sessionLifetime - renewAfter) {
      const expiresAt = new Date(Date.now() + sessionLifetime);
      const result = await collection.updateOne({ _id: session._id, domain: session.domain, expiresAt: session.expiresAt }, { $set: { expiresAt } });
      if (result.matchedCount) {
        await push.extend(session._id, expiresAt);
        const token = /(?:^|;\s*)jb_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')[1];
        cookie(req, res, token, sessionLifetime / 1000);
      }
    }
    return user;
  }
  function passwordValue(value, registering) {
    expect(
      typeof value === 'string' &&
        value.length >= (registering ? 8 : 1) &&
        Buffer.byteLength(value) <= 256,
      400,
      registering ? 'Password harus 8 karakter atau lebih dan maksimal 256 byte.' : 'Isi password (maksimal 256 byte).',
    );
    return value;
  }
  return {
    get,
    async refreshPush({ req, user, body }) {
      const found = await lookup(req);
      expect(found && found.user.id === user.id, 401, 'Sesi berakhir. Masuk lagi.');
      await push.attach(user, found.session._id, found.session.expiresAt, body.subscription);
      return { ok: true };
    },
    throttle,
    close: () => clearInterval(clean),
    async register({ req, res, body }) {
      await throttle('signup:' + clientIP(req), 15, 15 * 60000);
      const subscription = validateSubscription(body.subscription);
      const name = username(body.username),
        nameKey = name.toLowerCase(),
        mail = gmailKey(body.gmail);
      expect(nameKey !== config.adminName.toLowerCase(), 409, 'Username ini khusus admin. Pilih username member lain atau masuk sebagai admin.');
      const password = passwordValue(body.password, true);
      // Validate the request domain before committing a new account.
      sessionDomain(req);
      async function signInRegistered(user, recovered) {
        expect(!user.banned && !user.deleting, 403, 'Akun diblokir. Hubungi admin.');
        try {
          return { ...await begin(req, res, publicUser(user), subscription), recovered };
        } catch (e) {
          console.warn('[register session]', e.name || 'Error', e.code || '');
          expect(false, 503, 'Akun sudah tersimpan, tetapi sesi masuk gagal. Coba daftar lagi dengan data yang sama atau pilih Masuk.');
        }
      }
      async function resolveExisting() {
        const stored = await users.findOne({ nameKey });
        if (stored) {
          // A repeat registration is a normal authenticated sign-in ONLY if all credentials match.
          // Never overwrite credentials, merge accounts, or create a second user.
          if (stored.gmailKey === mail && typeof stored.salt === 'string' && /^[a-f0-9]{128}$/i.test(stored.hash || '')) {
            const hash = await derive(password, stored.salt, 64);
            if (timingSafeEqual(hash, Buffer.from(stored.hash, 'hex')))
              return signInRegistered(stored, true);
          }
          expect(false, 409, 'Username sudah dipakai. Jika ini akunmu, pilih Masuk dengan password yang benar.');
        }
        const emailOwner = await users.findOne({ gmailKey: mail }, { projection: { _id: 1 } });
        expect(!emailOwner, 409, 'Gmail sudah terdaftar. Gunakan akun lama atau Gmail lain.');
        return null;
      }
      const existing = await resolveExisting();
      if (existing) return existing;
      const salt = randomBytes(16).toString('hex');
      const hash = (await derive(password, salt, 64)).toString('hex');
      const user = { _id: id(), name, nameKey, gmailKey: mail, ...memberAliases(nameKey, mail), salt, hash, createdAt: now() };
      try {
        await users.insertOne(user);
      } catch (e) {
        if (e.code !== 11000) throw e;
        // Concurrent requests can still hit unique indexes after the pre-check.
        const repeated = await resolveExisting();
        if (repeated) return repeated;
        const fields = duplicateFields(e);
        console.warn('[register] duplicate index fields:', fields.join(',') || 'unknown');
        if (fields.some(k => ['username', 'nameKey'].includes(k)))
          expect(false, 409, 'Username sudah dipakai di database. Pilih username lain atau masuk ke akun lama.');
        if (fields.some(k => ['gmail', 'email', 'gmailKey'].includes(k)))
          expect(false, 409, 'Gmail sudah terdaftar di database. Gunakan Gmail lain atau masuk ke akun lama.');
        expect(false, 409, 'Database menolak data pendaftaran karena konflik indeks. Hubungi admin toko.');
      }
      return signInRegistered(user, false);
    },
    async login({ req, res, body }) {
      const ip = clientIP(req);
      await throttle('signin:' + ip, 80, 10 * 60000);
      const nameKey = field(body.username, 'Username', 1, 24).toLowerCase();
      await throttle('signin:' + ip + ':' + nameKey, 12, 10 * 60000);
      const password = passwordValue(body.password, false);
      const subscription = validateSubscription(body.subscription);
      let user;
      if (nameKey === config.adminName.toLowerCase()) {
        if (timingSafeEqual(digest(password), digest(config.adminPassword))) user = admin;
      } else {
        const stored = await users.findOne({ nameKey });
        const hash = await derive(password, stored?.salt || emptySalt, 64);
        if (stored && timingSafeEqual(hash, Buffer.from(stored.hash, 'hex'))) {
          expect(!stored.banned && !stored.deleting, 403, 'Akun diblokir. Hubungi admin.');
          user = publicUser(stored);
        }
      }
      expect(user, 401, 'Username atau password salah.');
      return begin(req, res, user, subscription);
    },
    async logout({ req, res }) {
      await revoke(req);
      cookie(req, res, '', 0);
      return { ok: true };
    },
  };
}
