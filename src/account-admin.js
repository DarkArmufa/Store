import { createHmac, randomInt, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { expect, gmailKey, field, pageNumber, escapedRegex, ADMIN } from './common.js';
import { seal, unseal, sendGmail } from './smtp.js';
const derive=promisify(scrypt), fresh=()=>randomBytes(24).toString('hex');
const generic={ok:true,message:'Jika Gmail terdaftar, kode pemulihan akan dikirim.'};
const resetFields={resetHash:1,resetUntil:1};
export function accountRoutes(on,db,config,auth) {
  const users=db.collection('users'), settings=db.collection('settings');
  const send=config.smtpTransport||sendGmail;
  const hash=(mail,code)=>createHmac('sha256',config.adminSessionSecret).update('reset:'+mail+':'+code).digest('hex');
  const ip=req=>req.headers['x-vercel-forwarded-for']?.split(',')[0]?.trim()||req.socket?.remoteAddress||'unknown';
  async function smtp(){const s=await settings.findOne({_id:'smtp-config'});expect(s?.gmail&&s?.secret,503,'Pemulihan belum tersedia. Hubungi admin.');return s;}
  async function sendMail(s,to,code){const site=await settings.findOne({_id:'store'},{projection:{name:1}});await send({gmail:s.gmail,password:unseal(s.secret,config),to,brand:s.sender||site?.name||'STORE GAMERS',code});}
  async function revoke(uid){await Promise.all([db.collection('sessions').deleteMany({userId:uid}),db.collection('push_devices').deleteMany({userId:uid})]);}
  on('GET','/api/admin/smtp','admin',async()=>{const s=await settings.findOne({_id:'smtp-config'});return {gmail:s?.gmail||'',sender:s?.sender||'',configured:!!s?.secret};});
  on('PATCH','/api/admin/smtp','admin',async({body,user})=>{
    await auth.throttle('smtp-config:'+user.id,12,60000);
    const gmail=gmailKey(body.gmail), sender=field(body.sender,'Nama pengirim',1,40);
    const old=await settings.findOne({_id:'smtp-config'});
    let secret=old?.secret;
    if(body.password){const password=String(body.password).replace(/\s/g,'');expect(/^[a-zA-Z0-9]{16}$/.test(password),400,'App Password Gmail harus 16 karakter.');secret=seal(password,config);}
    else expect(old?.gmail===gmail&&secret,400,'Isi App Password Gmail.');
    await settings.updateOne({_id:'smtp-config'},{$set:{gmail,sender,secret}},{upsert:true});return {ok:true};
  });
  on('POST','/api/admin/smtp/test','admin',async({body,user})=>{
    await auth.throttle('smtp-test:'+user.id,5,60000);const s=await smtp();
    try{await sendMail(s,gmailKey(body.gmail||s.gmail));}catch{expect(false,502,'SMTP gagal. Periksa App Password dan koneksi Gmail.');}return {ok:true};
  });
  function newPassword(password){expect(typeof password==='string'&&password.length>=8&&Buffer.byteLength(password)<=256,400,'Password minimal 8 karakter dan maksimal 256 byte.');return password;}
  async function requestOtp(req,mail,uid){
    await auth.throttle('forgot-ip:'+ip(req),10,900000);await auth.throttle('forgot-mail:'+mail,3,900000);
    const s=await smtp();const u=await users.findOne({gmailKey:mail,...(uid?{_id:uid}:{})});
    if(!u||u.banned||u.deleting)return generic;
    const code=String(randomInt(100000,1000000)), resetHash=hash(mail,code);
    const result=await users.updateOne({_id:u._id,banned:{$ne:true},deleting:{$ne:true}},{$set:{resetHash,resetUntil:Date.now()+300000}});
    if(!result.matchedCount)return generic;
    try{await sendMail(s,mail,code);}catch{await users.updateOne({_id:u._id,resetHash},{$unset:resetFields});console.warn('[smtp] reset delivery failed');if(uid)expect(false,502,'Gagal mengirim OTP. Hubungi admin.');}
    return generic;
  }
  async function resetPassword(req,mail,body,uid){
    const code=String(body.code||'');await auth.throttle('reset-ip:'+ip(req),20,900000);await auth.throttle('reset-mail:'+mail,5,900000);
    expect(/^\d{6}$/.test(code),400,'Kode harus 6 angka.');
    const password=newPassword(body.password);
    const salt=randomBytes(16).toString('hex'), passwordHash=(await derive(password,salt,64)).toString('hex');
    const u=await users.findOneAndUpdate({gmailKey:mail,...(uid?{_id:uid}:{}),resetHash:hash(mail,code),resetUntil:{$gt:Date.now()},banned:{$ne:true},deleting:{$ne:true}},{$set:{salt,hash:passwordHash,authVersion:fresh()},$unset:resetFields},{projection:{_id:1}});
    expect(u,400,'Kode salah, kedaluwarsa, atau sudah digunakan.');await revoke(u._id);return {ok:true};
  }
  async function ownMember(user){
    expect(user.id!==ADMIN&&!user.admin,403,'Password admin toko dikelola melalui Environment Variables Vercel.');
    const u=await users.findOne({_id:user.id,banned:{$ne:true},deleting:{$ne:true}});
    expect(u,403,'Akun tidak tersedia.');return u;
  }
  on('POST','/api/auth/forgot','public',async({req,body})=>requestOtp(req,gmailKey(body.gmail)));
  on('POST','/api/auth/reset','public',async({req,body})=>resetPassword(req,gmailKey(body.gmail),body));
  on('POST','/api/profile/password/otp','member',async({req,user})=>{
    const u=await ownMember(user);return requestOtp(req,u.gmailKey,u._id);
  });
  on('POST','/api/profile/password/reset','member',async({req,user,body})=>{
    const u=await ownMember(user);return resetPassword(req,u.gmailKey,body,u._id);
  });
  on('POST','/api/profile/password','member',async({user,body})=>{
    await auth.throttle('change-password:'+user.id,5,900000);
    const u=await ownMember(user),old=body.oldPassword,password=newPassword(body.password);
    expect(typeof old==='string'&&old.length>0&&Buffer.byteLength(old)<=256,400,'Isi password lama.');
    expect(typeof u.salt==='string'&&/^[a-f0-9]{128}$/i.test(u.hash||''),400,'Gunakan pemulihan OTP Gmail.');
    expect(timingSafeEqual(await derive(old,u.salt,64),Buffer.from(u.hash,'hex')),400,'Password lama salah.');
    expect(password!==old,400,'Password baru harus berbeda dari password lama.');
    const salt=randomBytes(16).toString('hex'), passwordHash=(await derive(password,salt,64)).toString('hex');
    const changed=await users.findOneAndUpdate({_id:u._id,hash:u.hash,salt:u.salt,banned:{$ne:true},deleting:{$ne:true}},{$set:{salt,hash:passwordHash,authVersion:fresh()},$unset:resetFields},{projection:{_id:1}});
    expect(changed,409,'Password telah berubah. Masuk ulang.');await revoke(u._id);return {ok:true};
  });
  on('GET','/api/admin/users','admin',async({query})=>{
    const q=(query.get('q')||'').trim().slice(0,100),page=pageNumber(query.get('page')),size=20;
    const filter=q?{$or:[{name:{$regex:escapedRegex(q),$options:'i'}},{gmailKey:{$regex:escapedRegex(q),$options:'i'}}]}:{};
    const projection={name:1,gmailKey:1,banned:1,deleting:1,createdAt:1};
    const [rows,total]=await Promise.all([users.find(filter,{projection}).sort({createdAt:-1}).skip((page-1)*size).limit(size).toArray(),users.countDocuments(filter)]);
    return {users:rows,total,page,pages:Math.max(1,Math.ceil(total/size))};
  });
  on('POST','/api/admin/users/:id','admin',async({params,body,user})=>{
    await auth.throttle('admin-user:'+user.id,60,60000);const uid=params.id;
    expect(uid!==ADMIN&&/^[a-zA-Z0-9_-]{1,100}$/.test(uid),400,'ID member tidak valid.');
    const action=body.action;expect(['ban','unban','delete'].includes(action),400,'Aksi tidak valid.');
    const u=await users.findOne({_id:uid},{projection:{deleting:1}});expect(u,404,'Akun tidak ditemukan.');
    if(action==='unban'){expect(!u.deleting,409,'Penghapusan akun belum selesai.');const r=await users.updateOne({_id:uid,deleting:{$ne:true}},{$set:{banned:false,authVersion:fresh()},$unset:resetFields});expect(r.matchedCount,409,'Akun sedang dihapus.');return {ok:true};}
    await users.updateOne({_id:uid},{$set:{banned:true,authVersion:fresh(),...(action==='delete'?{deleting:true}:{})},$unset:resetFields});await revoke(uid);
    if(action==='delete'){
      // Archive owned rooms and DMs; keep messages for other participants. Remove personal stock and profile.
      const rooms=db.collection('rooms');
      await rooms.updateMany({ownerId:uid},{$set:{active:false},$unset:{inviteToken:1}});
      await rooms.updateMany({type:'dm',members:uid},{$set:{active:false}});
      await rooms.updateMany({members:uid,type:'group'},{$pull:{members:uid,groupAdminIds:uid}});
      await Promise.all([db.collection('listings').deleteMany({ownerId:uid}),db.collection('profiles').deleteOne({_id:uid})]);
      await users.deleteOne({_id:uid,deleting:true});
    }return {ok:true};
  });
}
