import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, createDecipheriv, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { validateSubscription, generateKeys, encryptPayload, vapidAuthorization, recipientFilter } from '../src/push.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';
const receiver = createECDH('prime256v1'); receiver.generateKeys();
const auth = randomBytes(16);
const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/test', keys: { p256dh: receiver.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } };
test('Push subscription validasi kunci dan host', () => {
  assert.deepEqual(validateSubscription(sub), sub);
  for (const endpoint of ['http://fcm.googleapis.com/test', 'https://127.0.0.1/test', 'https://fcm.googleapis.com.evil.example/test', 'https://user@fcm.googleapis.com/test']) assert.throws(() => validateSubscription({ ...sub, endpoint }));
  assert.throws(() => validateSubscription(null));
  assert.throws(() => validateSubscription({ ...sub, keys: { ...sub.keys, p256dh: 'A'.repeat(87) } }));
});
test('Web Push AES128GCM dapat didekripsi oleh penerima', () => {
  const payload = { kind: 'admin', roomId: 'dm-test' };
  const body = encryptPayload(sub, payload);
  const salt = body.subarray(0, 16), sender = body.subarray(21, 21 + body[20]);
  const encrypted = body.subarray(21 + body[20]);
  const derive = (ikm, s, info, size) => Buffer.from(hkdfSync('sha256', ikm, s, info, size));
  const ikm = derive(receiver.computeSecret(sender), auth, Buffer.concat([Buffer.from('WebPush: info\0'), receiver.getPublicKey(), sender]), 32);
  const key = derive(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = derive(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  const d = createDecipheriv('aes-128-gcm', key, nonce); d.setAuthTag(encrypted.subarray(-16));
  const decoded = Buffer.concat([d.update(encrypted.subarray(0, -16)), d.final()]);
  assert.equal(decoded.at(-1), 2);
  assert.deepEqual(JSON.parse(decoded.subarray(0, -1)), payload);
  assert.equal(body.readUInt32BE(16), 4096);
});
test('VAPID JWT memiliki audience dan tanda tangan ES256 yang valid', () => {
  const keys = generateKeys();
  const header = vapidAuthorization(keys, sub.endpoint);
  const jwt = header.split(',')[0].slice('vapid t='.length);
  const [a,b,c] = jwt.split('.');
  const pub = Buffer.from(keys.publicKey, 'base64url');
  const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1,33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
  assert.ok(verify('sha256', Buffer.from(a+'.'+b), {key, dsaEncoding: 'ieee-p1363'}, Buffer.from(c,'base64url')));
  assert.equal(JSON.parse(Buffer.from(b,'base64url')).aud, 'https://fcm.googleapis.com');
});
test('Notifikasi hanya untuk anggota grup atau DM selain pengirim', () => {
  assert.deepEqual(recipientFilter({type:'dm',members:['@admin','a']}, 'a'), {userId:{$in:['@admin']}});
  assert.deepEqual(recipientFilter({type:'group',members:['a','b','c']}, 'b'), {userId:{$in:['a','c']}});
  assert.equal(recipientFilter({type:'room',members:[]}, 'a'), null);
});
test('Supabase server config requires secret key and admin password', () => {
  const names=['SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','ADMIN_PASSWORD','ADMIN_USERNAME'];
  const saved=Object.fromEntries(names.map(k=>[k,process.env[k]]));
  try { for(const k of names) delete process.env[k]; assert.throws(()=>loadConfig(),/SUPABASE_URL/);
    process.env.SUPABASE_URL='https://test.supabase.co'; assert.throws(()=>loadConfig(),/SUPABASE_SECRET_KEY/);
    process.env.SUPABASE_SECRET_KEY='sb_secret_test'; assert.throws(()=>loadConfig(),/ADMIN_PASSWORD/);
    process.env.ADMIN_PASSWORD='password-uji'; const a=loadConfig();assert.equal(a.adminName,'armufa');assert.equal(a.adminSessionSecret,loadConfig().adminSessionSecret);
  }finally{for(const k of names){if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}}
});
