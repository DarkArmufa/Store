import { $, $$, state, h, icon, api, modal, closeModal, formTask, formError, fileField, readFile, bindClick, toast, redraw, empty, rupiah, pageLinks, category } from './core.js?v=discovery-1';

export function userAvatar(user, extra = '') {
  return '<span class="avatar av-dm person-avatar ' + h(extra) + '">' + (user.avatar ? '<img alt="" src="' + h(user.avatar) + '">' : icon(user.admin ? 'shield' : 'user', 24)) + '</span>';
}
export function profileHeader(user, role = user.admin ? 'Admin toko' : 'Member') {
  return '<div class="person-card"><div class="person-banner">' + (user.banner ? '<img alt="Banner profil" src="' + h(user.banner) + '">' : '<span>PROFILE / ' + icon('star', 24) + '</span>') + '</div><div class="person-details">' + userAvatar(user, 'person-large') + '<div class="person-identity"><h2>' + h(user.name) + '</h2><p>@' + h(user.username || user.name) + '</p><span class="person-role">' + h(role) + '</span></div></div></div>';
}
function passwordDone() {
  state.user=null;state.afterLogin=null;closeModal();window.dispatchEvent(new Event('jb-expired'));window.dispatchEvent(new Event('jb-login'));toast('Password berhasil diubah. Masuk dengan password baru.');
}
function passwordInputs(){return '<label class="field">Password baru<input name="password" type="password" minlength="8" required autocomplete="new-password"></label><label class="field">Ulangi password baru<input name="confirm" type="password" minlength="8" required autocomplete="new-password"></label>';}
function checkPassword(fd){if(fd.get('password')!==fd.get('confirm'))throw new Error('Konfirmasi password tidak cocok.');}
function editPassword(){
  if(state.user.admin){const p=modal('Ubah password admin','<div class="account-comic"><span>★ ADMIN SECURITY</span><h3>ADMIN PASSWORD</h3><p>Ubah ADMIN_PASSWORD di Environment Variables Vercel, lalu redeploy. Akun admin tidak menggunakan Gmail member.</p></div><button class="btn" data-back>Kembali ke edit profil</button>');bindClick(p,'[data-back]',editProfile);return;}
  const p=modal('Ubah password','<div class="account-comic"><span>★ ACCOUNT SECURITY</span><h3>GANTI PASSWORD!</h3><p>Masukkan password lama untuk mengamankan akun.</p></div><form class="fields"><label class="field">Password lama<input name="oldPassword" type="password" required autocomplete="current-password"></label>'+passwordInputs()+formError+'<button class="btn ink" type="submit">Simpan password baru</button><button class="btn yellow" type="button" data-forgot>Lupa password lama? Pakai OTP Gmail</button><button class="btn" type="button" data-back>Kembali ke edit profil</button></form>');
  bindClick(p,'[data-back]',editProfile);bindClick(p,'[data-forgot]',otpPassword);
  formTask($('form',p),async fd=>{checkPassword(fd);await api('/api/profile/password','POST',{oldPassword:fd.get('oldPassword'),password:fd.get('password')});passwordDone();});
}
function otpPassword(){
  const p=modal('Verifikasi Gmail','<div class="account-comic"><span>★ OTP SECURITY</span><h3>VERIFIKASI GMAIL!</h3><p>Kode akan dikirim ke Gmail akun ini, berlaku 5 menit.</p></div><form class="fields"><button class="btn yellow" type="button" data-send>Kirim kode OTP</button><label class="field">Kode OTP<div class="otp-row"><input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required placeholder="000000"><button class="btn" type="button" data-paste>Tempel</button></div></label>'+passwordInputs()+formError+'<button class="btn ink" type="submit">Verifikasi &amp; simpan password</button><button class="btn" type="button" data-back>Kembali</button></form>');
  bindClick(p,'[data-back]',editPassword);bindClick(p,'[data-send]',async()=>{const b=$('[data-send]',p);b.disabled=true;try{await api('/api/profile/password/otp','POST');b.textContent='Kirim ulang kode OTP';toast('Cek Gmail terdaftar dan folder spam.');}finally{b.disabled=false;}});
  bindClick(p,'[data-paste]',async()=>{try{$('[name=code]',p).value=(await navigator.clipboard.readText()).trim().slice(0,6);}catch{toast('Tekan lama kolom kode untuk menempel.');}});
  formTask($('form',p),async fd=>{checkPassword(fd);await api('/api/profile/password/reset','POST',{code:fd.get('code'),password:fd.get('password')});passwordDone();});
}
export function editProfile() {
  const user = state.user;
  const p = modal('Edit profil', '<div data-profile-preview>' + profileHeader(user) + '</div><form class="fields person-form"><label class="field">Nama tampilan<input required name="name" maxlength="40" value="' + h(user.name) + '"><small>Nama boleh sama dengan pengguna lain. Username untuk login tetap @' + h(user.username || user.name) + '.</small></label>' +
    '<button class="btn mini" type="button" data-reset-name>Kembalikan nama ke username</button>' +
    fileField('Foto profil', 'avatar', 'PNG, JPG, WebP atau GIF, maks. 1 MB.') + (user.avatar ? '<label class="check"><input type="checkbox" name="removeAvatar"> Hapus foto profil</label>' : '') +
    fileField('Banner profil', 'banner', 'PNG, JPG, WebP atau GIF, maks. 2 MB. Rasio 3:1 disarankan.') + (user.banner ? '<label class="check"><input type="checkbox" name="removeBanner"> Hapus banner</label>' : '') +
    '<small>Nama, username, foto dan banner dapat dilihat oleh pengguna lain yang masuk ke store. Gmail dan password tidak ditampilkan.</small>' + formError + '<button type="submit" class="btn ink">' + icon('check', 18) + ' Simpan profil</button></form><section class="password-section"><strong>Keamanan akun</strong><button class="btn yellow" type="button" data-edit-password>Ubah password '+icon('arrow',16)+'</button></section>');
  const form = $('form', p), urls = new Map();
  function cleanup() { for (const url of urls.values()) URL.revokeObjectURL(url); urls.clear(); }
  $('#dialog').addEventListener('close', cleanup, { once: true });
  function preview() {
    cleanup();
    const draft = { ...user, name: form.elements.name.value.trim() || user.username || user.name };
    for (const [slot, remove] of [['avatar','removeAvatar'],['banner','removeBanner']]) {
      const file = form.elements[slot].files[0];
      if (file?.type.startsWith('image/') && file.size <= (slot === 'avatar' ? 2 : 4) * 1048576) { const url = URL.createObjectURL(file); urls.set(slot, url); draft[slot] = url; }
      else if (form.elements[remove]?.checked) draft[slot] = null;
    }
    $('[data-profile-preview]', p).innerHTML = profileHeader(draft);
  }
  bindClick(p, '[data-edit-password]', () => {cleanup();editPassword();});
  form.addEventListener('input', preview);
  form.addEventListener('change', preview);
  bindClick(p, '[data-reset-name]', () => { form.elements.name.value = user.username || user.name; preview(); });
  formTask(form, async fd => {
    const data = { name: fd.get('name') };
    for (const [slot, remove, limit] of [['avatar','removeAvatar',1],['banner','removeBanner',2]]) {
      const file = await readFile(fd.get(slot), limit);
      if (file) data[slot] = file;
      else if (fd.has(remove)) data[slot] = null;
    }
    const result = await api('/api/profile/me', 'PATCH', data);
    state.user = result.user;
    cleanup(); closeModal(); toast('Profil berhasil diperbarui.'); redraw();
  });
}
export async function profilePage(root, signal) {
  const { user } = await api('/api/profile/me');
  if (signal.aborted) return;
  state.user = user;
  root.innerHTML = '<div class="person-page"><div class="person-page-head"><h1>Profil saya</h1><button class="btn ink" data-edit-profile>' + icon('edit', 17) + ' Edit profil</button></div>' + profileHeader(user) + '<div class="person-page-head person-stock-head"><h2>Stok akun saya</h2><a class="btn mini" href="#/milik">Kelola stok ' + icon('arrow', 16) + '</a></div><div data-own-stocks role="status">Memuat stok…</div></div>';
  bindClick(root, '[data-edit-profile]', editProfile);
  const stocks = $('[data-own-stocks]', root);
  async function showStocks(page = 1) {
    const result = await api('/api/stocks?source=mine&page=' + page);
    if (signal.aborted) return;
    stocks.innerHTML = (result.items.length ? '<div class="profile-stocks">' + result.items.map(s => '<a class="member-row" href="#/stok/' + h(s.id) + '"><span class="avatar av-group">' + (s.image ? '<img alt="" src="' + h(s.image) + '" loading="lazy">' : icon(category(s.categoryId).icon)) + '</span><span class="member-text"><strong>' + h(s.title) + '</strong><small>' + h(s.status) + ' · ' + h(category(s.categoryId).name) + '</small><b>' + h(rupiah(s.price)) + '</b></span>' + icon('arrow', 16) + '</a>').join('') + '</div>' : empty('box', 'Belum ada stok', 'Pasang stok untuk menampilkannya di profil.', '<a class="btn" href="#/jual">Pasang stok</a>')) + pageLinks(result.page, result.pages);
    $$('[data-page]', stocks).forEach(b => b.onclick = () => showStocks(Number(b.dataset.page)).catch(e => toast(e.message)));
  }
  await showStocks();
}
