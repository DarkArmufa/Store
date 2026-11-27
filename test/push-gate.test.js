import test from 'node:test';
import assert from 'node:assert/strict';
import { mountPushGate } from '../public/js/push-gate.js';
const sub = { endpoint: 'https://example.test/push' };
function setup({ initial = 'default', fail = false, supported = true, wait } = {}) {
  let permission = initial, failed = fail;
  const enable = {}, retry = {}, status = {}, submit = {};
  const gate = mountPushGate({ enable, retry, status, submit }, {
    supported: () => supported,
    permission: () => permission,
    permissionStatus: () => 'Status izin',
    preparePush: async () => ({}),
    subscription: async () => {
      permission = 'granted';
      if (wait) await wait;
      if (failed) throw new Error('Sambungan gagal');
      return sub;
    },
  });
  return { enable, retry, status, submit, gate, grant: () => { permission = 'granted'; }, revoke: () => { permission = 'denied'; }, repair: () => { failed = false; } };
}
test('Tombol hilang setelah notifikasi aktif', async () => {
  const { enable, retry, submit, gate, status } = setup();
  await gate.ready;
  assert.equal(enable.hidden, false); assert.equal(submit.disabled, true);
  await enable.onclick();
  assert.equal(enable.hidden, true); assert.equal(retry.hidden, true); assert.equal(submit.disabled, false);
  assert.match(status.textContent, /Notifikasi aktif/);
  assert.deepEqual(gate.getSubscription(), sub);
});
test('Izin aktif pada login/register langsung menyembunyikan tombol dan menyambungkan otomatis', async () => {
  const { enable, retry, submit, gate } = setup({ initial: 'granted' });
  assert.equal(enable.hidden, true);
  await gate.ready;
  assert.equal(retry.hidden, true); assert.equal(submit.disabled, false);
});
test('Izin aktif langsung menyembunyikan tombol bahkan saat push masih pending', async () => {
  let resolve; const wait = new Promise(r => { resolve = r; });
  const { enable, retry, submit, gate } = setup({ wait });
  await gate.ready;
  const connection = enable.onclick();
  assert.equal(enable.hidden, true); assert.equal(retry.hidden, true); assert.equal(submit.disabled, true);
  resolve(); await connection;
  assert.equal(submit.disabled, false);
});
test('Izin aktif tetapi koneksi gagal: hanya tombol retry terpisah, tidak mengunci permanen', async () => {
  const { enable, retry, status, submit, gate, repair } = setup({ fail: true, initial: 'granted' });
  await gate.ready;
  assert.equal(enable.hidden, true); assert.equal(retry.hidden, false); assert.equal(submit.disabled, true);
  assert.match(status.textContent, /Izin notifikasi aktif.*Sambungan gagal/);
  repair(); await retry.onclick();
  assert.equal(retry.hidden, true); assert.equal(submit.disabled, false);
});
test('Izin dicabut membuat tombol kembali dan login terkunci', async () => {
  const { enable, submit, gate, revoke } = setup({ initial: 'granted' });
  await gate.ready; revoke(); gate.refresh();
  assert.equal(gate.getSubscription(), null); assert.equal(enable.hidden, false); assert.equal(submit.disabled, true);
});
test('Izin diaktifkan di pengaturan situs tersinkron otomatis', async () => {
  const { enable, submit, gate, grant } = setup();
  await gate.ready; grant(); await gate.refresh();
  assert.equal(enable.hidden, true); assert.equal(submit.disabled, false);
});
