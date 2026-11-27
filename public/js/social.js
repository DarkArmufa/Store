import { $, $$, state, h, icon, api, modal, closeModal, toast, formTask, confirmAction, formError, bindClick, bootstrap, redraw, empty } from './core.js?v=discovery-1';
import { socialIcons, socialKeys, socialIcon, socialColor } from './social-icons.js?v=discovery-1';

// Only web URLs are rendered as links, even if old database data is malformed.
export function webUrl(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value) || /[\u0000-\u0020\u007f\\]/.test(value)) return null;
  try {
    const u = new URL(value);
    return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password ? u.href : null;
  } catch { return null; }
}
const tile = (key) => `<span class="social-icon tag-${socialColor(key)}">${socialIcon(key)}</span>`;
export function socialCards(links) {
  return links.filter((link) => link.active && webUrl(link.url)).map((link) =>
    `<a class="social-card" href="${h(webUrl(link.url))}" target="_blank" rel="noopener noreferrer">${tile(link.icon)}<span class="social-copy"><b>${h(link.label)}</b>${link.description ? `<small>${h(link.description)}</small>` : ''}</span>${icon('external', 19)}</a>`
  ).join('');
}
export function socialHome() {
  const cards = socialCards(state.socialLinks);
  if (!cards.length) return '';
  return `<section class="social-home"><div class="section-head tight"><div><span class="kicker">Terhubung dengan kami</span><h2>Media sosial</h2></div><a class="btn mini" href="#/sosial">Link bio ${icon('arrow', 15)}</a></div><div class="social-grid">${cards}</div></section>`;
}
export function socialPage(root) {
  const cards = socialCards(state.socialLinks);
  root.innerHTML = `<section class="social-bio"><div class="social-profile">${state.settings.logo ? `<img src="${h(state.settings.logo)}" alt="">` : '<span class="brand-tile">JB</span>'}<span class="kicker">Link bio resmi</span><h1 class="headline">${h(state.settings.name)}</h1><p>${h(state.settings.tagline)}</p></div>${cards ? `<div class="social-stack">${cards}</div>` : empty('users', 'Belum ada link', 'Media sosial akan ditampilkan di sini setelah ditambahkan oleh admin.')}<a class="btn ink" href="#/">${icon('back', 16)} Kembali ke etalase</a></section>`;
}
function removeLink(link) {
  confirmAction('Hapus media sosial?', 'Link "' + link.label + '" akan dihapus dari website.', 'Hapus link', async () => {
    await api('/api/admin/social/' + encodeURIComponent(link.id), 'DELETE');
    await bootstrap();
    toast('Link dihapus.');
    redraw();
  });
}
function editLink(link, links) {
  const initial = link?.icon || 'link';
  const nextOrder = links.length ? Math.min(999999, Math.max(...links.map(l => l.order)) + 10) : 0;
  const p = modal(link ? 'Edit media sosial' : 'Tambah media sosial', `<form class="fields">
    <label class="field">Judul link<input name="label" maxlength="64" required placeholder="Contoh: Channel WA resmi" value="${h(link?.label)}"></label>
    <label class="field">URL tujuan<input name="url" type="url" maxlength="2048" required placeholder="https://..." value="${h(link?.url)}"></label>
    <label class="field">Deskripsi (opsional)<textarea name="description" maxlength="180" rows="2" placeholder="Update stok dan info toko">${h(link?.description)}</textarea></label>
    <fieldset class="social-picker"><legend>Pilih ikon (${socialKeys.length} pilihan)</legend><div class="social-icon-grid">${socialKeys.map(k => `<label class="social-icon-option"><input type="radio" name="icon" value="${k}" ${k === initial ? 'checked' : ''}>${tile(k)}<span>${h(socialIcons[k][0])}</span></label>`).join('')}</div></fieldset>
    <label class="field">Urutan tampil<input type="number" name="order" required min="0" max="999999" step="1" value="${h(link?.order ?? nextOrder)}"><small>Angka kecil tampil lebih dulu.</small></label>
    <label class="check"><input type="checkbox" name="active" ${!link || link.active ? 'checked' : ''}> Tampilkan di website</label>
    ${formError}<div class="actions"><button class="btn ink" type="submit">${icon('check', 17)} Simpan link</button>${link ? `<button class="btn danger" type="button" data-remove>${icon('trash', 17)} Hapus</button>` : ''}</div></form>`);
  bindClick(p, '[data-remove]', () => removeLink(link));
  formTask($('form', p), async (fd) => {
    const data = { label: fd.get('label'), url: fd.get('url'), description: fd.get('description'), icon: fd.get('icon'), order: Number(fd.get('order')), active: fd.has('active') };
    await api(link ? '/api/admin/social/' + encodeURIComponent(link.id) : '/api/admin/social', link ? 'PATCH' : 'POST', data);
    await bootstrap();
    closeModal();
    toast('Media sosial tersimpan.');
    redraw();
  });
}
export async function socialAdmin(root) {
  const { links } = await api('/api/admin/social');
  root.innerHTML = `<div class="section-head tight"><div><h2>Media sosial</h2><p>Kelola semua link bio toko di satu tempat.</p></div><button class="btn ink" data-add>${icon('plus', 16)} Tambah link</button></div>
    <div class="social-admin-tools"><a href="#/sosial" class="btn mini">${icon('external', 16)} Lihat halaman link bio</a><span>${links.filter(l => l.active).length} aktif · ${links.length} total</span></div>
    <div class="category-list">${links.map(link => `<div class="category-row social-admin-row">${tile(link.icon)}<div class="grow social-copy"><b>${h(link.label)}</b><small>${link.active ? 'Aktif' : 'Disembunyikan'} · Urutan ${h(link.order)}</small><small class="social-url">${h(link.url)}</small></div><div class="category-actions"><button class="btn mini" data-edit="${h(link.id)}">${icon('edit', 15)} Edit</button><button class="btn mini danger" data-delete="${h(link.id)}">${icon('trash', 15)} Hapus</button></div></div>`).join('') || '<p class="category-empty">Belum ada media sosial. Tambahkan link pertama.</p>'}</div>
    <section class="social-admin-preview"><h3>Preview link aktif</h3><div class="social-stack">${socialCards(links) || '<p>Link aktif akan muncul di sini.</p>'}</div></section>`;
  bindClick(root, '[data-add]', () => editLink(null, links));
  $$('[data-edit]', root).forEach(b => b.onclick = () => editLink(links.find(l => l.id === b.dataset.edit), links));
  $$('[data-delete]', root).forEach(b => b.onclick = () => removeLink(links.find(l => l.id === b.dataset.delete)));
}
