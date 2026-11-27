import {
  $,
  state,
  h,
  icon,
  busy,
  warn,
  empty,
  api,
  modal,
  closeModal,
  toast,
  formTask,
  formError,
  bindClick,
  bootstrap,
  navigate,
  redraw,
} from './core.js?v=discovery-1';
import { catalogPage, detailPage, stockForm } from './catalog.js?v=discovery-1';
import { chatPage, clearChatState, invitePage } from './chat.js?v=discovery-1';
import { forgotPassword } from './account.js?v=discovery-1';
import { adminPage } from './admin.js?v=discovery-1';
import { socialPage } from './social.js?v=discovery-1';
import { discoveryPage } from './discovery.js?v=discovery-1';
import { profilePage, userAvatar } from './profile.js?v=discovery-1';
import { supported, permissionStatus, preparePush, reconnectPush } from './push.js?v=discovery-1';
import { mountPushGate } from './push-gate.js?v=discovery-1';

let currentPushGate;
let controller,
  ready = false;
const parts = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
function chrome() {
  const [route = ''] = parts(),
    s = state.settings,
    u = state.user;
  const brand =
    '<a class="wordmark" href="#/" aria-label="' +
    h(s.name) +
    ' — beranda">' +
    (s.logo
      ? '<img class="brand-logo" src="' + h(s.logo) + '" alt="">'
      : '<span class="brand-tile" aria-hidden="true">JB</span>') +
    '<span>' +
    h(s.name) +
    '</span></a>';
  const links = [
    ['/', 'store', 'Etalase', ['', 'stok']],
    ['/chat', 'chat', 'Ruang chat', ['chat', 'join']],
    ['/cari-user', 'search', 'Cari user', ['cari-user']],
    ['/milik', 'box', 'Stok saya', ['milik', 'jual', 'edit']],
  ];
  links.push(['/profil', 'user', 'Profil', ['profil']]);
  if (u?.admin) links.push(['/admin', 'settings', 'Admin', ['admin']]);
  const nav = links
    .map(
      ([to, i, label, match]) =>
        '<a href="#' +
        to +
        '" class="' +
        (match.includes(route) ? 'active' : '') +
        '" ' +
        (match.includes(route) ? 'aria-current="page"' : '') +
        '>' +
        icon(i, 17) +
        '<span>' +
        label +
        '</span></a>',
    )
    .join('');
  $('#header').innerHTML =
    brand +
    '<nav class="top-nav" aria-label="Menu utama">' +
    nav +
    '</nav><button data-account class="btn login-btn">' +
    (u?.avatar ? userAvatar(u, 'person-nav') : icon(u ? 'user' : 'external', 16)) +
    '<span>' +
    h(u ? u.name : 'Masuk') +
    '</span></button>';
  $('#mobile-nav').innerHTML = nav;
  bindClick($('#header'), '[data-account]', () => {
    state.afterLogin = null;
    if (u) account();
    else login();
  });
  $('#footer-name').textContent = s.name;
  const favicon = $('link[rel=icon]');
  const iconUrl = s.icon || s.favicon || s.logo || '/site-icon';
  if (favicon.getAttribute('href') !== iconUrl) {
    // Replace rather than reuse the element so Chrome notices an updated icon.
    const next = document.createElement('link');
    next.rel = 'icon';
    if (s.iconType) next.type = s.iconType;
    next.href = iconUrl;
    favicon.replaceWith(next);
  }
  const touch = $('link[rel=apple-touch-icon]');
  if (s.touchIcon && touch.getAttribute('href') !== s.touchIcon) touch.href = s.touchIcon;
  const manifest = $('link[rel=manifest]');
  if (s.manifest && manifest.getAttribute('href') !== s.manifest) manifest.href = s.manifest;
  const description = $('meta[name=description]');
  description.content = s.tagline || s.name;
  const name =
    {
      stok: 'Etalase akun',
      sosial: 'Media sosial',
      chat: 'Ruang chat',
      admin: 'Panel admin',
      jual: 'Pasang stok',
      edit: 'Edit stok',
      milik: 'Stok saya',
      profil: 'Profil saya',
    }[route] || 'Store akun game';
  document.title = s.name + ' · ' + name;
}
function account() {
  const u = state.user;
  const p = modal(
    'Akun saya',
    '<div class="account-card">' + userAvatar(u) + '<div><b>' +
      h(u.name) +
      '</b><small>' +
      h('@' + (u.username || u.name)) + ' · ' + (u.admin ? 'Admin toko' : 'Member') +
      '</small></div></div><div class="menu-list"><a href="#/profil">' + icon('user') + ' Profil saya ' + icon('arrow', 15) + '</a><a href="#/milik">' +
      icon('box') +
      ' Stok saya ' +
      icon('arrow', 15) +
      '</a>' +
      (u.admin
        ? '<a href="#/admin">' + icon('settings') + ' Panel admin ' + icon('arrow', 15) + '</a>'
        : '') +
      '<button data-push-account hidden>' + icon('chat') + ' Aktifkan ulang notifikasi ' + icon('arrow', 15) + '</button>' +
      '<button data-logout>' +
      icon('exit') +
      ' Keluar ' +
      icon('arrow', 15) +
      '</button></div>',
  );
  p.querySelectorAll('a').forEach((a) => (a.onclick = closeModal));
  const pushButton = $('[data-push-account]', p);
  pushButton.disabled = true;
  const syncAccountPush = async (requestPermission = false) => {
    pushButton.disabled = true;
    try {
      await reconnectPush(requestPermission);
      pushButton.hidden = true;
      if (requestPermission) toast('Notifikasi aktif.');
    } catch (e) {
      pushButton.hidden = false;
      pushButton.innerHTML = icon('chat') + (supported() && Notification.permission === 'granted' ? ' Coba lagi koneksi push ' : ' Aktifkan notifikasi ') + icon('arrow', 15);
      if (requestPermission) toast(e.message);
    } finally { pushButton.disabled = false; }
  };
  pushButton.onclick = () => syncAccountPush(true);
  if (supported() && Notification.permission === 'granted') {
    pushButton.hidden = true;
    syncAccountPush();
  } else { pushButton.hidden = false; pushButton.disabled = false; }
  bindClick(p, '[data-logout]', async () => {
    await api('/api/auth/logout', 'POST');
    state.user = null;
    state.afterLogin = null;
    clearChatState();
    closeModal();
    toast('Kamu sudah keluar.');
    navigate('/');
  });
}
function login(register = false, initialUsername = '') {
  currentPushGate?.dispose();
  const p = modal(
    register ? 'Daftar member' : 'Masuk ke toko',
    '<div class="auth-tabs"><button class="' +
      (!register ? 'active' : '') +
      '" data-login>Masuk</button><button class="' +
      (register ? 'active' : '') +
      '" data-register>Daftar</button></div><form class="fields"><label class="field">Username<input name="username" autocomplete="username" required ' +
      (register ? 'minlength="3" pattern="[A-Za-z0-9_]+"' : '') +
      ' maxlength="24" placeholder="Username kamu"></label>' +
      (register
        ? '<label class="field">Gmail<input name="gmail" type="email" autocomplete="email" maxlength="254" required placeholder="nama@gmail.com"></label>'
        : '') +
      '<label class="field">Password<input type="password" name="password" autocomplete="' +
      (register ? 'new-password' : 'current-password') +
      '" ' +
      (register ? 'minlength="8"' : '') +
      ' required placeholder="' +
      (register ? 'Minimal 8 karakter' : 'Password kamu') +
      '"></label>' +
      '<div class="push-gate"><b>Notifikasi wajib</b><small>Untuk pesan grup, chat pribadi, dan chat admin. Isi pesan tidak ditampilkan di layar kunci.</small><p data-push-status role="status"></p><button type="button" class="btn yellow" data-enable-push hidden>Aktifkan notifikasi</button><button type="button" class="btn yellow" data-retry-push hidden>Coba lagi koneksi</button></div>' +
      (!register ? '<button class="btn" type="button" data-forgot>Lupa password?</button>' : '') +
      formError +
      (register ? '<button type="button" class="btn" data-existing-login hidden>Sudah punya akun? Masuk</button>' : '') +
      '<button class="btn ink" type="submit" disabled>' +
      (register ? 'Buat akun' : 'Masuk') +
      icon('arrow', 16) +
      '</button></form>',
  );
  const nameInput = $('input[name=username]', p);
  bindClick(p, '[data-forgot]', () => { currentPushGate?.dispose(); forgotPassword(() => login(false, nameInput.value)); });
  nameInput.value = initialUsername;
  bindClick(p, '[data-login]', () => login(false, nameInput.value));
  bindClick(p, '[data-register]', () => login(true, nameInput.value));
  const pushGate = currentPushGate = mountPushGate({
    enable: $('[data-enable-push]', p),
    retry: $('[data-retry-push]', p),
    status: $('[data-push-status]', p),
    submit: $('[type=submit]', p),
  });
  const form = $('form', p);
  const existingLogin = $('[data-existing-login]', p);
  if (existingLogin) bindClick(p, '[data-existing-login]', () => login(false, nameInput.value));
  formTask(form, async (fd) => {
    if (existingLogin) existingLogin.hidden = true;
    const activeSubscription = pushGate.getSubscription();
    if (!activeSubscription) throw new Error(permissionStatus());
    const response = await api(
      '/api/auth/' + (register ? 'register' : 'login'),
      'POST',
      { ...Object.fromEntries(fd), subscription: activeSubscription },
    ).catch((error) => {
      if (existingLogin && [409, 503].includes(error.status)) existingLogin.hidden = false;
      throw error;
    });
    state.user = response.user;
    const next = state.afterLogin;
    state.afterLogin = null;
    closeModal();
    toast(register && !response.recovered ? 'Akun member berhasil dibuat.' : 'Berhasil masuk ke akunmu.');
    redraw();
    if (next) await next();
  });
  const submitForm = form.onsubmit;
  form.onsubmit = async (event) => {
    await submitForm(event);
    if (!pushGate.getSubscription()) $('[type=submit]', form).disabled = true;
  };
}
function gate(root, route) {
  const descriptions = {
    'cari-user': 'Masuk untuk mencari profil dan menghubungi member.',
    chat: 'Masuk untuk mengobrol, membuat grup, dan mengirim lampiran.',
    join: 'Masuk atau daftar untuk menggunakan Link GB. Undangan tetap terbuka setelah login.',
    jual: 'Masuk untuk memasang akun di etalase.',
    milik: 'Masuk untuk melihat dan mengelola stokmu.',
    profil: 'Masuk untuk mengatur profil, foto, banner dan nama tampilan.',
    admin: 'Masuk dengan akun admin toko.',
    edit: 'Masuk untuk mengubah stok akun.',
  };
  root.innerHTML =
    '<div class="gate">' +
    empty(
      'lock',
      'Masuk dulu, yuk.',
      descriptions[route],
      '<button class="btn ink" data-login>Masuk ' +
        icon('arrow', 16) +
        '</button> <button class="btn" data-register>Daftar member</button>',
    ) +
    '</div>';
  bindClick(root, '[data-login]', () => login());
  bindClick(root, '[data-register]', () => login(true));
}
async function render() {
  if (!ready) return;
  controller?.abort();
  controller = new AbortController();
  const signal = controller.signal;
  closeModal();
  chrome();
  const [route = '', id] = parts();
  const root = document.createElement('div');
  $('#main').replaceChildren(root);
  root.innerHTML = busy();
  try {
    if (['chat', 'join', 'milik', 'jual', 'edit', 'admin', 'profil', 'cari-user'].includes(route) && !state.user) {
      gate(root, route);
      return;
    }
    if (route === 'admin' && !state.user.admin) {
      root.innerHTML = empty(
        'lock',
        'Khusus admin',
        'Menu ini hanya bisa dibuka oleh admin toko.',
        '<a href="#/" class="btn">Kembali ke etalase</a>',
      );
      return;
    }
    if (!route || (route === 'stok' && !id)) await catalogPage(root, { home: !route });
    else if (route === 'sosial') socialPage(root);
    else if (route === 'stok' && id) await detailPage(root, id);
    else if (route === 'cari-user') await discoveryPage(root, signal, id);
    else if (route === 'profil') await profilePage(root, signal);
    else if (route === 'milik') await catalogPage(root, { mine: true });
    else if (route === 'jual' || (route === 'edit' && id)) await stockForm(root, id);
    else if (route === 'chat') await chatPage(root, id, signal);
    else if (route === 'join') invitePage(root, id);
    else if (route === 'admin') await adminPage(root, id || 'stok');
    else
      root.innerHTML = empty(
        'search',
        'Halaman tidak ditemukan',
        'Kembali ke etalase untuk mencari akun.',
        '<a class="btn" href="#/">Ke etalase</a>',
      );
  } catch (e) {
    if (signal.aborted) return;
    root.innerHTML = warn(e) + '<a class="btn" href="#/">Ke etalase</a>';
  }
}
async function start() {
  // Restore the server session before showing login controls.
  try {
    await bootstrap();
    if (supported()) preparePush().then(() => { if (state.user && Notification.permission === 'granted') return reconnectPush(); }).catch(() => {});
    ready = true;
    await render();
  } catch (e) {
    $('#main').innerHTML = warn(e) + '<button class="btn" data-retry>Coba lagi</button>';
    bindClick($('#main'), '[data-retry]', start);
  }
}
window.addEventListener('hashchange', () => {
  window.scrollTo(0, 0);
  render();
});
window.addEventListener('jb-expired', () => {
  clearChatState();
  redraw();
  toast('Sesi sudah berakhir. Masuk lagi untuk melanjutkan.');
});
window.addEventListener('jb-render', render);
window.addEventListener('jb-login', () => login());
$('.skip').onclick = (e) => {
  e.preventDefault();
  $('#main').focus();
};
$('#dialog').addEventListener('close', () => { if (!$('#dialog').open) { currentPushGate?.dispose(); currentPushGate = null; } });
$('#dialog').addEventListener('click', (e) => {
  if (e.target === $('#dialog')) {
    const r = e.target.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      closeModal();
  }
});
start();
