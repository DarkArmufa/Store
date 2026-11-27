import {
  $,
  $$,
  state,
  h,
  icon,
  clock,
  day,
  sizeLabel,
  rupiah,
  category,
  busy,
  warn,
  empty,
  api,
  modal,
  closeModal,
  toast,
  navigate,
  askLogin,
  bindClick,
  formTask,
  formError,
  fileField,
  readFile,
  confirmAction,
  pageLinks,
  redraw,
} from './core.js?v=discovery-1';
import { userAvatar, profileHeader } from './profile.js?v=discovery-1';

let tab = 'inbox',
  search = '',
  inboxPage = 1;
const drafts = new Map();
const kinds = { room: 'Room publik', group: 'Grup privat', dm: 'Chat privat' };
const badges = { room: 'hash', group: 'users', dm: 'lock' };
const tabs = [
  ['inbox', 'Inbox'],
  ['room', 'Room'],
  ['group', 'Grup saya'],
  ['dm', 'Privat'],
];
const key = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16).padStart(8, '0')).join(
    '-',
  );
export async function startDirect(target, byId = false, draft = '') {
  if (!state.user) {
    state.afterLogin = () => startDirect(target, byId, draft);
    askLogin();
    return;
  }
  const { room } = await api('/api/chats/direct', 'POST', { target, byId });
  if (draft) drafts.set(room.id, draft);
  tab = 'inbox';
  search = '';
  inboxPage = 1;
  closeModal();
  navigate('/chat/' + room.id);
}
export function clearChatState() {
  drafts.clear();
  tab = 'inbox';
  search = '';
  inboxPage = 1;
}
function avatar(r) {
  const cls = r.adminChat ? 'admin' : r.type;
  return (
    '<span class="avatar av-' +
    h(cls) +
    '">' +
    (r.avatar
      ? '<img alt="" src="' + h(r.avatar) + '">'
      : icon(r.adminChat ? 'headset' : badges[r.type], 20)) +
    '</span>'
  );
}
function editSpace(type, room) {
  const isGroup = type === 'group',
    label = isGroup ? 'grup' : 'room';
  const p = modal(
    room ? 'Pengaturan ' + label : 'Buat ' + label,
    '<form class="fields"><label class="field">Nama ' +
      label +
      '<input name="title" required minlength="2" maxlength="60" value="' +
      h(room?.title) +
      '" placeholder="' +
      (isGroup ? 'Contoh: Builder Minecraft' : 'Nama room publik') +
      '"></label><label class="field">Deskripsi<textarea rows="3" name="description" maxlength="320" placeholder="Topik obrolan">' +
      h(room?.description) +
      '</textarea></label>' +
      fileField('Foto profil', 'avatar', 'PNG, JPG, WebP, atau GIF hingga 2 MB.') +
      (room?.avatar
        ? '<label class="check"><input type="checkbox" name="remove"> Hapus foto saat ini</label>'
        : '') +
      formError +
      '<div class="actions"><button class="btn ink" type="submit">' +
      (room ? 'Simpan perubahan' : 'Buat ' + label) +
      '</button>' +
      (room?.canClose
        ? '<button type="button" class="btn danger" data-close-room>Tutup ' + label + '</button>'
        : '') +
      '</div></form>' + (room && isGroup ? '<div class="group-management-settings"><h3 class="profile-section">Pengelolaan grup</h3><div class="menu-list"><button type="button" data-manage-members>' + icon('users') + ' Kelola anggota & admin ' + icon('arrow',16) + '</button>' + (room.owner ? '<button type="button" data-transfer-owner>' + icon('shield') + ' Pindah pemilik grup ' + icon('arrow',16) + '</button>' : '') + '<button type="button" data-settings-invite>' + icon('external') + ' Link GB ' + icon('arrow',16) + '</button></div></div>' : ''),
  );
  if (room && isGroup) {
    bindClick(p, '[data-manage-members]', () => manageGroupMembers(room));
    bindClick(p, '[data-transfer-owner]', () => manageGroupMembers(room, 1, true));
    bindClick(p, '[data-settings-invite]', () => inviteSettings(room));
  }
  formTask($('form', p), async (fd) => {
    const data = { type, title: fd.get('title'), description: fd.get('description') };
    const file = await readFile(fd.get('avatar'), 2);
    if (file) data.avatar = file;
    else if (fd.has('remove')) data.avatar = null;
    const result = await api(
      room ? '/api/chats/' + room.id : '/api/chats',
      room ? 'PATCH' : 'POST',
      data,
    );
    closeModal();
    toast(room ? 'Pengaturan tersimpan.' : 'Percakapan dibuat.');
    tab = 'inbox';
    inboxPage = 1;
    search = '';
    navigate('/chat/' + (room?.id || result.room.id));
  });
  if (room)
    bindClick(p, '[data-close-room]', () =>
      confirmAction(
        'Tutup ' + label + '?',
        'Riwayat dan lampiran di ' + room.title + ' akan berhenti bisa diakses oleh anggota.',
        'Tutup ' + label,
        async () => {
          await api('/api/chats/' + room.id, 'DELETE');
          toast('Percakapan ditutup.');
          navigate('/chat');
        },
      ),
    );
}
function newDirect() {
  const p = modal(
    'Chat privat',
    '<a class="btn yellow" href="#/cari-user">' + icon('search', 17) + ' Cari user lewat nama atau username</a><form class="fields"><label class="field">Username tujuan<input name="target" minlength="3" maxlength="24" required autocomplete="off" placeholder="Username member"></label>' +
      formError +
      '<button class="btn ink" type="submit">' +
      icon('chat', 17) +
      ' Buka chat</button></form>',
  );
  formTask($('form', p), (fd) => startDirect(fd.get('target')));
}
function inviteUrl(token) {
  return location.origin + '/#/join/' + token;
}
async function inviteSettings(r) {
  const path = '/api/chats/' + encodeURIComponent(r.id) + '/invite';
  const { token } = await api(path, 'POST', { action: 'get' });
  const p = modal('Link GB · ' + r.title,
    '<div class="fields"><p>Grup privat. Bagikan link ini hanya kepada orang yang ingin kamu undang.</p>' +
    '<label class="field">Link undangan<input readonly data-invite-url value="' + h(inviteUrl(token)) + '"></label>' +
    '<button class="btn ink" type="button" data-copy-invite>' + icon('external', 16) + ' Salin Link GB</button>' +
    '<button class="btn danger" type="button" data-reset-invite>Reset Link GB</button>' +
    '<small class="muted">Reset membuat link baru dan langsung membuat link lama expired. Anggota yang sudah bergabung tetap ada.</small>' +
    '<p class="form-error" role="alert" data-invite-error></p></div>');
  const input = $('[data-invite-url]', p);
  const reset = $('[data-reset-invite]', p);
  const copy = $('[data-copy-invite]', p);
  let confirming = false;
  input.onclick = () => input.select();
  bindClick(p, '[data-copy-invite]', async () => {
    try { await navigator.clipboard.writeText(input.value); toast('Link GB disalin.'); }
    catch { input.select(); toast('Salin link dari kolom undangan.'); }
  });
  bindClick(p, '[data-reset-invite]', async () => {
    if (!confirming) {
      confirming = true;
      reset.textContent = 'Konfirmasi reset link lama';
      return;
    }
    reset.disabled = copy.disabled = true;
    $('[data-invite-error]', p).textContent = '';
    try {
      const next = await api(path, 'POST', { action: 'reset' });
      input.value = inviteUrl(next.token);
      toast('Link GB baru dibuat. Link lama expired.');
    } catch (e) { $('[data-invite-error]', p).textContent = e.message; }
    finally { confirming = false; reset.disabled = copy.disabled = false; reset.textContent = 'Reset Link GB'; }
  });
}
function pasteInvite() {
  const p = modal('Gabung lewat Link GB',
    '<form class="fields"><label class="field">Link undangan<input name="link" required maxlength="2048" placeholder="https://.../#/join/..."></label>' +
    formError + '<button class="btn ink" type="submit">Lanjutkan</button></form>');
  formTask($('form', p), async (fd) => {
    const value = String(fd.get('link')).trim();
    let parsed;
    try { parsed = new URL(value); } catch { throw new Error('Masukkan Link GB yang lengkap.'); }
    const match = /^#\/join\/([A-Za-z0-9_-]{43})$/.exec(parsed.hash);
    if (!match || parsed.origin !== location.origin || parsed.pathname !== '/') throw new Error('Gunakan Link GB dari website ini.');
    closeModal(); navigate('/join/' + match[1]);
  });
}
export function invitePage(root, token) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token || '')) {
    root.innerHTML = empty('lock', 'Link GB tidak valid', 'Minta link terbaru dari pengelola grup.', '<a href="#/chat" class="btn">Kembali</a>');
    return;
  }
  root.innerHTML = '<div class="gate">' + empty('lock', 'Undangan grup privat',
    'Gabung jika kamu ingin menjadi anggota grup ini. Link yang sudah direset tidak dapat digunakan lagi.',
    '<form class="fields">' + formError + '<button class="btn ink" type="submit">Gabung grup</button><a class="btn" href="#/chat">Batal</a></form>') + '</div>';
  formTask($('form', root), async () => {
    const { room } = await api('/api/group-invites/join', 'POST', { token });
    tab = 'group'; search = ''; inboxPage = 1;
    toast('Kamu sudah bergabung.');
    // Replace invite URL so the token is not left as the current history entry.
    location.replace('#/chat/' + room.id);
  });
}
function newChat() {
  const p = modal(
    'Mulai percakapan',
    '<div class="menu-list"><button data-new="dm">' +
      icon('lock') +
      ' Chat privat ' +
      icon('arrow', 16) +
      '</button><button data-new="group">' +
      icon('users') +
      ' Buat grup privat ' +
      icon('arrow', 16) +
      '</button><button data-new="join">' + icon('external') + ' Gabung lewat Link GB ' + icon('arrow', 16) + '</button>' +
      (state.user.admin
        ? '<button data-new="room">' +
          icon('hash') +
          ' Buat room publik ' +
          icon('arrow', 16) +
          '</button>'
        : '<button data-new="admin">' +
          icon('headset') +
          ' Chat admin ' +
          icon('arrow', 16) +
          '</button>') +
      '</div>',
  );
  bindClick(p, '[data-new=dm]', newDirect);
  bindClick(p, '[data-new=group]', () => editSpace('group'));
  bindClick(p, '[data-new=join]', pasteInvite);
  bindClick(p, '[data-new=room]', () => editSpace('room'));
  bindClick(p, '[data-new=admin]', () => startDirect('@admin', true));
}
function memberBadge(m) {
  return (m.owner ? 'Pemilik grup' : m.groupAdmin ? 'Admin grup' : 'Member') + (m.admin ? ' · Admin toko' : '') + (m.own ? ' · Kamu' : '');
}
const groupActionLabels = { promote: 'Jadikan admin', demote: 'Hapus jabatan admin', kick: 'Kick', transfer: 'Pindah pemilik' };
export function manageMemberRows(members, transferOnly = false) {
  return members.map((m, i) => {
    const actions = (transferOnly ? ['transfer'] : ['promote','demote','kick']).filter(a => m.actions?.[a] && (m.available || a === 'kick' || a === 'demote'));
    return '<div class="group-manage-row"><div class="group-manage-person">' + userAvatar(m) + '<span class="member-text"><strong>' + h(m.name) + '</strong><small>' + h('@' + (m.username || m.name) + ' · ' + memberBadge(m)) + '</small></span></div>' +
      (actions.length ? '<div class="group-manage-actions">' + actions.map(a => '<button type="button" class="btn mini ' + (a === 'kick' || a === 'demote' ? 'danger' : 'ink') + '" data-group-action="' + a + '" data-member-index="' + i + '">' + groupActionLabels[a] + '</button>').join('') + '</div>' : '') + '</div>';
  }).join('');
}
async function manageGroupMembers(r, page = 1, transferOnly = false) {
  const path = '/api/chats/' + encodeURIComponent(r.id);
  const { room: current } = await api(path);
  if (!current.manage || (transferOnly && !current.owner)) throw new Error('Izin pengelolaan grup sudah berubah.');
  const result = await api(path + '/members?page=' + page);
  const p = modal(transferOnly ? 'Pindah pemilik grup' : 'Kelola anggota & admin',
    '<div class="fields"><button class="btn" type="button" data-back-settings>' + icon('back',16) + ' Pengaturan grup</button><p>' + (transferOnly ? 'Pilih anggota yang akan menjadi pemilik baru. Kamu akan menjadi member biasa. Hanya pemilik grup yang bisa memindahkan kepemilikan.' : 'Admin grup dapat mengangkat admin lain, mencabut jabatan admin, dan kick anggota. Pemilik tidak dapat dikick.') + '</p><div class="member-list">' + manageMemberRows(result.members, transferOnly) + '</div>' + pageLinks(result.page, result.pages) + '</div>');
  bindClick(p, '[data-back-settings]', () => editSpace('group', current));
  $$('[data-page]',p).forEach(b => b.onclick = () => manageGroupMembers(current, Number(b.dataset.page), transferOnly).catch(e => toast(e.message)));
  $$('[data-group-action]',p).forEach(b => b.onclick = () => {
    const m = result.members[Number(b.dataset.memberIndex)], action = b.dataset.groupAction;
    const notes = { promote: ' akan mendapatkan hak pengelolaan anggota dan admin grup.', demote: ' tetap menjadi anggota biasa.', kick: ' akan dikeluarkan dari grup dan harus memakai Link GB aktif untuk bergabung kembali.', transfer: ' akan menjadi pemilik baru. Kamu kehilangan hak pemilik dan menjadi member biasa.' };
    confirmAction(groupActionLabels[action] + '?', m.name + notes[action], groupActionLabels[action], async () => {
      await api(path + '/members/' + encodeURIComponent(m.id) + '/manage', 'POST', { action });
      toast('Pengaturan anggota berhasil diperbarui.');
      navigate('/chat/' + current.id);
    });
  });
}
async function groupMembers(r, signal, page = 1) {
  const result = await api('/api/chats/' + encodeURIComponent(r.id) + '/members?page=' + page);
  if (signal.aborted) return;
  const p = modal('Info grup', '<div class="group-info">' + avatar(r) + '<div><h3>' + h(r.title) + '</h3><small>' + h(result.total) + ' anggota · Grup privat</small></div></div>' +
    (r.description ? '<p class="profile-desc">' + h(r.description) + '</p>' : '') + '<h3 class="profile-section">Anggota grup</h3>' +
    '<div class="member-list">' + result.members.map((m, i) => '<button class="member-row" type="button" data-member="' + i + '" ' + (m.available ? '' : 'disabled') + '>' + userAvatar(m) + '<span class="member-text"><strong>' + h(m.name) + '</strong><small>' + h('@' + (m.username || m.name) + ' · ' + memberBadge(m)) + '</small></span>' + icon('arrow', 16) + '</button>').join('') + '</div>' + pageLinks(result.page, result.pages));
  $$('[data-member]', p).forEach(b => { b.onclick = () => memberProfile(r, result.members[Number(b.dataset.member)].id, signal, page).catch(e => toast(e.message)); });
  $$('[data-page]', p).forEach(b => { b.onclick = () => groupMembers(r, signal, Number(b.dataset.page)).catch(e => toast(e.message)); });
}
async function memberProfile(r, uid, signal, memberPage, page = 1) {
  const path = '/api/chats/' + encodeURIComponent(r.id) + '/members/' + encodeURIComponent(uid);
  return showChatProfile(path, signal, () => groupMembers(r, signal, memberPage), page);
}
async function chatProfile(r, uid, signal, message = '', page = 1) {
  const path = '/api/chats/' + encodeURIComponent(r.id) + '/profile/' + encodeURIComponent(uid);
  return showChatProfile(path, signal, null, page, message);
}
async function showChatProfile(path, signal, back, page = 1, message = '') {
  const query = new URLSearchParams({ page });
  if (message) query.set('message', message);
  const result = await api(path + '?' + query);
  if (signal.aborted) return;
  const m = result.member;
  const p = modal('Profil pengguna', profileHeader(m, memberBadge(m)) +
    '<div class="actions">' + (back ? '<button class="btn" type="button" data-back-members>' + icon('back', 16) + ' Anggota</button>' : '') +
    (!m.own ? '<button class="btn ink" type="button" data-profile-chat>' + icon('chat', 17) + ' Chat private</button>' : '<button class="btn ink" type="button" data-own-profile>' + icon('edit', 17) + ' Profil saya</button>') + '</div>' +
    '<h3 class="profile-section">Akun yang dijual (' + h(result.total) + ')</h3>' +
    (result.items.length ? '<div class="profile-stocks">' + result.items.map(s => '<a class="member-row" href="#/stok/' + h(s.id) + '" data-profile-stock><span class="avatar av-group">' + (s.image ? '<img alt="" src="' + h(s.image) + '" loading="lazy">' : icon(category(s.categoryId).icon)) + '</span><span class="member-text"><strong>' + h(s.title) + '</strong><small>' + h(category(s.categoryId).name) + ' · ' + h(s.status) + '</small><b>' + h(rupiah(s.price)) + '</b></span>' + icon('arrow', 16) + '</a>').join('') + '</div>' : empty('box', 'Belum ada stok', 'Pengguna ini belum memasang akun untuk dijual.')) + pageLinks(result.page, result.pages));
  if (back) bindClick(p, '[data-back-members]', back);
  bindClick(p, '[data-own-profile]', () => { closeModal(); navigate('/profil'); });
  bindClick(p, '[data-profile-chat]', () => startDirect(m.id, true));
  $$('[data-profile-stock]', p).forEach(a => a.addEventListener('click', closeModal));
  $$('[data-page]', p).forEach(b => { b.onclick = () => showChatProfile(path, signal, back, Number(b.dataset.page), message).catch(e => toast(e.message)); });
}
function attachment(a) {
  if (!a) return '';
  const thumb = a.type.startsWith('image/')
    ? '<img loading="lazy" class="chat-photo" alt="' + h(a.name) + '" src="' + h(a.url) + '">'
    : '';
  return (
    '<div class="attachment">' +
    (thumb ? '<a href="' + h(a.url) + '" target="_blank" rel="noopener">' + thumb + '</a>' : '') +
    '<a class="file-link" href="' +
    h(a.url) +
    '" download="' +
    h(a.name) +
    '">' +
    icon('file', 16) +
    '<span>' +
    h(a.name) +
    '<small>' +
    sizeLabel(a.size) +
    '</small></span>' +
    icon('down', 15) +
    '</a></div>'
  );
}
export function messagesHtml(items) {
  let lastDay = '';
  return items
    .map((m) => {
      const date = day(m.at),
        sep = date !== lastDay ? '<div class="day-sep">' + h(date) + '</div>' : '';
      lastDay = date;
      return (
        sep +
        '<article class="message ' +
        (m.own ? 'own' : '') +
        '"><div class="msg-head"><button class="message-profile" type="button" data-message-profile="' + h(m.id) + '" aria-label="Lihat profil ' + h(m.name) + '">' + userAvatar(m, 'person-message') + '<b>' +
        h(m.own ? 'Kamu' : m.name) +
        '</b></button>' +
        (m.admin ? '<span class="role-tag">Admin</span>' : '') +
        '</div><div class="bubble">' +
        (m.text ? '<p>' + h(m.text) + '</p>' : '') +
        attachment(m.attachment) +
        '</div><div class="msg-foot"><time>' +
        clock(m.at) +
        '</time>' +
        (m.canDelete
          ? '<button aria-label="Hapus pesan" title="Hapus pesan" data-remove="' +
            h(m.id) +
            '">' +
            icon('trash', 12) +
            '</button>'
          : '') +
        '</div></article>'
      );
    })
    .join('');
}
async function thread(canvas, roomId, signal) {
  const { room: r } = await api('/api/chats/' + encodeURIComponent(roomId));
  if (signal.aborted) return;
  const subtitle = [kinds[r.type], r.type === 'group' ? r.count + ' anggota' : '']
    .filter(Boolean)
    .join(' · ');
  canvas.innerHTML =
    '<header class="thread-head"><a class="icon-btn mobile-back" href="#/chat" aria-label="Kembali ke daftar">' +
    icon('back') +
    '</a>' +
    (r.type === 'dm' && r.peerId ? '<button class="thread-avatar-button" type="button" data-peer-profile aria-label="Lihat profil lawan chat">' + avatar(r) + '</button>' : avatar(r)) +
    (r.type === 'group' ? '<button class="grow thread-info" type="button" data-group-info aria-label="Lihat info dan anggota grup"><span class="thread-title">' + h(r.title) + '</span><small>' + h(subtitle) + ' · Lihat anggota</small></button>' : r.type === 'dm' && r.peerId ? '<button class="grow thread-info" type="button" data-peer-profile aria-label="Lihat profil lawan chat"><span class="thread-title">' + h(r.title) + '</span><small>' + h(subtitle) + ' · Lihat profil</small></button>' : '<div class="grow"><h2>' + h(r.title) + '</h2><small>' + h(subtitle) + '</small></div>') +
    (r.manage
      ? '<button class="icon-btn" title="Pengaturan percakapan" aria-label="Pengaturan percakapan" data-edit>' +
        icon('settings') +
        '</button>'
      : '') +
    (r.type === 'group' && r.joined && !r.owner
      ? '<button class="icon-btn" title="Keluar grup" aria-label="Keluar grup" data-leave>' +
        icon('exit') +
        '</button>'
      : '') +
    '</header>' +
    (r.description ? '<p class="room-desc">' + h(r.description) + '</p>' : '') +
    (r.type === 'group' && r.manage ? '<div class="group-invite-bar"><small>' + icon('lock', 15) + ' Grup privat</small><button class="btn mini" data-invite>' + icon('external', 15) + ' Link GB</button></div>' : '') +
    '<div class="thread-body"></div>';
  bindClick(canvas, '[data-group-info]', () => groupMembers(r, signal));
  $$('[data-peer-profile]', canvas).forEach(b => { b.onclick = () => chatProfile(r, r.peerId, signal).catch(e => toast(e.message)); });
  bindClick(canvas, '[data-edit]', () => editSpace(r.type, r));
  bindClick(canvas, '[data-invite]', () => inviteSettings(r));
  bindClick(canvas, '[data-leave]', () =>
    confirmAction(
      'Keluar dari grup?',
      'Untuk bergabung kembali, gunakan Link GB yang masih aktif.',
      'Keluar grup',
      async () => {
        await api('/api/chats/' + r.id + '/membership', 'POST', { action: 'leave' });
        navigate('/chat');
      },
    ),
  );
  const section = $('.thread-body', canvas);
  section.innerHTML =
    '<div class="chat-scroll" aria-label="Riwayat pesan"><div data-older></div><div data-history>' +
    busy() +
    '</div></div><div class="connection" role="status"></div><form class="compose"><div class="file-preview" hidden></div><div class="compose-row"><label class="icon-btn file-pick" title="Lampirkan foto atau file">' +
    icon('clip') +
    '<input type="file" name="file" aria-label="Lampirkan foto atau file"></label><textarea name="text" maxlength="3000" rows="1" placeholder="Tulis pesan…" aria-label="Isi pesan"></textarea><button class="btn ink" type="submit" aria-label="Kirim pesan">' +
    icon('send', 18) +
    '<span>Kirim</span></button></div>' +
    formError +
    '</form>';
  const scroller = $('.chat-scroll', section),
    history = $('[data-history]', section),
    older = $('[data-older]', section),
    status = $('.connection', section);
  const form = $('form', section),
    input = form.elements.text,
    fileInput = form.elements.file;
  input.value = drafts.get(r.id) || '';
  let items = [],
    more = false,
    loading = false,
    nonce = key(),
    initial = true;
  const nearBottom = () => scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 70;
  // Delegated handler remains valid after polling replaces the message markup.
  history.addEventListener('click', e => {
    const b = e.target.closest('[data-message-profile]');
    if (!b || signal.aborted) return;
    const m = items.find(item => item.id === b.dataset.messageProfile);
    if (m?.senderId) chatProfile(r, m.senderId, signal, m.id).catch(err => toast(err.message));
  });
  const signature = rows => JSON.stringify(rows.map(m => [m.id, m.name, m.avatar, m.canDelete]));
  function paint(anchor, pin) {
    const oldHeight = scroller.scrollHeight,
      oldTop = scroller.scrollTop;
    older.innerHTML = more
      ? '<button class="btn mini older" type="button">Pesan sebelumnya</button>'
      : '';
    if (more) bindClick(older, 'button', () => load(true));
    history.innerHTML = items.length
      ? messagesHtml(items)
      : empty('chat', 'Mulai obrolan', 'Kirim pesan pertama di percakapan ini.');
    $$('[data-remove]', history).forEach((b) =>
      bindClick(b.parentElement, '[data-remove]', () => {
        confirmAction(
          'Hapus pesan?',
          'Pesan dan lampirannya akan dihapus dari percakapan ini.',
          'Hapus pesan',
          async () => {
            await api('/api/chats/' + r.id + '/messages/' + b.dataset.remove, 'DELETE');
            items = items.filter((m) => m.id !== b.dataset.remove);
            paint(false, false);
          },
        );
      }),
    );
    if (pin) scroller.scrollTop = scroller.scrollHeight;
    else if (anchor) scroller.scrollTop = oldTop + scroller.scrollHeight - oldHeight;
    if (pin)
      for (const img of $$('img', history)) {
        img.addEventListener(
          'load',
          () => {
            if (nearBottom() || scroller.scrollTop === 0) scroller.scrollTop = scroller.scrollHeight;
          },
          { once: true },
        );
      }
  }
  async function load(previous = false) {
    if (loading || signal.aborted) return;
    loading = true;
    try {
      const suffix = previous && items.length ? '?before=' + encodeURIComponent(items[0].id) : '';
      const data = await api('/api/chats/' + r.id + '/messages' + suffix);
      if (signal.aborted) return;
      status.textContent = '';
      const pin = initial || nearBottom(),
        oldIds = signature(items);
      let next = data.items,
        hasMore = data.more;
      if (previous) {
        next = [...data.items, ...items];
      } else if (
        items.length &&
        data.more &&
        data.items.length &&
        items.some((m) => m.id === data.items[0].id)
      ) {
        const earlier = items.filter((m) => m.id < data.items[0].id);
        if (earlier.length) {
          next = [...earlier, ...data.items];
          hasMore = more;
        }
      }
      const changed = initial || more !== hasMore || signature(next) !== oldIds;
      items = next;
      more = hasMore;
      if (changed) paint(previous, pin && !previous);
      initial = false;
    } catch (e) {
      if (signal.aborted) return;
      status.textContent = e.message;
      if (initial) history.innerHTML = '';
      if (e.status === 401 || e.status === 403 || e.status === 404) {
        history.replaceChildren();
        older.replaceChildren();
        form.hidden = true;
      }
    } finally {
      loading = false;
    }
  }
  input.oninput = () => {
    nonce = key();
    drafts.set(r.id, input.value);
  };
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  };
  function showFile() {
    const file = fileInput.files[0],
      p = $('.file-preview', form);
    p.hidden = !file;
    if (file) {
      p.innerHTML =
        icon('clip', 15) +
        '<span>' +
        h(file.name) +
        ' · ' +
        sizeLabel(file.size) +
        '</span><button class="icon-btn" type="button" aria-label="Lepas lampiran">' +
        icon('close', 14) +
        '</button>';
      bindClick(p, 'button', () => {
        fileInput.value = '';
        nonce = key();
        showFile();
      });
    }
  }
  fileInput.onchange = () => {
    nonce = key();
    showFile();
  };
  formTask(form, async (fd) => {
    const file = await readFile(fd.get('file'), 3),
      text = String(fd.get('text') || '').trim();
    if (!text && !file) throw new Error('Tulis pesan atau pilih berkas dulu.');
    input.readOnly = true;
    fileInput.disabled = true;
    try {
      await api('/api/chats/' + r.id + '/messages', 'POST', { nonce, text, file });
      drafts.delete(r.id);
      if (signal.aborted) return;
      input.value = '';
      fileInput.value = '';
      showFile();
      nonce = key();
      await load();
      scroller.scrollTop = scroller.scrollHeight;
      input.focus();
    } finally {
      input.readOnly = false;
      fileInput.disabled = false;
    }
  });
  await load();
  if (signal.aborted) return;
  const timer = setInterval(() => {
    if (!document.hidden) load();
  }, 2500);
  signal.addEventListener('abort', () => clearInterval(timer), { once: true });
}
export async function chatPage(root, roomId, signal, adminPanel = false) {
  root.innerHTML =
    (adminPanel
      ? ''
      : '<div class="section-head"><div><span class="kicker">Komunitas</span><h1 class="headline">RUANG CHAT</h1></div></div>') +
    '<div class="messenger ' +
    (roomId ? 'has-selection' : '') +
    '"><aside class="inbox"><div class="inbox-head"><h2>Percakapan</h2><button class="icon-btn yellow" data-new aria-label="Mulai percakapan" title="Mulai percakapan">' +
    icon('plus', 19) +
    '</button></div><div class="inbox-search search-box">' +
    icon('search', 16) +
    '<input type="search" maxlength="60" aria-label="Cari percakapan" placeholder="Cari percakapan…" value="' +
    h(search) +
    '"></div><a class="btn discovery-inbox-link" href="#/cari-user">' + icon('search', 16) + ' Cari user baru</a><div class="chat-tabs">' +
    tabs
      .map(
        ([k, t]) =>
          '<button data-tab="' +
          k +
          '" aria-pressed="' +
          (k === tab) +
          '" class="' +
          (k === tab ? 'active' : '') +
          '">' +
          t +
          '</button>',
      )
      .join('') +
    '</div><div class="room-list">' +
    busy() +
    '</div>' +
    (!state.user.admin
      ? '<button class="support-btn" data-support>' +
        icon('headset', 18) +
        ' Chat admin ' +
        icon('arrow', 15) +
        '</button>'
      : '') +
    '</aside><section class="thread">' +
    busy() +
    '</section></div>';
  const list = $('.room-list', root),
    canvas = $('.thread', root);
  let version = 0,
    delay;
  bindClick(root, '[data-new]', newChat);
  bindClick(root, '[data-support]', () => startDirect('@admin', true));
  async function refresh() {
    const v = ++version;
    try {
      const data = await api('/api/chats?' + new URLSearchParams({ tab, q: search, page: inboxPage }));
      if (signal.aborted || v !== version) return;
      list.innerHTML =
        (data.rooms.length
          ? data.rooms
              .map(
                (r) =>
                  '<a class="room-link ' +
                  (roomId === r.id ? 'selected' : '') +
                  '" href="#/chat/' +
                  h(r.id) +
                  '">' +
                  avatar(r) +
                  '<div><strong>' +
                  h(r.title) +
                  '</strong><small>' +
                  h(kinds[r.type]) +
                  (r.type === 'group' ? ' · ' + r.count + ' anggota' : '') +
                  '</small></div>' +
                  icon('arrow', 14) +
                  '</a>',
              )
              .join('')
          : '<p class="side-empty">Belum ada percakapan di sini.</p>') +
        pageLinks(data.page, data.pages);
      $$('[data-page]', list).forEach(
        (b) =>
          (b.onclick = () => {
            inboxPage = Number(b.dataset.page);
            refresh();
          }),
      );
    } catch (e) {
      if (!signal.aborted && v === version) list.innerHTML = warn(e);
    }
  }
  $$('[data-tab]', root).forEach(
    (b) =>
      (b.onclick = () => {
        tab = b.dataset.tab;
        inboxPage = 1;
        $$('[data-tab]', root).forEach((x) => {
          x.classList.toggle('active', x === b);
          x.setAttribute('aria-pressed', x === b);
        });
        refresh();
      }),
  );
  $('.inbox-search input', root).oninput = (e) => {
    search = e.target.value;
    inboxPage = 1;
    clearTimeout(delay);
    delay = setTimeout(refresh, 240);
  };
  if (!roomId) {
    canvas.innerHTML = empty(
      'chat',
      'Pilih percakapan',
      'Buka room publik, grup yang sudah diikuti, atau gabung lewat Link GB.',
      '<button class="btn ink" data-first>' + icon('plus', 16) + ' Chat baru</button>',
    );
    bindClick(canvas, '[data-first]', newChat);
  }
  await Promise.all([
    refresh(),
    roomId
      ? thread(canvas, roomId, signal).catch((e) => {
          if (!signal.aborted)
            canvas.innerHTML = warn(e) + '<a class="back" href="#/chat">Kembali ke inbox</a>';
        })
      : Promise.resolve(),
  ]);
  if (signal.aborted) return;
  const timer = setInterval(() => {
    if (!document.hidden) refresh();
  }, 9000);
  signal.addEventListener(
    'abort',
    () => {
      clearInterval(timer);
      clearTimeout(delay);
    },
    { once: true },
  );
}
