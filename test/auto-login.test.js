import test from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeAuth, sessionDomain, sessionLifetime, cleanAdminSessions } from '../src/auth.js';
import { readAdminState } from '../src/config.js';
const ec = createECDH('prime256v1'); ec.generateKeys();
const subscription = { endpoint:'https://fcm.googleapis.com/fcm/send/test', keys:{p256dh:ec.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')} };
const config = { adminName:'admin_uji',adminPassword:'password-uji',adminSessionSecret:randomBytes(32).toString('hex') };
function matches(doc, filter) {
  return Object.entries(filter).every(([k,v]) => {
    if(k==='$or') return v.some(f=>matches(doc,f));
    const actual=doc[k];
    if(v instanceof Date) return actual instanceof Date && +actual===+v;
    if(v && typeof v==='object') return Object.entries(v).every(([op,x])=>({$gt:()=>actual>x,$lte:()=>actual<=x,$ne:()=>actual!==x,$nin:()=>!x.includes(actual),$exists:()=> (actual!==undefined)===x}[op])());
    return actual===v;
  });
}
function fixture(t) {
  const lists=new Map(), devices=new Map();
  const db={collection(name){ if(!lists.has(name)) lists.set(name,new Map()); const docs=lists.get(name); return {
    async insertOne(d){
      const keys=name==='users'?['_id','nameKey','gmailKey','username','gmail','email']:['_id'];
      for(const k of keys)if([...docs.values()].some(x=>x[k]===d[k]))throw Object.assign(new Error('duplicate'),{code:11000,keyPattern:{[k]:1}});
      docs.set(d._id,structuredClone(d));
    },
    async findOne(f){const d=[...docs.values()].find(d=>matches(d,f));return d?structuredClone(d):null;},
    async updateOne(f,u){const d=[...docs.values()].find(d=>matches(d,f));if(d)Object.assign(d,u.$set);return{matchedCount:d?1:0};},
    async deleteOne(f){const d=[...docs.values()].find(d=>matches(d,f));return{deletedCount:d&&docs.delete(d._id)?1:0};},
    async deleteMany(f){for(const d of docs.values())if(matches(d,f))docs.delete(d._id);},
    async distinct(k,f){return [...docs.values()].filter(d=>matches(d,f)).map(d=>d[k]);}
  };}};
  const push={async attach(u,k,e){devices.set(k,{user:u,expiresAt:e});}, async detach(k){devices.delete(k);},async extend(k,e){if(devices.has(k))devices.get(k).expiresAt=e;}};
  const create=(cfg=config)=>{const a=makeAuth(db,cfg,push);t.after(a.close);return a;};
  const req=(cookie='',host='store.example.com')=>({headers:{cookie,host,'x-forwarded-proto':'https'},socket:{remoteAddress:'127.0.0.1'},method:'GET',url:'/api/bootstrap'});
  const response=()=>({value:'',setHeader(k,v){if(k==='Set-Cookie')this.value=v;}});
  const login=async(a,admin=false,host='store.example.com')=>{const res=response();const r=req('',host);const body=admin?{username:config.adminName,password:config.adminPassword,subscription}:{username:'member_uji',gmail:'memberuji@gmail.com',password:'password-uji',subscription};const result=await (admin?a.login:a.register)({req:r,res,body});return {cookie:res.value.split(';')[0],header:res.value,user:result.user};};
  return {db,lists,devices,push,create,req,response,login};
}
test('Domain dinormalisasi, port bukan domain baru, host berbahaya ditolak',()=>{
  assert.equal(sessionDomain({headers:{host:'Store.Example.COM:443'}}),'store.example.com');
  assert.equal(sessionDomain({headers:{host:'[::1]:3000'}}),'[::1]');
  assert.throws(()=>sessionDomain({headers:{host:'example.com@evil.test'}}),/Domain/);
});
test('Member dan admin auto login setelah restart, cookie host-only, domain baru ditolak',async t=>{
  const f=fixture(t),a=f.create();
  for(const isAdmin of [false,true]){
    const logged=await f.login(a,isAdmin);
    assert.match(logged.header,/Max-Age=7776000/);assert.match(logged.header,/HttpOnly/);assert.match(logged.header,/Secure/);assert.doesNotMatch(logged.header,/Domain=/i);
    const restarted=f.create();
    assert.deepEqual(await restarted.get(f.req(logged.cookie)),logged.user);
    assert.equal(await restarted.get(f.req(logged.cookie,'new.example.com')),null);
    assert.equal(await restarted.get(f.req(logged.cookie,'another.net')),null);
    assert.equal(await restarted.get(f.req()),null);
    await restarted.logout({req:f.req(logged.cookie,'another.net'),res:f.response()});
    assert.deepEqual(await restarted.get(f.req(logged.cookie)),logged.user);
    const out=f.response(); await restarted.logout({req:f.req(logged.cookie),res:out});
    assert.match(out.value,/Max-Age=0/);assert.equal(await restarted.get(f.req(logged.cookie)),null);
  }
});
test('Bootstrap memperpanjang sesi aktif dan masa notifikasi; expired dan sesi lama ditolak',async t=>{
  const f=fixture(t),a=f.create(),logged=await f.login(a);
  const record=[...f.lists.get('sessions').values()][0];record.expiresAt=new Date(Date.now()+20*86400000);
  const res=f.response();assert.deepEqual(await a.get(f.req(logged.cookie),res),logged.user);
  assert.ok(+record.expiresAt>Date.now()+sessionLifetime-10000);assert.equal(+f.devices.get(record._id).expiresAt,+record.expiresAt);assert.match(res.value,/Max-Age=7776000/);
  record.expiresAt=new Date(0);assert.equal(await a.get(f.req(logged.cookie)),null);
  record.expiresAt=new Date(Date.now()+sessionLifetime);delete record.domain;assert.equal(await a.get(f.req(logged.cookie)),null);
});
test('Ganti password admin membatalkan sesi lama, sesi member tetap',async t=>{
  const f=fixture(t),a=f.create(),admin=await f.login(a,true),member=await f.login(a);
  const cfg={...config,adminPassword:'baru'};const b=f.create(cfg);
  assert.equal(await b.get(f.req(admin.cookie)),null);assert.deepEqual(await b.get(f.req(member.cookie)),member.user);
  await cleanAdminSessions(f.db,cfg);assert.equal(f.lists.get('admin_sessions').size,0);
});
test('Password admin otomatis dan kunci sesi persisten pada file privat',()=>{
  const dir=mkdtempSync(join(tmpdir(),'jb-admin-'));try{const path=join(dir,'.admin-auth.json');const first=readAdminState(path);assert.deepEqual(readAdminState(path),first);assert.equal(statSync(path).mode&0o777,0o600);}finally{rmSync(dir,{recursive:true,force:true});}
});

const registration = {username:'MemberFix',gmail:'memberfix@gmail.com',password:'password-uji',subscription};
test('Register berulang dengan kredensial sama masuk ke akun asli tanpa duplikat',async t=>{
  const f=fixture(t),a=f.create();
  const reg=(body=registration)=>a.register({req:f.req(),res:f.response(),body});
  const first=await reg();assert.equal(first.recovered,false);
  const retry=await reg({...registration,username:'memberfix',gmail:'member.fix+alias@gmail.com'});
  assert.equal(retry.recovered,true);assert.deepEqual(retry.user,first.user);assert.equal(f.lists.get('users').size,1);
  await assert.rejects(reg({...registration,password:'password-lain'}),{status:409});
  await assert.rejects(reg({...registration,gmail:'lain@gmail.com'}),{status:409});
  await assert.rejects(reg({...registration,username:'Lain'}),/Gmail sudah terdaftar/);
  await assert.rejects(reg({...registration,username:config.adminName.toUpperCase()}),/khusus admin/);
  assert.equal(f.lists.get('users').size,1);
});
test('Akun tersimpan saat pembuatan sesi gagal; retry pulih dengan password asli',async t=>{
  const f=fixture(t),a=f.create();const attach=f.push.attach;
  f.push.attach=async()=>{throw new Error('simulasi gangguan database push');};
  const reg=()=>a.register({req:f.req(),res:f.response(),body:registration});
  await assert.rejects(reg(),{status:503});
  assert.equal(f.lists.get('users').size,1);assert.equal(f.lists.get('sessions').size,0);
  const user=[...f.lists.get('users').values()][0];
  f.push.attach=attach;
  const recovered=await reg();assert.equal(recovered.user.id,user._id);assert.equal(recovered.recovered,true);
});
test('Register bersamaan tetap menjaga username unik dan menerima retry yang sah',async t=>{
  const f=fixture(t),a=f.create();const reg=body=>a.register({req:f.req(),res:f.response(),body});
  const result=await Promise.all([reg(registration),reg(registration)]);
  assert.equal(result[0].user.id,result[1].user.id);assert.equal(f.lists.get('users').size,1);
  assert.deepEqual(result.map(r=>r.recovered).sort(),[false,true]);
});
test('Host tidak valid ditolak sebelum akun disimpan',async t=>{
  const f=fixture(t),a=f.create();
  await assert.rejects(a.register({req:f.req('', 'example.com@evil.test'),res:f.response(),body:registration}),{status:400});
  assert.equal(f.lists.get('users').size,0);
});

test('Register mengisi semua field indeks lama; dua username/Gmail berbeda dapat dibuat',async t=>{
  const f=fixture(t),a=f.create();
  const reg=body=>a.register({req:f.req(),res:f.response(),body});
  const first=await reg(registration);
  const second=await reg({...registration,username:'MemberDua',gmail:'memberdua@gmail.com'});
  assert.notEqual(first.user.id,second.user.id);
  const stored=f.lists.get('users').get(first.user.id);
  assert.equal(stored.username,'memberfix');assert.equal(stored.gmail,'memberfix@gmail.com');assert.equal(stored.email,'memberfix@gmail.com');
});
test('Display name is independent of username and survives login/restart without credential changes',async t=>{
  const f=fixture(t),a=f.create(),logged=await f.login(a);
  await f.db.collection('profiles').insertOne({_id:logged.user.id,displayName:'Nama baru',avatar:{version:'a'}});
  const renamed=await a.get(f.req(logged.cookie));
  assert.equal(renamed.name,'Nama baru');assert.equal(renamed.username,'member_uji');assert.match(renamed.avatar,/avatar\?v=a/);
  const b=f.create(),res=f.response();
  const again=await b.login({req:f.req(),res,body:{username:'member_uji',password:'password-uji',subscription}});
  assert.equal(again.user.name,'Nama baru');assert.equal(again.user.username,'member_uji');
  await assert.rejects(b.login({req:f.req(),res:f.response(),body:{username:'Nama baru',password:'password-uji',subscription}}),{status:401});
  const saved=f.lists.get('users').get(logged.user.id);assert.equal(saved.name,'member_uji');assert.equal(saved.nameKey,'member_uji');
});

test('Ban dan perubahan versi autentikasi menolak sesi lama serta register ulang', async t=>{
  const f=fixture(t),a=f.create(), logged=await f.login(a);
  const row=[...f.lists.get('users').values()][0];
  row.banned=true;
  assert.equal(await a.get(f.req(logged.cookie)),null);
  await assert.rejects(a.login({req:f.req(),res:f.response(),body:{username:'member_uji',password:'password-uji',subscription}}),{status:403});
  await assert.rejects(f.login(a),{status:403});
  row.banned=false;row.authVersion='new-version';
  assert.equal(await a.get(f.req(logged.cookie)),null);
  const fresh=await f.login(a);assert.ok(await a.get(f.req(fresh.cookie)));
});
