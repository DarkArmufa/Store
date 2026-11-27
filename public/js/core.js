export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const h = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export const state = {
  user: null,
  settings: { name: 'ARMUFA JB', tagline: '' },
  categories: [],
  socialLinks: [],
  afterLogin: null,
};
export const rupiah = (n) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(n);
export const day = (value) =>
  new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }).format(
    new Date(value),
  );
export const clock = (value) =>
  new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' }).format(new Date(value));
export const sizeLabel = (n) =>
  n >= 1048576
    ? (n / 1048576).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' MB'
    : Math.max(1, Math.ceil(n / 1024)) + ' KB';
export const category = (id) =>
  state.categories.find((c) => c.id === id) || { name: 'Lainnya', color: 'yellow', icon: 'gamepad' };
const paths = {
  store:
    '<path d="M3 9h18l-2-5H5L3 9Zm1 1v10h16V10M9 20v-6h6v6M3 9a3 3 0 0 0 5 2 3 3 0 0 0 4 0 3 3 0 0 0 4 0 3 3 0 0 0 5-2"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  gamepad:
    '<path d="M7 7h10c2 0 3.5 1.4 4 4l1 5c.4 2.6-2.3 4.2-4 2.6l-2.5-2.2h-7L6 18.6C4 20.2 1.6 18.5 2 16l1-5c.5-2.6 2-4 4-4Z"/><path d="M6 12h4m-2-2v4m7-2h.1m3 1.5h.1"/>',
  chat: '<path d="M3 4h18v12H9l-6 5V4Z"/><path d="M7 8h10M7 12h6"/>',
  users:
    '<circle cx="10" cy="8" r="3.3"/><path d="M3 20v-2c0-5 14-5 14 0v2M17 5a3 3 0 0 1 0 6m2 3c2 0 3 2 3 4"/>',
  user: '<circle cx="12" cy="7.5" r="3.5"/><path d="M5 21v-3c0-6 14-6 14 0v3Z"/>',
  shield: '<path d="m12 2 8 3v6c0 5-4 8-8 11-4-3-8-6-8-11V5l8-3Z"/><path d="m8 12 2.5 2.5L16 9"/>',
  flame:
    '<path d="M13 2c1 5-2 6 1 10 1-2 3-3 3-6 5 5 6 14-3 16 1-3-1-5-2-6-1 3-3 3-3 6C0 19 4 10 8 7c0 3 1 4 2 4-1-5 1-7 3-9Z"/>',
  cube: '<path d="m12 2 9 5v10l-9 5-9-5V7l9-5Zm-9 5 9 5 9-5m-9 5v10"/>',
  diamond: '<path d="m7 2 15 5-5 15L2 17 7 2Z"/><path d="m10.5 9 4.5 1.5-1.5 4.5L9 13.5Z"/>',
  swords: '<path d="m3 3 5 1 12 13-3 3L4 8 3 3Zm18 0-5 1-3 4m-5 5-5 4 3 3 5-6M14 20l6-6M4 14l6 6"/>',
  bolt: '<path d="m14 2-11 12h8l-1 8 11-13h-8l1-7Z"/>',
  star: '<path d="m12 2 3 6.4 7 1-5 5 1.2 7-6.2-3.3-6.2 3.3 1.2-7-5-5 7-1L12 2Z"/>',
  search: '<circle cx="10" cy="10" r="6.3"/><path d="m15 15 6 6"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  external: '<path d="M5 19 19 5M7 5h12v12"/>',
  down: '<path d="M12 3v15m-6-6 6 6 6-6"/>',
  back: '<path d="M20 12H5m6-6-6 6 6 6"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  close: '<path d="m5 5 14 14M19 5 5 19"/>',
  send: '<path d="m2 10 20-8-7 20-3-10-10-2Zm10 2 10-10"/>',
  clip: '<path d="m9 13 7-7a3 3 0 0 1 4 4L10 20a5 5 0 1 1-7-7L14 2"/>',
  box: '<path d="M3 8h18v12H3zM2 4h20v4H2zM9 12h6"/>',
  settings:
    '<path d="M3 7h7m4 0h7M3 17h9m4 0h5"/><circle cx="12" cy="7" r="2.5"/><circle cx="14" cy="17" r="2.5"/>',
  edit: '<path d="m4 15 12-12 5 5L9 20l-6 1 1-6Zm10-10 5 5"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  file: '<path d="M5 2h10l4 4v16H5V2Zm9 0v6h5M8 13h8m-8 4h6"/>',
  hash: '<path d="m9 3-3 18M18 3l-3 18M3 9h18M2 15h18"/>',
  tag: '<path d="m3 3 9 1 9 9-8 8-9-9-1-9Z"/><circle cx="8" cy="8" r="1"/>',
  headset:
    '<path d="M4 13V11a8 8 0 0 1 16 0v7a3 3 0 0 1-3 3h-3"/><rect x="2" y="11" width="5" height="7" rx="2"/><rect x="17" y="11" width="5" height="7" rx="2"/>',
  trash: '<path d="M3 6h18M8 6V3h8v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
  image:
    '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1.5"/><path d="m4 17 6-5 3 3 3-4 5 6"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  exit: '<path d="M10 3H4v18h6m1-9h10m-4-4 4 4-4 4"/>',
};
export function icon(name, size = 20) {
  return (
    '<svg class="icon" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    (paths[name] || paths.gamepad) +
    '</svg>'
  );
}
export const empty = (symbol, title, copy, action = '') =>
  '<div class="empty"><span class="empty-icon">' +
  icon(symbol, 30) +
  '</span><h3>' +
  h(title) +
  '</h3><p>' +
  h(copy) +
  '</p>' +
  action +
  '</div>';
export const busy = () => '<p class="loading" role="status">Memuat…</p>';
export const warn = (e) => '<p class="error-msg" role="alert">' + h(e.message || e) + '</p>';
export function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 3400);
}
export async function api(path, method = 'GET', body) {
  const opts = {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  };
  if (method !== 'GET') {
    opts.headers['X-JB-Request'] = '1';
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body || {});
  }
  const res = await fetch(path, opts).catch(() => {
    throw new Error('Koneksi terputus. Coba lagi.');
  });
  const data = await res.json().catch(() => ({ error: 'Server tidak mengirim data yang sesuai.' }));
  if (!res.ok || data.error) {
    if (res.status === 401 && state.user && !path.startsWith('/api/auth/')) {
      state.user = null;
      state.afterLogin = null;
      window.dispatchEvent(new Event('jb-expired'));
    }
    const e = new Error(data.error || 'Permintaan gagal.');
    e.status = res.status;
    throw e;
  }
  return data;
}
export async function bootstrap() {
  Object.assign(state, await api('/api/bootstrap'));
}
export function modal(title, contents) {
  const dialog = $('#dialog'),
    panel = $('#dialog-body');
  panel.innerHTML =
    '<header class="dialog-head"><h2 id="dialog-title">' +
    h(title) +
    '</h2><button class="icon-btn" type="button" data-close aria-label="Tutup">' +
    icon('close') +
    '</button></header>' +
    contents;
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  $('[data-close]', panel).onclick = () => dialog.close();
  if (!dialog.open) dialog.showModal();
  return panel;
}
export const closeModal = () => {
  if ($('#dialog').open) $('#dialog').close();
};
export function formTask(form, action) {
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (form.dataset.busy) return;
    form.dataset.busy = '1';
    const submit = form.querySelector('[type=submit]'),
      error = $('.form-error', form);
    if (submit) submit.disabled = true;
    if (error) error.textContent = '';
    try {
      await action(new FormData(form));
    } catch (ex) {
      if (error) error.textContent = ex.message;
      else toast(ex.message);
    } finally {
      delete form.dataset.busy;
      if (submit) submit.disabled = false;
    }
  };
}
export function bindClick(root, selector, action) {
  const node = $(selector, root);
  if (!node) return;
  node.onclick = async (e) => {
    e.preventDefault();
    try {
      await action(e);
    } catch (ex) {
      toast(ex.message);
    }
  };
}
export const formError = '<p class="form-error" role="alert"></p>';
export const imageAccept = 'image/png,image/jpeg,image/webp,image/gif';
export function fileField(label, name, hint, onlyImage = true) {
  return (
    '<label class="field">' +
    h(label) +
    '<input type="file" name="' +
    h(name) +
    '" ' +
    (onlyImage ? 'accept="' + imageAccept + '"' : '') +
    '><small>' +
    h(hint) +
    '</small></label>'
  );
}
export async function readFile(file, maxMB) {
  if (!(file instanceof File) || (!file.name && !file.size)) return undefined;
  if (!file.size || file.size > maxMB * 1048576)
    throw new Error('Pilih berkas berukuran 1 byte hingga ' + maxMB + ' MB.');
  if (file.name.length > 180) throw new Error('Nama berkas terlalu panjang.');
  const base64 = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Berkas tidak bisa dibaca.'));
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.readAsDataURL(file);
  });
  return { name: file.name, base64 };
}
export const pageLinks = (page, pages) =>
  pages > 1
    ? '<div class="pager"><button class="btn mini" data-page="' +
      (page - 1) +
      '" ' +
      (page <= 1 ? 'disabled' : '') +
      '>← Sebelumnya</button><span>' +
      page +
      ' / ' +
      pages +
      '</span><button class="btn mini" data-page="' +
      (page + 1) +
      '" ' +
      (page >= pages ? 'disabled' : '') +
      '>Berikutnya →</button></div>'
    : '';
export function navigate(path) {
  if (location.hash === '#' + path) redraw();
  else location.hash = path;
}
export const redraw = () => window.dispatchEvent(new Event('jb-render'));
export const askLogin = () => window.dispatchEvent(new Event('jb-login'));
export function confirmAction(title, copy, button, action) {
  const p = modal(
    title,
    '<form class="fields"><p>' +
      h(copy) +
      '</p>' +
      formError +
      '<div class="actions"><button class="btn" data-cancel type="button">Batal</button><button class="btn coral" type="submit">' +
      h(button) +
      '</button></div></form>',
  );
  bindClick(p, '[data-cancel]', closeModal);
  formTask($('form', p), async () => {
    await action();
    closeModal();
  });
}
