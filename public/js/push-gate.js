import { supported, permissionStatus, preparePush, subscription } from './push.js?v=discovery-1';

// Browser permission and delivery readiness are separate states.
export function mountPushGate({ enable, retry, status, submit }, deps = {
  supported, permissionStatus, preparePush, subscription,
  permission: () => Notification.permission,
}) {
  let activeSubscription = null, pending = null, disposed = false;
  const granted = () => deps.supported() && deps.permission() === 'granted';
  function render(message, busy = false) {
    if (disposed) return;
    const allowed = granted();
    const active = Boolean(activeSubscription && allowed);
    enable.hidden = allowed;
    enable.disabled = allowed || busy;
    retry.hidden = !allowed || active || busy;
    retry.disabled = !allowed || active || busy;
    submit.disabled = !active || Boolean(submit.form?.dataset.busy);
    status.textContent = active ? '✓ Notifikasi aktif. Silakan lanjut.' : allowed
      ? '✓ Izin notifikasi aktif. ' + message : message;
  }
  function connect(requestPermission = false) {
    if (pending) return pending;
    activeSubscription = null;
    const task = async () => {
      // Call synchronously before awaiting anything to preserve the user's gesture.
      const result = requestPermission ? deps.subscription(true) : (async () => {
        await deps.preparePush();
        if (granted()) return deps.subscription(false);
        return null;
      })();
      render('Menyiapkan koneksi push…', true);
      try {
        activeSubscription = await result;
        render(deps.permissionStatus());
      } catch (e) { render(e.message); }
    };
    pending = task().finally(() => { pending = null; });
    return pending;
  }
  enable.onclick = retry.onclick = () => connect(true);
  function refresh() {
    if (disposed) return;
    if (!granted()) activeSubscription = null;
    if (pending) { render('Menyiapkan koneksi push…', true); return pending; }
    if (granted() && !activeSubscription) return connect();
    render(deps.permissionStatus());
  }
  // The permission dialog can close before the network subscription finishes.
  // Observe the browser's real permission, not local storage or a fake flag.
  let permissionWatch, timer;
  const onChange = () => { if (!disposed) refresh(); };
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', onChange);
    document.addEventListener('visibilitychange', onChange);
    if (navigator.permissions?.query) navigator.permissions.query({ name: 'notifications' }).then(p => {
      if (!disposed) { permissionWatch = p; p.addEventListener('change', onChange); }
    }).catch(() => {});
    timer = setInterval(() => {
      if (!enable.isConnected) { dispose(); return; }
      // Reflect permission changes immediately, even if subscribe is still pending.
      if (enable.hidden !== granted()) refresh();
    }, 250);
  }
  function dispose() {
    disposed = true;
    if (typeof window !== 'undefined') {
      clearInterval(timer);
      window.removeEventListener('focus', onChange);
      document.removeEventListener('visibilitychange', onChange);
      permissionWatch?.removeEventListener('change', onChange);
    }
  }
  render(deps.permissionStatus());
  const ready = deps.supported() ? connect() : Promise.resolve();
  return { ready, refresh, dispose, getSubscription() {
    if (activeSubscription && granted()) return activeSubscription;
    activeSubscription = null;
    render(deps.permissionStatus(), Boolean(pending));
    return null;
  } };
}
