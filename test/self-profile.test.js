import test from 'node:test';
import assert from 'node:assert/strict';
import { profileView, profileRoutes, profileFor } from '../src/profile.js';
import { readFileSync } from 'node:fs';
import { profileHeader } from '../public/js/profile.js';
const avatar = { name:'avatar.png', base64: Buffer.from('89504e470d0a1a0a0000000d494844520000000100000001','hex').toString('base64') };
function fixture() {
  const docs = new Map(), routes = new Map();
  const db = { collection(name) { assert.equal(name,'profiles'); return {
    async findOne(f) { return docs.get(f._id) || null; },
    async updateOne(f,u,opts) { assert.equal(opts.upsert,true); docs.set(f._id,{...docs.get(f._id),_id:f._id,...u.$set}); }
  }; } };
  profileRoutes((method,path,access,fn,limit)=>routes.set(method+' '+path,{access,fn,limit}),db,{throttle(){}});
  const call=(method,path,user,body={},params={},res={})=>routes.get(method+' '+path).fn({user,body,params,res});
  return {docs,routes,db,call};
}
const member = {id:'member-a',name:'DarkArmufax',admin:false};
const other = {id:'member-b',name:'Other',admin:false};
test('Legacy or new account with no profile defaults to username, without exposing credentials', async () => {
  const f=fixture();
  const result=await f.call('GET','/api/profile/me',{...member,gmail:'private',hash:'secret'});
  assert.deepEqual(result.user,{id:'member-a',username:'DarkArmufax',name:'DarkArmufax',admin:false,avatar:null,banner:null});
  assert.equal(f.docs.size,0);
});
test('Edit name and image fields, preserve login username, replace and remove images independently',async()=>{
  const f=fixture();
  let result=await f.call('PATCH','/api/profile/me',member,{name:'Nama baru',avatar,banner:avatar});
  assert.equal(result.user.username,member.name); assert.equal(result.user.name,'Nama baru');
  assert.match(result.user.avatar,/\/media\/profile\/member-a\/avatar\?v=/);assert.match(result.user.banner,/\/media\/profile\/member-a\/banner\?v=/);
  const old=result.user.avatar; const banner=result.user.banner;
  result=await f.call('PATCH','/api/profile/me',result.user,{name:'Nama lagi',avatar});
  assert.notEqual(result.user.avatar,old); assert.equal(result.user.banner,banner);
  result=await f.call('PATCH','/api/profile/me',result.user,{name:member.name,avatar:null});
  assert.equal(result.user.avatar,null);assert.equal(result.user.banner,banner);assert.equal(result.user.name,member.name);
  assert.deepEqual(await profileFor(f.db,member),result.user);
  assert.doesNotMatch(JSON.stringify(result),/base64|hash|gmail|password/);
});
test('Only authenticated own profile can be edited; malicious target and credentials ignored, display names may repeat',async()=>{
  const f=fixture(); for(const r of f.routes.values())assert.equal(r.access,'member');
  await f.call('PATCH','/api/profile/me',other,{name:'Nama sama'});
  await f.call('PATCH','/api/profile/me',member,{name:'Nama sama',id:other.id,username:'changed',password:'secret',admin:true});
  assert.equal(f.docs.get(other.id).displayName,'Nama sama');assert.equal(f.docs.get(member.id).displayName,'Nama sama');
  assert.equal(f.docs.get(member.id).username,undefined);assert.equal(f.docs.get(member.id).password,undefined);assert.equal(f.docs.get(member.id).admin,undefined);
  const admin={id:'@admin',name:'AdminLogin',admin:true};
  const result=await f.call('PATCH','/api/profile/me',admin,{name:'Admin Store'});
  assert.equal(result.user.admin,true);assert.equal(result.user.username,'AdminLogin');assert.equal(result.user.name,'Admin Store');
});
test('Reject empty names, control characters, non-images and oversized uploads before mutation',async()=>{
  const f=fixture();
  for(const name of ['', 'x'.repeat(41), 'bad\u0000name', 'bad\u202ename'])await assert.rejects(f.call('PATCH','/api/profile/me',member,{name}),{status:400});
  await assert.rejects(f.call('PATCH','/api/profile/me',member,{name:'Good',avatar:{name:'bad.svg',base64:Buffer.from('<svg/>').toString('base64')}}),{status:400});
  await assert.rejects(f.call('PATCH','/api/profile/me',member,{name:'Good',banner:{name:'large.png',base64:Buffer.alloc(4*1024*1024+4).toString('base64')}}),{status:413});
  assert.equal(f.docs.size,0);
});
test('Profile media is member-only, serves stored bytes, rejects arbitrary field and missing file',async()=>{
  const f=fixture();await f.call('PATCH','/api/profile/me',member,{name:'Nama',avatar});
  let headers,bytes;const res={writeHead(status,h){assert.equal(status,200);headers=h;},end(data){bytes=data;}};
  await f.call('GET','/media/profile/:uid/:slot',other,{}, {uid:member.id,slot:'avatar'},res);
  assert.equal(headers['Content-Type'],'image/png');assert.deepEqual(bytes,Buffer.from(avatar.base64,'base64'));
  await assert.rejects(f.call('GET','/media/profile/:uid/:slot',other,{}, {uid:member.id,slot:'hash'},res),{status:400});
  await assert.rejects(f.call('GET','/media/profile/:uid/:slot',other,{}, {uid:member.id,slot:'banner'},res),{status:404});
});
test('Profile markup escapes name, displays username and photo/banner, self route has edit form',()=>{
  const markup=profileHeader(profileView(member,{displayName:'<script>bad</script>',avatar:{version:'v'},banner:{version:'b'}}));
  assert.match(markup,/&lt;script&gt;/);assert.doesNotMatch(markup,/<script>/);assert.match(markup,/@DarkArmufax/);assert.match(markup,/avatar\?v=v/);assert.match(markup,/banner\?v=b/);
  const app=readFileSync(new URL('../public/js/app.js',import.meta.url),'utf8');
  const ui=readFileSync(new URL('../public/js/profile.js',import.meta.url),'utf8');
  assert.match(app,/route === 'profil'\) await profilePage/);assert.match(ui,/api\('\/api\/profile\/me', 'PATCH'/);assert.match(ui,/data-reset-name/);assert.match(ui,/removeAvatar/);assert.match(ui,/removeBanner/);
});
