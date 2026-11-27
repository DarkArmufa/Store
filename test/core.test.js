import test from 'node:test';
import assert from 'node:assert/strict';
import { gmailKey, username, upload, MiB } from '../src/common.js';

test('Username dan alias Gmail dinormalisasi', () => {
  assert.equal(username('  Pixel_8  '), 'Pixel_8');
  assert.equal(gmailKey('Bu.il.der+store@GoogleMail.com'), 'builder@gmail.com');
  assert.throws(() => gmailKey('builder@example.com'));
  assert.throws(() => username('nama@orang'));
});
test('Berkas biasa diunduh dan gambar disaring berdasarkan isi', () => {
  const doc = { name: 'panduan.txt', base64: Buffer.from('panduan').toString('base64') };
  assert.equal(upload(doc, MiB).type, 'application/octet-stream');
  assert.throws(() => upload({ ...doc, name: 'foto.jpg' }, MiB, true));
  assert.throws(() => upload(doc, 2));
});
