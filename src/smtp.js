import tls from 'node:tls';
import { createHash, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
const key = config => createHash('sha256').update('store-smtp-v1:'+config.adminSessionSecret).digest();
export function seal(value,config) {
  const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',key(config),iv);
  const data=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
  return [iv,cipher.getAuthTag(),data].map(b=>b.toString('base64url')).join('.');
}
export function unseal(value,config) {
  const [iv,tag,data]=value.split('.').map(x=>Buffer.from(x,'base64url'));
  const d=createDecipheriv('aes-256-gcm',key(config),iv);d.setAuthTag(tag);
  return Buffer.concat([d.update(data),d.final()]).toString('utf8');
}
const htmlEscape=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function emailTemplate(brand, code) {
  const name=htmlEscape(brand);
  return `<html><body style="margin:0;background:#f9f5e9;font-family:Arial,sans-serif;color:#211e1c"><table role="presentation" width="100%" cellpadding="18"><tr><td align="center"><table role="presentation" width="100%" style="max-width:480px;border:3px solid #211e1c;background:#fffdf5;box-shadow:6px 6px #211e1c" cellpadding="20"><tr><td style="background:#ffd244;border-bottom:3px solid #211e1c;font-size:24px;font-weight:900;font-style:italic">★ ${name} / SECURITY</td></tr><tr><td><p style="font-weight:bold;background:#b9dff5;padding:10px;border:2px solid #211e1c">${code?'RESET PASSWORD':'SMTP TEST'}</p><h1 style="font-size:26px">${code?'Lupa password?':'Email berhasil terhubung!'}</h1>${code?`<p>Gunakan kode berikut untuk membuat password baru.</p><div style="padding:18px;border:3px solid #211e1c;background:#ffd244;font-size:34px;letter-spacing:6px;font-weight:bold;text-align:center;user-select:all">${htmlEscape(code)}</div><p style="font-size:14px">Tekan lama kode untuk menyalin. Kode berlaku 5 menit dan hanya dapat dipakai sekali.</p><p>Jangan berikan kode ini kepada siapa pun. Abaikan email jika bukan kamu yang meminta.</p>`:'<p>Pengaturan SMTP Gmail siap digunakan untuk pemulihan akun.</p>'}</td></tr><tr><td style="background:#211e1c;color:#fff;font-size:12px">${name} • Pusat keamanan akun</td></tr></table></td></tr></table></body></html>`;
}
const b64=s=>Buffer.from(s).toString('base64');
const wrapped=s=>b64(s).match(/.{1,76}/g).join('\r\n');
export async function sendGmail({gmail,password,to,brand,code}) {
  // Fixed Gmail TLS endpoint, no arbitrary SMTP hosts; never log commands or credentials.
  const socket=tls.connect({host:'smtp.gmail.com',port:465,servername:'smtp.gmail.com',rejectUnauthorized:true});
  let buffer='', lines=[], waiter, failure;
  const abort=e=>{failure=e; if(waiter){waiter.reject(e);waiter=null;}};
  socket.on('error',abort);socket.on('close',()=>abort(new Error('SMTP disconnected')));
  socket.on('data',chunk=>{buffer+=chunk.toString('utf8');let i;while((i=buffer.indexOf('\r\n'))>=0){const line=buffer.slice(0,i);buffer=buffer.slice(i+2);lines.push(line);if(/^\d{3} /.test(line)&&waiter){const w=waiter;waiter=null;const reply=lines;lines=[];w.resolve(reply);}}});
  const timer=setTimeout(()=>socket.destroy(new Error('SMTP timeout')),12000);
  async function reply(allowed){const r=await new Promise((resolve,reject)=>{if(failure)return reject(failure);if(lines.some(x=>/^\d{3} /.test(x))){const a=lines;lines=[];return resolve(a);}waiter={resolve,reject};});const status=Number(r.at(-1).slice(0,3));if(!allowed.includes(status))throw new Error('SMTP response '+status);}
  async function cmd(s,allowed){socket.write(s+'\r\n');await reply(allowed);}
  try {
    await reply([220]);await cmd('EHLO store-gamers.local',[250]);await cmd('AUTH LOGIN',[334]);await cmd(b64(gmail),[334]);await cmd(b64(password),[235]);
    await cmd('MAIL FROM:<'+gmail+'>',[250]);await cmd('RCPT TO:<'+to+'>',[250,251]);await cmd('DATA',[354]);
    const subject=code?'Kode reset password - '+brand:'Tes SMTP - '+brand;
    const body=['From: =?UTF-8?B?'+b64(brand)+'?= <'+gmail+'>','To: <'+to+'>','Subject: =?UTF-8?B?'+b64(subject)+'?=','Date: '+new Date().toUTCString(),'Message-ID: <'+randomBytes(16).toString('hex')+'@gmail.com>','MIME-Version: 1.0','Content-Type: text/html; charset=UTF-8','Content-Transfer-Encoding: base64','',wrapped(emailTemplate(brand,code))].join('\r\n');
    await cmd(body+'\r\n.',[250]);socket.write('QUIT\r\n');
  } finally {clearTimeout(timer);socket.end();socket.destroy();}
}
