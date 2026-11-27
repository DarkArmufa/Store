import test from 'node:test';
import assert from 'node:assert/strict';
import { adminPage } from '../public/js/admin.js';

function mockRoot() {
  const panel = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
  return { innerHTML: '', querySelector: () => panel, panel };
}

test('Panel admin menampilkan stok, kategori, identitas, media sosial, kelola user dan SMTP', async () => {
  const root = mockRoot();
  await adminPage(root, 'kategori');
  assert.deepEqual([...root.innerHTML.matchAll(/href="#\/admin\/([^" ]+)"/g)].map(m => m[1]), ['stok', 'kategori', 'identitas', 'sosial', 'user', 'smtp']);
  assert.match(root.innerHTML, /class="active" href="#\/admin\/kategori"/);
  assert.doesNotMatch(root.innerHTML, /Percakapan|admin\/percakapan/);
});

test('Tautan panel percakapan lama kembali ke stok', async () => {
  const root = mockRoot();
  // Stop at the child view boundary without needing a browser or database.
  const stop = new Error('child view');
  root.querySelector = () => { throw stop; };
  await assert.rejects(adminPage(root, 'percakapan'), e => e === stop);
  assert.match(root.innerHTML, /class="active" href="#\/admin\/stok"/);
  assert.doesNotMatch(root.innerHTML, /Percakapan|admin\/percakapan/);
});
