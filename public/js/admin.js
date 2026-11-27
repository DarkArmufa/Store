import {
  $,
  $$,
  state,
  h,
  icon,
  api,
  modal,
  closeModal,
  toast,
  formTask,
  confirmAction,
  formError,
  fileField,
  readFile,
  bindClick,
  bootstrap,
  redraw,
  warn,
} from './core.js?v=discovery-1';
import { catalogPage } from './catalog.js?v=discovery-1';
import { smtpPage, usersPage } from './account.js?v=discovery-1';
import { socialAdmin } from './social.js?v=discovery-1';

const colors = [
  ['yellow', 'Kuning'],
  ['sky', 'Biru'],
  ['mint', 'Hijau mint'],
  ['coral', 'Jingga'],
  ['lilac', 'Ungu'],
];
const icons = [
  ['gamepad', 'Gamepad'],
  ['cube', 'Kubus'],
  ['shield', 'Perisai'],
  ['flame', 'Api'],
  ['diamond', 'Berlian'],
  ['swords', 'Pedang'],
  ['bolt', 'Petir'],
  ['star', 'Bintang'],
];
function deleteCategory(c) {
  if (!c) return;
  confirmAction('Hapus kategori?', 'Kategori "' + c.name + '" beserta gambarnya akan dihapus. Stok yang masih menggunakan kategori ini harus dipindahkan terlebih dahulu.', 'Hapus kategori', async () => {
    await api('/api/admin/categories/' + encodeURIComponent(c.id), 'DELETE');
    await bootstrap();
    toast('Kategori dihapus.');
    redraw();
  });
}
function editCategory(c) {
  const opts = (items, selected) =>
    items
      .map(
        ([k, v]) =>
          '<option value="' + k + '" ' + (selected === k ? 'selected' : '') + '>' + v + '</option>',
      )
      .join('');
  const p = modal(
    c ? 'Edit kategori' : 'Tambah kategori',
    '<form class="fields"><label class="field">Nama kategori<input name="name" minlength="2" maxlength="36" required value="' +
      h(c?.name) +
      '"></label><div class="pair"><label class="field">Warna panel<select name="color">' +
      opts(colors, c?.color) +
      '</select></label><label class="field">Ikon<select name="icon">' +
      opts(icons, c?.icon) +
      '</select></label></div>' +
      (c
        ? '<label class="check"><input type="checkbox" name="active" ' +
          (c.active ? 'checked' : '') +
          '> Kategori aktif</label><small>Kategori yang diarsipkan tetap tercantum pada stok lama.</small>'
        : '') +
      (c?.image ? '<img class="category-preview" src="' + h(c.image) + '" alt="Gambar kategori saat ini">' : '') +
      fileField('Gambar kategori', 'image', 'PNG, JPG, WebP, atau GIF hingga 2 MB.') +
      (c?.image ? '<label class="check"><input type="checkbox" name="remove-image"> Hapus gambar kategori</label>' : '') +
      formError +
      '<div class="actions"><button class="btn ink" type="submit">Simpan kategori</button>' +
      (c ? '<button class="btn danger" type="button" data-delete-category>' + icon('trash', 16) + ' Hapus kategori</button>' : '') +
      '</div></form>',
  );
  bindClick(p, '[data-delete-category]', () => deleteCategory(c));
  formTask($('form', p), async (fd) => {
    const data = {
      name: fd.get('name'),
      color: fd.get('color'),
      icon: fd.get('icon'),
      active: c ? fd.has('active') : true,
    };
    const picture = await readFile(fd.get('image'), 2);
    if (picture) data.image = picture;
    else if (fd.has('remove-image')) data.image = null;
    await api(c ? '/api/admin/categories/' + c.id : '/api/admin/categories', c ? 'PATCH' : 'POST', data);
    await bootstrap();
    closeModal();
    toast('Kategori tersimpan.');
    redraw();
  });
}
function categories(root) {
  root.innerHTML =
    '<div class="section-head tight"><h2>Kategori stok</h2><button class="btn ink" data-add>' +
    icon('plus', 16) +
    ' Tambah kategori</button></div><div class="category-list">' +
    state.categories
      .map(
        (c) =>
          '<div class="category-row"><span class="cat-icon tag-' +
          h(c.color) +
          '">' +
          (c.image ? '<img class="category-thumb" src="' + h(c.image) + '" alt="">' : icon(c.icon)) +
          '</span><div class="grow"><b>' +
          h(c.name) +
          '</b><small>' +
          (c.active ? 'Aktif' : 'Diarsipkan') +
          '</small></div><div class="category-actions" role="group" aria-label="Aksi kategori"><button type="button" class="btn mini" aria-label="Edit ' +
          h(c.name) +
          '" data-edit="' +
          h(c.id) +
          '">' +
          icon('edit', 15) +
          ' Edit</button><button type="button" class="btn mini danger" data-delete="' + h(c.id) + '" aria-label="Hapus ' + h(c.name) + '">' + icon('trash', 15) + ' Hapus</button></div></div>',
      )
      .join('') +
    (state.categories.length ? '' : '<p class="category-empty">Belum ada kategori. Tambahkan kategori baru untuk mulai.</p>') +
    '</div>';
  bindClick(root, '[data-add]', () => editCategory(null));
  $$('[data-edit]', root).forEach(
    (b) => (b.onclick = () => editCategory(state.categories.find((c) => c.id === b.dataset.edit))),
  );
  $$('[data-delete]', root).forEach(
    (b) => (b.onclick = () => deleteCategory(state.categories.find((c) => c.id === b.dataset.delete))),
  );
}
function identity(root) {
  const s = state.settings;
  const fileRow = (key, label) =>
    '<div class="image-setting">' +
    (s[key] ? '<img class="brand-preview" src="' + h(s[key]) + '" alt="' + label + ' saat ini">' : '') +
    fileField(label, key, 'PNG, JPG, WebP, atau GIF hingga 1 MB.') +
    (s[key]
      ? '<label class="check"><input name="remove-' +
        key +
        '" type="checkbox"> Gunakan ' +
        label.toLowerCase() +
        ' bawaan</label>'
      : '') +
    '</div>';
  root.innerHTML =
    '<div class="section-head tight"><h2>Identitas website</h2></div><form class="fields admin-form"><label class="field">Nama website<input name="name" maxlength="40" minlength="2" required value="' +
    h(s.name) +
    '"></label><label class="field">Deskripsi beranda<textarea name="tagline" maxlength="180" rows="2">' +
    h(s.tagline) +
    '</textarea></label>' +
    fileRow('logo', 'Logo') +
    fileRow('favicon', 'Favicon') +
    formError +
    '<button class="btn ink" type="submit">' +
    icon('check', 17) +
    ' Simpan pengaturan</button></form>';
  formTask($('form', root), async (fd) => {
    const data = { name: fd.get('name'), tagline: fd.get('tagline') };
    for (const key of ['logo', 'favicon']) {
      const f = await readFile(fd.get(key), 1);
      if (f) data[key] = f;
      else if (fd.has('remove-' + key)) data[key] = null;
    }
    await api('/api/admin/site', 'PATCH', data);
    await bootstrap();
    toast('Identitas website diperbarui.');
    redraw();
  });
}
export async function adminPage(root, section = 'stok') {
  const pages = [
    ['stok', 'box', 'Stok akun'],
    ['kategori', 'tag', 'Kategori'],
    ['identitas', 'settings', 'Identitas web'],
    ['sosial', 'users', 'Media sosial'],
    ['user', 'users', 'Kelola user'],
    ['smtp', 'settings', 'SMTP Email'],
  ];
  if (!pages.some((p) => p[0] === section)) section = 'stok';
  root.innerHTML =
    '<div class="section-head"><div><span class="kicker">Pengelolaan toko</span><h1 class="headline">PANEL ADMIN</h1></div></div><nav class="admin-tabs" aria-label="Menu admin">' +
    pages
      .map(
        ([k, i, t]) =>
          '<a class="' +
          (k === section ? 'active' : '') +
          '" href="#/admin/' +
          k +
          '">' +
          icon(i, 17) +
          t +
          '</a>',
      )
      .join('') +
    '</nav><div data-panel></div>';
  const panel = $('[data-panel]', root);
  if (section === 'stok') await catalogPage(panel, { admin: true });
  if (section === 'kategori') categories(panel);
  if (section === 'identitas') identity(panel);
  if (section === 'sosial') await socialAdmin(panel);
  if (section === 'user') await usersPage(panel);
  if (section === 'smtp') await smtpPage(panel);
}
