import {
  $,
  $$,
  state,
  h,
  icon,
  rupiah,
  day,
  category,
  busy,
  warn,
  empty,
  api,
  formTask,
  formError,
  bindClick,
  readFile,
  fileField,
  navigate,
  toast,
  pageLinks,
  confirmAction,
} from './core.js?v=discovery-1';
import { startDirect } from './chat.js?v=discovery-1';
import { socialHome } from './social.js?v=discovery-1';

const homeCover = () =>
  '<section class="cover"><div class="cover-art"><img src="/assets/cover.webp" width="1150" height="862" alt="Ilustrasi komik gamer berjaket jingga yang mengulurkan stik game" fetchpriority="high"></div><div class="cover-copy"><span class="slug">' +
  icon('gamepad', 16) +
  ' Stok admin &amp; komunitas</span><h1>JUAL/BELI<br><em>AKUN GAME.</em></h1><p>' +
  h(state.settings.tagline) +
  '</p><div class="actions"><a class="btn ink" href="#/stok">Jelajahi stok ' +
  icon('arrow', 18) +
  '</a><a class="btn paper" href="#/jual">' +
  icon('plus', 17) +
  ' Jual akun</a></div></div></section>';
function catButtons(chosen) {
  const cats = state.categories.filter((c) => c.active);
  return (
    '<div class="cat-rail" aria-label="Filter kategori">' +
    cats
      .map(
        (c) =>
          '<button class="cat cat-' +
          h(c.color) +
          (chosen === c.id ? ' chosen' : '') +
          '" data-cat="' +
          h(c.id) +
          '" aria-pressed="' +
          (chosen === c.id) +
          '"><span class="cat-icon">' +
          (c.image ? '<img class="category-thumb" src="' + h(c.image) + '" alt="" loading="lazy">' : icon(c.icon, 24)) +
          '</span>' +
          h(c.name) +
          '</button>',
      )
      .join('') +
    '</div>'
  );
}
function coverCard(s, big = false) {
  const c = category(s.categoryId);
  const art = s.image
    ? '<img alt="' + h(s.title) + '" src="' + h(s.image) + '" loading="lazy">'
    : '<div class="game-mark">' +
      (c.image ? '<img class="category-art" src="' + h(c.image) + '" alt="" loading="lazy">' : icon(c.icon, big ? 95 : 60)) +
      '</div><span class="cover-game">' +
      h(c.name) +
      '</span>';
  return (
    '<div class="stock-img cat-' +
    h(c.color) +
    (s.image ? ' with-photo' : ' no-photo') +
    '">' +
    art +
    '<span class="stock-status ' +
    (s.status === 'terjual' ? 'sold' : '') +
    '">' +
    h(s.status) +
    '</span></div>'
  );
}
function card(s) {
  const c = category(s.categoryId);
  return (
    '<a class="stock-card" href="#/stok/' +
    h(s.id) +
    '">' +
    coverCard(s) +
    '<div class="card-body"><span class="meta mini-cap">' +
    h(c.name) +
    '</span><h3>' +
    h(s.title) +
    '</h3><strong class="price">' +
    rupiah(s.price) +
    '</strong><div class="card-seller">' +
    icon(s.source === 'admin' ? 'shield' : 'user', 15) +
    ' ' +
    h(s.seller) +
    '<span>' +
    icon('external', 16) +
    '</span></div></div></a>'
  );
}
// Admin controls are outside the stock link to avoid nested interactive elements.
export function adminStockCard(s) {
  return '<div class="stock-moderation">' + card(s) +
    '<div class="stock-moderation-actions"><a class="btn mini" href="#/edit/' + h(s.id) + '">' + icon('edit', 16) + ' Edit</a>' +
    '<button class="btn mini stock-remove" type="button" data-remove-stock="' + h(s.id) + '">' + icon('trash', 16) + ' Hapus</button></div></div>';
}
function confirmStockDelete(s, after) {
  return confirmAction('Hapus postingan ini?', 'Postingan "' + s.title + '" milik ' + s.seller + ' beserta foto akan dihapus permanen dari etalase. Akun penjual tidak ikut dihapus.', 'Hapus postingan', async () => {
    await api('/api/stocks/' + encodeURIComponent(s.id), 'DELETE');
    toast('Postingan berhasil dihapus.');
    await after();
  });
}
export async function catalogPage(root, { home = false, mine = false, admin = false } = {}) {
  const filters = {
    source: mine ? 'mine' : 'all',
    category: '',
    q: '',
    status: mine || admin ? 'all' : 'tersedia',
    sort: 'new',
    page: 1,
  };
  let request = 0,
    delay;
  root.innerHTML =
    (home ? homeCover() + socialHome() : '') +
    (!admin
      ? '<div class="section-head"><div><span class="kicker">' +
        (mine ? 'Lapak pribadi' : 'Katalog game') +
        '</span><' +
        (home ? 'h2' : 'h1') +
        ' class="headline">' +
        (mine ? 'STOK SAYA' : 'ETALASE AKUN') +
        '</' +
        (home ? 'h2' : 'h1') +
        '></div>' +
        (mine
          ? '<a class="btn ink" href="#/jual">' + icon('plus', 17) + ' Pasang stok</a>'
          : '<span class="heading-mark" aria-hidden="true">✦</span>') +
        '</div>'
      : '<div class="section-head tight"><h2>Kelola stok</h2><a class="btn ink" href="#/jual">' +
        icon('plus', 16) +
        ' Stok admin</a></div>') +
    '<section class="catalog"><div data-cats>' +
    catButtons('') +
    '</div><div class="catalog-tools">' +
    (mine
      ? ''
      : '<div class="tabs" aria-label="Sumber stok">' +
        [
          ['all', 'Semua stok'],
          ['admin', 'Dari admin'],
          ['member', 'Dari member'],
        ]
          .map(
            ([v, t]) =>
              '<button class="' +
              (v === 'all' ? 'active' : '') +
              '" data-source="' +
              v +
              '" aria-pressed="' +
              (v === 'all') +
              '">' +
              t +
              '</button>',
          )
          .join('') +
        '</div>') +
    '<div class="search-box">' +
    icon('search', 18) +
    '<input type="search" placeholder="Cari nama akun…" aria-label="Cari nama akun" maxlength="70"></div></div>' +
    '<div class="results-bar"><span data-count role="status"></span><div class="inline-selects"><select data-status aria-label="Status stok"><option value="tersedia">Tersedia</option><option value="terjual">Terjual</option><option value="all">Semua status</option></select><select data-sort aria-label="Urutan stok"><option value="new">Terbaru</option><option value="low">Termurah</option><option value="high">Termahal</option></select></div></div><div data-results>' +
    busy() +
    '</div></section>';
  const results = $('[data-results]', root),
    count = $('[data-count]', root);
  async function load() {
    const version = ++request;
    const q = new URLSearchParams(filters);
    try {
      const data = await api('/api/stocks?' + q);
      if (version !== request || !root.isConnected) return;
      count.textContent =
        data.total + ' stok' + (filters.category ? ' · ' + category(filters.category).name : '');
      if (!data.items.length) {
        const filtered =
          filters.q ||
          filters.category ||
          (!mine && filters.source !== 'all') ||
          filters.status === 'terjual';
        results.innerHTML = filtered
          ? empty(
              'search',
              'Belum ketemu',
              'Coba nama lain atau tampilkan semua stok.',
              '<button class="btn mini" data-reset>Tampilkan semua</button>',
            )
          : empty(
              'box',
              mine ? 'Belum ada stok milikmu' : 'Etalase masih kosong',
              mine
                ? 'Stok yang kamu pasang akan muncul di sini.'
                : 'Pasang akun pertama atau cek lagi nanti.',
              '<a class="btn mini" href="#/jual">' + icon('plus', 15) + ' Pasang stok</a>',
            );
        bindClick(results, '[data-reset]', () => {
          filters.q = '';
          filters.category = '';
          filters.source = mine ? 'mine' : 'all';
          filters.status = 'all';
          filters.page = 1;
          $('input[type=search]', root).value = '';
          $('[data-status]', root).value = 'all';
          paintFilters();
          return load();
        });
      } else {
        results.innerHTML =
          '<div class="stocks-grid">' +
          data.items.map(admin && state.user?.admin ? adminStockCard : card).join('') +
          '</div>' +
          pageLinks(data.page, data.pages);
        if (admin && state.user?.admin) {
          $$('[data-remove-stock]', results).forEach(b => {
            b.onclick = () => {
              const stock = data.items.find(s => s.id === b.dataset.removeStock);
              if (!stock) return;
              confirmStockDelete(stock, async () => {
                if (data.items.length === 1 && filters.page > 1) filters.page--;
                if (root.isConnected) await load();
              });
            };
          });
        }
        $$('[data-page]', results).forEach(
          (b) =>
            (b.onclick = () => {
              filters.page = Number(b.dataset.page);
              load();
              root.querySelector('.catalog').scrollIntoView({ block: 'start' });
            }),
        );
      }
    } catch (e) {
      if (version === request)
        results.innerHTML = warn(e) + '<button class="btn mini" data-retry>Coba lagi</button>';
      bindClick(results, '[data-retry]', load);
    }
  }
  function paintFilters() {
    $$('[data-cat]', root).forEach((b) => {
      const on = b.dataset.cat === filters.category;
      b.classList.toggle('chosen', on);
      b.setAttribute('aria-pressed', on);
    });
    $$('[data-source]', root).forEach((b) => {
      const on = b.dataset.source === filters.source;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on);
    });
  }
  $$('[data-cat]', root).forEach(
    (b) =>
      (b.onclick = () => {
        filters.category = filters.category === b.dataset.cat ? '' : b.dataset.cat;
        filters.page = 1;
        paintFilters();
        load();
      }),
  );
  $$('[data-source]', root).forEach(
    (b) =>
      (b.onclick = () => {
        filters.source = b.dataset.source;
        filters.page = 1;
        paintFilters();
        load();
      }),
  );
  $('[data-status]', root).value = filters.status;
  $('[data-status]', root).onchange = (e) => {
    filters.status = e.target.value;
    filters.page = 1;
    load();
  };
  $('[data-sort]', root).onchange = (e) => {
    filters.sort = e.target.value;
    filters.page = 1;
    load();
  };
  $('input[type=search]', root).oninput = (e) => {
    filters.q = e.target.value;
    filters.page = 1;
    clearTimeout(delay);
    delay = setTimeout(load, 220);
  };
  await load();
}
export async function detailPage(root, id) {
  const { stock: s } = await api('/api/stocks/' + encodeURIComponent(id));
  const mine = state.user?.id === s.ownerId,
    manage = mine || state.user?.admin;
  root.innerHTML =
    '<a class="back" href="#/stok">' +
    icon('back', 16) +
    ' Etalase akun</a><article class="detail"><div>' +
    coverCard(s, true) +
    '</div><div class="detail-copy"><span class="slug tag-' +
    h(category(s.categoryId).color) +
    '">' +
    icon(category(s.categoryId).icon, 16) +
    h(category(s.categoryId).name) +
    '</span><h1>' +
    h(s.title) +
    '</h1><strong class="big-price">' +
    rupiah(s.price) +
    '</strong><div class="byline">' +
    icon(s.source === 'admin' ? 'shield' : 'user', 17) +
    (s.source === 'member' ? '<a class="seller-profile-link" href="#/cari-user/' + h(s.ownerId) + '">' + h(s.seller) + '</a>' : h(s.seller)) +
    ' <span>· ' +
    day(s.createdAt) +
    '</span></div><hr><h3>Deskripsi akun</h3><p class="prose">' +
    h(s.description) +
    '</p><div class="actions">' +
    (!mine ? '<button class="btn ink" data-seller>' + icon('chat', 17) + ' Chat penjual</button>' : '') +
    (manage
      ? '<a class="btn yellow" href="#/edit/' + h(s.id) + '">' + icon('edit', 17) + ' Edit stok</a>'
      : '') +
    (state.user?.admin ? '<button class="btn stock-remove" type="button" data-admin-delete>' + icon('trash', 17) + ' Hapus postingan</button>' : '') +
    '</div></div></article>';
  bindClick(root, '[data-admin-delete]', () => confirmStockDelete(s, () => navigate('/admin/stok')));
  bindClick(root, '[data-seller]', () =>
    startDirect(s.ownerId, true, 'Halo, aku mau tanya soal ' + s.title + ' (' + rupiah(s.price) + ').'),
  );
}
export async function stockForm(root, id) {
  const s = id ? (await api('/api/stocks/' + encodeURIComponent(id))).stock : null;
  if (s && !state.user.admin && s.ownerId !== state.user.id)
    throw new Error('Hanya pemilik stok yang bisa mengubahnya.');
  const cats = state.categories.filter((c) => c.active || c.id === s?.categoryId);
  const back = s ? '#/stok/' + h(s.id) : '#/milik';
  root.innerHTML =
    '<a class="back" href="' +
    back +
    '">' +
    icon('back', 16) +
    ' Kembali</a><div class="form-shell"><span class="kicker">Lapak ' +
    (state.user.admin ? 'admin' : 'member') +
    '</span><h1 class="headline">' +
    (s ? 'EDIT STOK' : 'PASANG STOK') +
    '</h1>' +
    (!cats.length
      ? empty(
          'tag',
          'Kategori belum tersedia',
          'Admin perlu mengaktifkan kategori sebelum stok bisa dipasang.',
        )
      : '<form class="fields"><label class="field">Judul stok<input name="title" required minlength="3" maxlength="90" placeholder="Contoh: Akun survival dengan build kastel" value="' +
        h(s?.title) +
        '"></label><div class="pair"><label class="field">Kategori<select name="categoryId" required>' +
        cats
          .map(
            (c) =>
              '<option value="' +
              h(c.id) +
              '" ' +
              (c.id === s?.categoryId ? 'selected' : '') +
              '>' +
              h(c.name) +
              (c.active ? '' : ' (diarsipkan)') +
              '</option>',
          )
          .join('') +
        '</select></label><label class="field">Harga (Rp)<input type="number" inputmode="numeric" min="1" max="999999999999" step="1" name="price" required value="' +
        h(s?.price) +
        '"></label></div><label class="field">Deskripsi<textarea rows="4" name="description" required minlength="3" maxlength="2400" placeholder="Ceritakan isi akun dan hal yang bisa dinegosiasikan.">' +
        h(s?.description) +
        '</textarea></label>' +
        fileField('Foto stok', 'image', 'PNG, JPG, WebP, atau GIF hingga 3 MB.') +
        (s?.image
          ? '<label class="check"><input type="checkbox" name="removeImage">Hapus foto lama</label>'
          : '') +
        '<label class="field">Status<select name="status"><option value="tersedia">Tersedia</option><option value="terjual" ' +
        (s?.status === 'terjual' ? 'selected' : '') +
        '>Terjual</option></select></label><small>Pasang akun milikmu yang boleh dipindahtangankan. Detail login akun game tidak perlu ditulis di etalase.</small>' +
        formError +
        '<div class="actions"><button class="btn ink" type="submit">' +
        icon(s ? 'check' : 'plus', 17) +
        (s ? 'Simpan perubahan' : 'Terbitkan stok') +
        '</button>' +
        (s
          ? '<button class="btn danger" data-delete type="button">' +
            icon('trash', 16) +
            ' Hapus</button>'
          : '') +
        '</div></form>') +
    '</div>';
  const form = $('form', root);
  if (!form) return;
  bindClick(root, '[data-delete]', () =>
    confirmAction('Hapus stok ini?', s.title + ' akan dihapus dari etalase.', 'Hapus stok', async () => {
      await api('/api/stocks/' + s.id, 'DELETE');
      toast('Stok dihapus.');
      navigate(state.user.admin ? '/admin' : '/milik');
    }),
  );
  formTask(form, async (fd) => {
    const image = await readFile(fd.get('image'), 3);
    const data = {
      title: fd.get('title'),
      description: fd.get('description'),
      categoryId: fd.get('categoryId'),
      price: Number(fd.get('price')),
      status: fd.get('status'),
    };
    if (image) data.image = image;
    else if (fd.has('removeImage')) data.image = null;
    const result = await api(s ? '/api/stocks/' + s.id : '/api/stocks', s ? 'PATCH' : 'POST', data);
    toast(s ? 'Perubahan stok tersimpan.' : 'Stok sudah terbit.');
    navigate('/stok/' + (s?.id || result.stock.id));
  });
}
