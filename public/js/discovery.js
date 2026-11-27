import { $, $$, h, icon, api, busy, warn, empty, bindClick, modal, closeModal, toast, navigate, pageLinks, category, rupiah } from './core.js?v=discovery-1';
import { profileHeader, userAvatar } from './profile.js?v=discovery-1';
import { startDirect } from './chat.js?v=discovery-1';

export function discoveryRows(items) {
  return items.map(u => '<div class="discovery-person"><button type="button" class="member-row" data-view="' + h(u.id) + '">' + userAvatar(u) + '<span class="member-text"><strong>' + h(u.name) + '</strong><small>@' + h(u.username) + '</small></span>' + icon('arrow', 16) + '</button><button type="button" class="btn yellow discovery-chat" data-direct="' + h(u.id) + '" aria-label="Chat private dengan ' + h(u.name) + '">' + icon('chat', 17) + ' Chat</button></div>').join('');
}
export async function openDiscoveredProfile(uid, signal, page = 1) {
  const data = await api('/api/discover/users/' + encodeURIComponent(uid) + '?page=' + page);
  if (signal?.aborted) return;
  const m = data.member;
  const p = modal('Profil pengguna', profileHeader(m) + '<div class="discovery-actions">' + (m.own ? '<button class="btn ink" data-own>Profil saya</button>' : '<button class="btn ink" data-chat>' + icon('chat', 17) + ' Chat Private</button>') + '</div><h3 class="profile-section">Postingan jual akun (' + h(data.total) + ')</h3>' + (data.items.length ? '<div class="discovery-stock-grid">' + data.items.map(s => '<a class="discovery-stock" href="#/stok/' + h(s.id) + '" data-post><span class="discovery-cover">' + (s.image ? '<img alt="" loading="lazy" src="' + h(s.image) + '">' : icon(category(s.categoryId).icon, 32)) + '</span><span class="discovery-stock-copy"><small>' + h(s.status) + ' · ' + h(category(s.categoryId).name) + '</small><strong>' + h(s.title) + '</strong><b>' + h(rupiah(s.price)) + '</b></span></a>').join('') + '</div>' : empty('box', 'Belum ada postingan', 'Pengguna ini belum memasang akun untuk dijual.')) + pageLinks(data.page, data.pages));
  bindClick(p, '[data-chat]', () => startDirect(m.id, true));
  bindClick(p, '[data-own]', () => { closeModal(); navigate('/profil'); });
  $$('[data-post]', p).forEach(a => a.addEventListener('click', closeModal));
  $$('[data-page]', p).forEach(b => b.onclick = () => openDiscoveredProfile(uid, signal, Number(b.dataset.page)).catch(e => toast(e.message)));
}
export async function discoveryPage(root, signal, selected) {
  root.innerHTML = '<section class="discovery-page"><div class="section-head"><div><span class="kicker">★ CONNECT / COMMUNITY</span><h1 class="headline">CARI USER!</h1><p>Temukan penjual dan member lewat nama atau username.</p></div></div><form class="discovery-form search-box" role="search">' + icon('search', 20) + '<input type="search" name="q" maxlength="40" placeholder="Cari nama atau @username…" aria-label="Cari nama atau username" autocomplete="off"><button class="btn ink" type="submit">Cari</button></form><div class="discovery-results" data-results aria-live="polite"></div></section>';
  const form = $('form', root), input = $('input', form), result = $('[data-results]', root);
  let version = 0, timer;
  async function search(page = 1) {
    const v = ++version, term = input.value.trim();
    if (term.replace(/^@/, '').length < 2) { result.innerHTML = empty('search', 'Temukan pengguna', 'Ketik minimal 2 karakter nama atau @username.'); return; }
    result.innerHTML = busy();
    try {
      const data = await api('/api/discover/users?' + new URLSearchParams({ q: term, page }));
      if (signal.aborted || v !== version) return;
      result.innerHTML = data.items.length ? '<p class="kicker">' + h(data.total) + ' pengguna ditemukan</p><div class="member-list">' + discoveryRows(data.items) + '</div>' + pageLinks(data.page, data.pages) : empty('user', 'User tidak ditemukan', 'Coba nama atau username lainnya.');
      $$('[data-view]', result).forEach(b => b.onclick = () => openDiscoveredProfile(b.dataset.view, signal).catch(e => toast(e.message)));
      $$('[data-direct]', result).forEach(b => b.onclick = () => startDirect(b.dataset.direct, true).catch(e => toast(e.message)));
      $$('[data-page]', result).forEach(b => b.onclick = () => search(Number(b.dataset.page)));
    } catch (e) { if (!signal.aborted && v === version) result.innerHTML = warn(e); }
  }
  input.oninput = () => { ++version; clearTimeout(timer); timer = setTimeout(search, 300); };
  form.onsubmit = e => { e.preventDefault(); clearTimeout(timer); search(); };
  signal.addEventListener('abort', () => { clearTimeout(timer); ++version; }, { once: true });
  await search();
  if (selected && !signal.aborted) await openDiscoveredProfile(selected, signal).catch(e => toast(e.message));
}
