import test from 'node:test';
import assert from 'node:assert/strict';
import { accountRoutes } from '../src/account-admin.js';
import { seal,unseal,emailTemplate } from '../src/smtp.js';
import { scryptSync } from 'node:crypto';
function fixture(){
 const tables=new Map(), sent=[],routes=new Map();
 const matches=(d,f)=>Object.entries(f).every(([k,v])=>v&&typeof v==='object'?Object.entries(v).every(([op,x])=>op==='$ne'?d[k]!==x:op==='$gt'?d[k]>x:false):Array.isArray(d[k])?d[k].includes(v):d[k]===v);
 function apply(d,u){Object.assign(d,u.$set||{});for(const k of Object.keys(u.$unset||{}))delete d[k];for(const [k,v] of Object.entries(u.$pull||{}))d[k]=(d[k]||[]).filter(x=>x!==v);return d;}
 const db={collection(n){if(!tables.has(n))tables.set(n,[]);const t=tables.get(n);return{
 async findOne(f){const d=t.find(d=>matches(d,f));return d?structuredClone(d):null;},
 async updateOne(f,u,o={}){let d=t.find(d=>matches(d,f));if(!d&&o.upsert){d={...f};t.push(d);}if(d)apply(d,u);return{matchedCount:d?1:0};},
 async findOneAndUpdate(f,u){let d=t.find(d=>matches(d,f));return d?structuredClone(apply(d,u)):null;},
 async updateMany(f,u){for(const d of t.filter(d=>matches(d,f)))apply(d,u);},
 async deleteMany(f){for(let i=t.length-1;i>=0;i--)if(matches(t[i],f))t.splice(i,1);},
 async deleteOne(f){const i=t.findIndex(d=>matches(d,f));if(i>=0)t.splice(i,1);}
 };}};
 const config={adminSessionSecret:'test-secret',smtpTransport:async m=>sent.push(m)};
 accountRoutes((m,p,a,h)=>routes.set(m+' '+p,{access:a,handle:h}),db,config,{throttle:async()=>{}});
 const call=(m,p,body={},params={})=>routes.get(m+' '+p).handle({body,params,user:{id:'@admin'},req:{headers:{},socket:{remoteAddress:'test'}}});
 for(const n of ['settings','users','sessions','push_devices','rooms','profiles','listings'])db.collection(n);
 tables.get('users').push({_id:'u1',name:'Member',gmailKey:'member@gmail.com'});
 return {call,routes,tables,sent,config};
}
test('SMTP secret encrypted, admin read masks secret; mail HTML escaped',async()=>{
 const f=fixture();await f.call('PATCH','/api/admin/smtp',{gmail:'sender@gmail.com',sender:'AVERSTORE',password:'abcd efgh ijkl mnop'});
 const saved=f.tables.get('settings')[0];assert.notEqual(saved.secret,'abcdefghijklmnop');assert.equal(unseal(saved.secret,f.config),'abcdefghijklmnop');
 const view=await f.call('GET','/api/admin/smtp');assert.deepEqual(view,{gmail:'sender@gmail.com',sender:'AVERSTORE',configured:true});
 await f.call('POST','/api/admin/smtp/test');assert.equal(f.sent[0].to,'sender@gmail.com');
 assert.match(emailTemplate('<script>', '123456'),/&lt;script&gt;/);assert.doesNotMatch(emailTemplate('<script>','123456'),/<script>/);assert.throws(()=>unseal(seal('secret',f.config),{adminSessionSecret:'wrong'}));
});
test('OTP is hashed, wrong code rejected, one use only, password hash and sessions updated',async()=>{
 const f=fixture();await f.call('PATCH','/api/admin/smtp',{gmail:'sender@gmail.com',sender:'AVERSTORE',password:'abcdefghijklmnop'});
 const user=f.tables.get('users')[0];f.tables.get('sessions').push({userId:'u1'});f.tables.get('push_devices').push({userId:'u1'});
 const a=await f.call('POST','/api/auth/forgot',{gmail:'member@gmail.com'});const b=await f.call('POST','/api/auth/forgot',{gmail:'other@gmail.com'});assert.deepEqual(a,b);assert.equal(f.sent.length,1);
 const code=f.sent[0].code;assert.match(code,/^\d{6}$/);assert.notEqual(user.resetHash,code);
 const body={gmail:'member@gmail.com',code,password:'newpassword123'};
 await assert.rejects(f.call('POST','/api/auth/reset',{...body,code:code==='111111'?'222222':'111111'}),{status:400});
 await f.call('POST','/api/auth/reset',body);assert.equal(user.hash,scryptSync(body.password,user.salt,64).toString('hex'));assert.ok(user.authVersion);assert.equal(user.resetHash,undefined);assert.equal(f.tables.get('sessions').length,0);assert.equal(f.tables.get('push_devices').length,0);
 await assert.rejects(f.call('POST','/api/auth/reset',body),{status:400});
});
test('Ban/unban/delete routes admin-only, deletion cleans account and personal stock',async()=>{
 const f=fixture(),user=f.tables.get('users')[0];const action=a=>f.call('POST','/api/admin/users/:id',{action:a},{id:'u1'});
 for(const [k,r] of f.routes)if(k.includes('/admin/'))assert.equal(r.access,'admin');
 f.tables.get('sessions').push({userId:'u1'});await action('ban');assert.equal(user.banned,true);assert.equal(f.tables.get('sessions').length,0);await action('unban');assert.equal(user.banned,false);
 f.tables.get('rooms').push({ownerId:'u1',type:'group',members:['u1','u2'],active:true,inviteToken:'abc'});f.tables.get('profiles').push({_id:'u1'});f.tables.get('listings').push({ownerId:'u1'});
 await action('delete');assert.equal(f.tables.get('users').length,0);assert.equal(f.tables.get('profiles').length,0);assert.equal(f.tables.get('listings').length,0);assert.equal(f.tables.get('rooms')[0].active,false);assert.equal(f.tables.get('rooms')[0].inviteToken,undefined);
});
