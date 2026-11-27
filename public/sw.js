// Activate the updated worker without waiting for all store tabs to close.
self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
async function notificationIcon() {
  try {
    const response = await fetch('/api/notification-brand', { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(4000) });
    if (!response.ok) throw new Error('Brand unavailable');
    const { icon } = await response.json();
    if (typeof icon === 'string' && /^\/media\/site\/(favicon|logo)(\?v=[a-zA-Z0-9_-]+)?$/.test(icon)) return icon;
  } catch { /* offline or unsupported: use bundled icon */ }
  return '/assets/favicon.png';
}
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data?.json() || {}; } catch { /* fallback */ }
  const labels = { group: 'Pesan grup baru', private: 'Chat pribadi baru', admin: 'Chat admin baru' };
  const title = labels[data.kind] || 'Pesan baru';
  const roomId = typeof data.roomId === 'string' && /^[a-zA-Z0-9-]{1,100}$/.test(data.roomId) ? data.roomId : '';
  event.waitUntil((async () => {
    const icon = await notificationIcon();
    await self.registration.showNotification(title, { body: 'Buka website untuk membaca pesan.', icon, tag: roomId ? 'chat-' + roomId : 'chat', data: { path: '/#/chat' + (roomId ? '/' + roomId : '') } });
  })());
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = event.notification.data?.path || '/#/chat';
  const url = new URL(path, self.location.origin).href;
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) {
      if (new URL(client.url).origin === self.location.origin) { await client.navigate(url); return client.focus(); }
    }
    return self.clients.openWindow(url);
  })());
});
