import { api } from './core.js?v=discovery-1';
export const supported = () => window.isSecureContext && 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
export function permissionStatus() {
  if (!window.isSecureContext) return 'Alamat website belum aman (HTTP). Buka domain HTTPS dengan sertifikat valid; IP:port HTTP tidak bisa mengaktifkan notifikasi.';
  if (!supported()) return 'Browser ini tidak mendukung Web Push. Buka di Chrome/Firefox langsung. Pada iPhone, tambahkan website ke Layar Utama lalu buka dari ikon tersebut.';
  if (Notification.permission === 'denied') return 'Izin diblokir. Ketuk ikon pengaturan situs di samping alamat → Izin → Notifikasi → Izinkan. Pastikan notifikasi browser di pengaturan HP juga aktif.';
  if (Notification.permission === 'granted') return 'Perangkat perlu terhubung untuk menerima pesan.';
  return 'Tekan Aktifkan notifikasi, kemudian pilih Izinkan pada dialog browser.';
}
function withTimeout(promise, label, ms = 12000) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(label)), ms); })]).finally(() => clearTimeout(timer));
}
let prepared, pending, subscribing;
export function preparePush() {
  if (!supported()) return Promise.reject(new Error(permissionStatus()));
  if (prepared) return Promise.resolve(prepared);
  if (pending) return pending;
  pending = (async () => {
    const [registration, response] = await Promise.all([
      withTimeout(navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(() => navigator.serviceWorker.ready), 'Service worker belum aktif. Muat ulang situs dan coba lagi.'),
      withTimeout(api('/api/push/key'), 'Server tidak merespons kunci notifikasi. Periksa koneksi dan console server.'),
    ]);
    const publicKey = response?.publicKey;
    if (typeof publicKey !== 'string') throw new Error('Kunci notifikasi dari server tidak tersedia.');
    const padded = publicKey.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - publicKey.length % 4) % 4);
    const key = Uint8Array.from(atob(padded), c => c.charCodeAt(0));
    if (key.length !== 65 || key[0] !== 4) throw new Error('Kunci notifikasi server tidak valid.');
    let sub = await withTimeout(registration.pushManager.getSubscription(), 'Gagal membaca perangkat push. Coba lagi.');
    if (sub) {
      const existing = sub.options.applicationServerKey;
      const bytes = existing && new Uint8Array(existing);
      if (!bytes || bytes.length !== key.length || !key.every((v, i) => bytes[i] === v)) { await sub.unsubscribe(); sub = null; }
    }
    return prepared = { registration, key, sub };
  })().finally(() => { pending = null; });
  return pending;
}
export async function subscription(requestPermission = false) {
  if (!supported()) throw new Error(permissionStatus());
  // Permission must be requested directly from the user's click, before network waits.
  if (requestPermission && Notification.permission === 'default') await Notification.requestPermission();
  if (Notification.permission !== 'granted') throw new Error(permissionStatus());
  const device = prepared || await preparePush();
  // Read current browser state; a cached subscription may have been revoked.
  // Deduplicate requests from login, permission changes and startup.
  if (!subscribing) subscribing = (async () => {
    try {
      let sub = await withTimeout(device.registration.pushManager.getSubscription(), 'Gagal membaca perangkat push. Coba lagi.');
      if (!sub) sub = await withTimeout(device.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: device.key }), 'Layanan push tidak merespons. Periksa internet atau layanan Google Play lalu coba lagi.');
      if (Notification.permission !== 'granted') throw new Error(permissionStatus());
      device.sub = sub;
      return sub.toJSON();
    } catch (e) {
      device.sub = null;
      if (e.name === 'NotAllowedError') throw new Error(Notification.permission === 'granted' ? 'Koneksi push belum diizinkan browser. Tekan Coba lagi koneksi.' : permissionStatus());
      if (e.name === 'AbortError' || e.name === 'NetworkError') throw new Error('Layanan push browser gagal terhubung. Periksa koneksi internet dan coba dari Chrome langsung.');
      throw e;
    }
  })().finally(() => { subscribing = null; });
  return subscribing;
}

export async function reconnectPush(requestPermission = false) {
  const sub = await subscription(requestPermission);
  await api('/api/push/subscribe', 'POST', { subscription: sub });
}
