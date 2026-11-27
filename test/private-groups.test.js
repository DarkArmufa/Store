import test from 'node:test';
import assert from 'node:assert/strict';
import { chatRoutes } from '../src/chat.js';
import { messagesHtml, manageMemberRows } from '../public/js/chat.js';
import { readFileSync } from 'node:fs';

// In-memory collection emulates the filters and atomic Mongo operations used by chat routes.
function match(doc, filter) {
  return Object.entries(filter).every(([k,v]) => {
    if (k === '$or') return v.some(f => match(doc,f));
    if (k === '$and') return v.every(f => match(doc,f));
    if (v && typeof v === 'object') {
      if ('$in' in v) return v.$in.includes(doc[k]);
      if ('$exists' in v) return (k in doc) === v.$exists;
      if ('$regex' in v) return (Array.isArray(doc[k]) ? doc[k] : [doc[k]]).some(x => typeof x === 'string' && new RegExp(v.$regex,v.$options).test(x));
      throw new Error('Unsupported filter '+k);
    }
    if (v === null) return doc[k] == null;
    return Array.isArray(doc[k]) ? doc[k].includes(v) : doc[k] === v;
  });
}
function project(row, opts={}) {
  if (!row) return null;
  const result = structuredClone(row), p = opts.projection || {};
  if (Object.values(p).includes(1)) {
    const out = {_id:result._id};
    for (const [path, include] of Object.entries(p)) {
      if (include!==1) continue;
      const [k, sub] = path.split('.');
      if (!sub && k in result) out[k]=result[k];
      else if (sub && result[k] && sub in result[k]) (out[k] ||= {})[sub]=result[k][sub];
    }
    return out;
  }
  for (const [k,v] of Object.entries(p)) if (v===0) delete result[k];
  return result;
}
function fixture() {
  const data = new Map(), routes = new Map();
  function collection(name) {
    if (!data.has(name)) data.set(name,[]);
    const docs=data.get(name);
    function change(f,u) {
      const d=docs.find(x=>match(x,f));
      if (!d) return null;
      if (u.$set) Object.assign(d,structuredClone(u.$set));
      for (const [k,v] of Object.entries(u.$addToSet||{})) if (!(d[k] ||= []).includes(v)) d[k].push(v);
      for (const [k,v] of Object.entries(u.$pull||{})) if (Array.isArray(d[k])) d[k]=d[k].filter(x=>x!==v);
      return d;
    }
    return {
      async insertOne(doc){docs.push(structuredClone(doc));},
      async findOne(f,o){return project(docs.find(d=>match(d,f)),o);},
      async updateOne(f,u){return {matchedCount:change(f,u)?1:0};},
      async findOneAndUpdate(f,u,o){return project(change(f,u),o);},
      async countDocuments(f){return docs.filter(d=>match(d,f)).length;},
      find(f,o){let rows=docs.filter(d=>match(d,f));return {sort(){return this;},skip(n){rows=rows.slice(n);return this;},limit(n){rows=rows.slice(0,n);return this;},async toArray(){return rows.map(r=>project(r,o));}};}
    };
  }
  const db={collection};
  chatRoutes((m,p,a,fn)=>routes.set(m+' '+p,fn),db,{adminName:'admin'},{throttle(){}},{notify(){}});
  const call=(method,path,user,body={},params={},query={})=>routes.get(method+' '+path)({user,body,params,query:new URLSearchParams(query)});
  return {call,data,db};
}
const owner={id:'owner',name:'Owner'}, outsider={id:'other',name:'Other'}, admin={id:'@admin',admin:true};
async function group(f) {return (await f.call('POST','/api/chats',owner,{type:'group',title:'Secret Minecraft'})).room;}
const list=(f,u,tab='group',q='')=>f.call('GET','/api/chats',u,{}, {},{tab,q});
const manage=(f,r,u,action='get')=>f.call('POST','/api/chats/:id/invite',u,{action},{id:r.id});
const join=(f,u,token)=>f.call('POST','/api/group-invites/join',u,{token});
const detail=(f,r,u)=>f.call('GET','/api/chats/:id',u,{}, {id:r.id});
const leave=(f,r,u,action='leave')=>f.call('POST','/api/chats/:id/membership',u,{action},{id:r.id});
test('Private group is absent from inbox, groups, search; IDs, avatar, messages and files do not bypass membership',async()=>{
  const f=fixture(),r=await group(f);
  assert.equal(r.inviteToken,undefined);
  for(const u of [outsider,admin]) {
    for(const tab of ['group','inbox','room','dm']) assert.equal((await list(f,u,tab,'Secret')).rooms.length,0);
    await assert.rejects(detail(f,r,u),{status:404});
    await assert.rejects(f.call('GET','/media/chat/:id/avatar',u,{}, {id:r.id}),{status:404});
    await assert.rejects(f.call('GET','/api/chats/:id/messages',u,{}, {id:r.id}),{status:404});
    await assert.rejects(f.call('GET','/media/chat/:id/:mid/file',u,{}, {id:r.id,mid:'file'}),{status:404});
    await assert.rejects(leave(f,r,u,'join'),{status:403});
    await assert.rejects(manage(f,r,u),{status:404});
  }
  assert.equal((await list(f,owner)).rooms[0].id,r.id);
  assert.equal((await detail(f,r,owner)).room.inviteToken,undefined);
});
test('Current link joins, duplicates are idempotent, members cannot read or reset link, reset expires old token without kicking members',async()=>{
  const f=fixture(),r=await group(f),first=(await manage(f,r,owner)).token;
  assert.match(first,/^[A-Za-z0-9_-]{43}$/);
  assert.equal((await join(f,outsider,first)).room.id,r.id);
  assert.equal((await join(f,outsider,first)).room.count,2);
  await assert.rejects(manage(f,r,outsider),{status:403});
  await assert.rejects(manage(f,r,outsider,'reset'),{status:403});
  const second=(await manage(f,r,owner,'reset')).token;
  assert.notEqual(first,second);
  assert.equal((await manage(f,r,owner)).token,second);
  await assert.rejects(join(f,admin,first),{status:404});
  assert.equal((await detail(f,r,outsider)).room.joined,true);
  assert.equal((await list(f,outsider)).rooms.length,1);
  await leave(f,r,outsider);
  await assert.rejects(detail(f,r,outsider),{status:404});
  await assert.rejects(join(f,outsider,first),{status:404});
  await assert.rejects(join(f,outsider,'short'),{status:400});
  await join(f,outsider,second);
  await join(f,admin,second);
  const third=(await manage(f,r,admin,'reset')).token;
  await assert.rejects(join(f,outsider,second),{status:404});
  assert.equal((await join(f,outsider,third)).room.count,3);
  await f.call('DELETE','/api/chats/:id',owner,{}, {id:r.id});
  await assert.rejects(join(f,outsider,third),{status:404});
});
test('Legacy group gets a stable link lazily, public room stays open and cannot generate a group invite',async()=>{
  const f=fixture(),r=await group(f);delete f.data.get('rooms')[0].inviteToken;
  const results=await Promise.all([manage(f,r,owner),manage(f,r,owner)]);
  assert.equal(results[0].token,results[1].token);
  assert.equal((await join(f,outsider,results[0].token)).room.id,r.id);
  const room=(await f.call('POST','/api/chats',admin,{type:'room',title:'Public'})).room;
  assert.equal((await detail(f,room,outsider)).room.joined,true);
  await assert.rejects(manage(f,room,admin),{status:403});
});
test('Frontend keeps invite route across login, requires explicit join and offers copy/reset controls',()=>{
  const app=readFileSync(new URL('../public/js/app.js',import.meta.url),'utf8');
  const chat=readFileSync(new URL('../public/js/chat.js',import.meta.url),'utf8');
  assert.match(app,/\['chat', 'join', 'milik'/);
  assert.match(app,/route === 'join'\) invitePage\(root, id\)/);
  assert.match(chat,/data-copy-invite/);assert.match(chat,/data-reset-invite/);
  assert.match(chat,/formTask\(\$\('form', root\), async \(\) => \{\s*const \{ room \} = await api\('\/api\/group-invites\/join'/);
  assert.doesNotMatch(chat,/action: 'join'/);
});

 test('Member list and profiles are private, paginated and expose only public stock data', async () => {
   const f = fixture(), r = await group(f), first = (await manage(f,r,owner)).token;
   f.db.collection('users'); f.db.collection('listings');
   f.data.get('users').push({_id:'owner',name:'Owner',gmail:'private',hash:'secret'}, {_id:'other',name:'Other',gmail:'private',salt:'secret'});
   f.data.get('listings').push({_id:'s1',ownerId:'other',title:'Akun Minecraft',price:10000,status:'tersedia',categoryId:'mc',password:'secret'}, {_id:'s2',ownerId:'owner',title:'Other stock',price:20000,status:'terjual'});
   const members = (u,page=1) => f.call('GET','/api/chats/:id/members',u,{}, {id:r.id},{page});
   const profile = (u,uid) => f.call('GET','/api/chats/:id/members/:uid',u,{}, {id:r.id,uid});
   await assert.rejects(members(outsider),{status:404});
   await assert.rejects(profile(outsider,'owner'),{status:404});
   await assert.rejects(profile(owner,'other'),{status:404});
   await join(f,outsider,first); await join(f,admin,first);
   const list = await members(owner); assert.equal(list.total,3);
   assert.deepEqual(list.members.map(m=>m.name),['Owner','Other','Admin toko']);
   assert.equal(list.members[0].owner,true); assert.equal(list.members[0].own,true);
   assert.equal((await members(owner,2)).members.length,0);
   const p = await profile(owner,'other');
   assert.equal(p.total,1); assert.equal(p.items[0].title,'Akun Minecraft');
   assert.equal(p.items[0].price,10000); assert.equal(p.member.name,'Other');
   assert.doesNotMatch(JSON.stringify({list,p}), /gmail|hash|salt|password|secret/);
   assert.equal((await profile(owner,'%40admin')).member.admin,true);
   await leave(f,r,outsider); await assert.rejects(members(outsider),{status:404});
   await assert.rejects(profile(owner,'other'),{status:404});
 });
 test('Group header opens member popup, profile action opens direct chat by ID',()=>{
   const chat=readFileSync(new URL('../public/js/chat.js',import.meta.url),'utf8');
   assert.match(chat,/data-group-info.*Lihat anggota/);
   assert.match(chat,/modal\('Info grup'/); assert.match(chat,/modal\('Profil pengguna'/);
   assert.match(chat,/startDirect\(m.id, true\)/); assert.match(chat,/!m.own/);
 });
test('Group profile displays renamed user, keeps username and does not open private group to outsiders',async()=>{
  const f=fixture(),r=await group(f),first=(await manage(f,r,owner)).token;
  await join(f,outsider,first); f.db.collection('users');
  f.data.get('users').push({_id:'owner',name:'Owner'},{_id:'other',name:'Other'});
  await f.db.collection('profiles').insertOne({_id:'other',displayName:'New Name'});
  const list=await f.call('GET','/api/chats/:id/members',owner,{}, {id:r.id});
  const profile=await f.call('GET','/api/chats/:id/members/:uid',owner,{}, {id:r.id,uid:'other'});
  assert.equal(list.members[1].name,'New Name');assert.equal(list.members[1].username,'Other');
  assert.equal(profile.member.name,'New Name');assert.equal(profile.member.username,'Other');
  await assert.rejects(f.call('GET','/api/chats/:id/members/:uid',admin,{}, {id:r.id,uid:'other'}),{status:404});
});

test('Public room sender profile uses real message identity, shows current profile and stocks, rejects unrelated user/message pairs', async () => {
  const f=fixture();
  const r=(await f.call('POST','/api/chats',admin,{type:'room',title:'Room umum'})).room;
  f.data.get('users').push({_id:'owner',name:'Owner'}, {_id:'other',name:'Other',gmail:'private',hash:'secret'});
  await f.db.collection('profiles').insertOne({_id:'other',displayName:'Display Other',avatar:{version:'photo'},banner:{version:'banner'}});
  await f.db.collection('listings').insertOne({_id:'stock1',ownerId:'other',title:'Minecraft',price:12000,status:'tersedia'});
  const sent=await f.call('POST','/api/chats/:id/messages',outsider,{text:'Halo',nonce:'unique-nonce-123'},{id:r.id});
  assert.equal(sent.message.senderId,'other');
  const msg=sent.message.id;
  const read=(uid,message)=>f.call('GET','/api/chats/:id/profile/:uid',owner,{}, {id:r.id,uid},message?{message}:{});
  const result=await read('other',msg);
  assert.equal(result.member.name,'Display Other');assert.equal(result.member.username,'Other');
  assert.match(result.member.avatar,/avatar\?v=photo/);assert.match(result.member.banner,/banner\?v=banner/);
  assert.equal(result.items[0].title,'Minecraft');assert.doesNotMatch(JSON.stringify(result),/gmail|hash|secret|password/);
  await assert.rejects(read('other'),{status:404});await assert.rejects(read('owner',msg),{status:404});await assert.rejects(read('other','wrong-room-message'),{status:404});
  const groupRoom=await group(f);
  const otherMessage=await f.call('POST','/api/chats/:id/messages',owner,{text:'private',nonce:'unique-nonce-456'},{id:groupRoom.id});
  await assert.rejects(read('owner',otherMessage.message.id),{status:404});
  await assert.rejects(f.call('GET','/api/chats/:id/profile/:uid',outsider,{}, {id:groupRoom.id,uid:'owner'},{message:otherMessage.message.id}),{status:404});
  const publicMessages=await f.call('GET','/api/chats/:id/messages',owner,{}, {id:r.id});
  assert.equal(publicMessages.items[0].senderId,'other');
});

test('Private chat header exposes peer ID and permits only conversation participants to open profiles',async()=>{
  const f=fixture();
  f.data.get('users').push({_id:'owner',name:'Owner'},{_id:'other',name:'Other'});
  await f.db.collection('rooms').insertOne({_id:'dm-test',type:'dm',active:true,members:['owner','@admin'],names:{owner:'Owner','@admin':'Admin toko'}});
  const r={id:'dm-test'};
  assert.equal((await detail(f,r,owner)).room.peerId,'@admin');assert.equal((await detail(f,r,admin)).room.peerId,'owner');
  const read=(user,uid)=>f.call('GET','/api/chats/:id/profile/:uid',user,{}, {id:r.id,uid});
  assert.equal((await read(owner,'%40admin')).member.admin,true);
  assert.equal((await read(admin,'owner')).member.name,'Owner');
  await assert.rejects(read(outsider,'owner'),{status:404});await assert.rejects(read(owner,'other'),{status:404});
});

test('Message photo and name are one accessible profile button even without photo; own and escaped names remain safe',()=>{
  const markup=messagesHtml([{id:'message-one',senderId:'other',name:'<script>Other</script>',at:new Date().toISOString(),text:'Hello'},{id:'message-two',senderId:'owner',name:'Owner',avatar:'/media/profile/owner/avatar',own:true,at:new Date().toISOString(),text:'Hi'}]);
  assert.match(markup,/data-message-profile="message-one"[^>]*><span class="avatar[^>]*person-message/);
  assert.match(markup,/&lt;script&gt;Other&lt;\/script&gt;/);assert.doesNotMatch(markup,/<script>/);
  assert.match(markup,/data-message-profile="message-two"[^>]*>.*<img alt="" src="\/media\/profile\/owner\/avatar">.*<b>Kamu<\/b><\/button>/);
  const chat=readFileSync(new URL('../public/js/chat.js',import.meta.url),'utf8');
  assert.match(chat,/data-peer-profile/);assert.match(chat,/chatProfile\(r, m.senderId, signal, m.id\)/);assert.match(chat,/showChatProfile\(path, signal, back, Number\(b.dataset.page\), message\)/);
});

const thirdMember={id:'third',name:'Third'};
const changeRole=(f,r,u,uid,action)=>f.call('POST','/api/chats/:id/members/:uid/manage',u,{action},{id:r.id,uid});
async function groupWithMembers() {
  const f=fixture(),r=await group(f),t=(await manage(f,r,owner)).token;
  for(const u of [owner,outsider,thirdMember]) await f.db.collection('users').insertOne({_id:u.id,name:u.name});
  await join(f,outsider,t);await join(f,thirdMember,t);
  return {f,r,t};
}
test('Group admins can appoint, demote and kick other admins; owner is protected and outsiders are denied',async()=>{
  const {f,r,t}=await groupWithMembers();
  await assert.rejects(changeRole(f,r,outsider,thirdMember.id,'promote'),{status:403});
  await assert.rejects(changeRole(f,r,admin,thirdMember.id,'kick'),{status:404});
  await changeRole(f,r,owner,outsider.id,'promote');
  assert.equal((await detail(f,r,outsider)).room.groupAdmin,true);
  await changeRole(f,r,outsider,thirdMember.id,'promote');
  await assert.rejects(changeRole(f,r,outsider,owner.id,'kick'),{status:403});
  await assert.rejects(changeRole(f,r,outsider,owner.id,'demote'),{status:403});
  await assert.rejects(changeRole(f,r,outsider,thirdMember.id,'transfer'),{status:403});
  await assert.rejects(f.call('DELETE','/api/chats/:id',outsider,{}, {id:r.id}),{status:403});
  await changeRole(f,r,outsider,thirdMember.id,'demote');
  assert.equal((await detail(f,r,thirdMember)).room.manage,false);
  await changeRole(f,r,outsider,thirdMember.id,'promote');
  await changeRole(f,r,outsider,thirdMember.id,'kick');
  await assert.rejects(detail(f,r,thirdMember),{status:404});
  await assert.rejects(f.call('GET','/api/chats/:id/messages',thirdMember,{}, {id:r.id}),{status:404});
  assert.equal((await list(f,thirdMember)).rooms.length,0);
  await join(f,thirdMember,t);
  assert.equal((await detail(f,r,thirdMember)).room.groupAdmin,false);
});
test('Ownership transfer atomically changes owner, preserves members and link, removes old owner authority',async()=>{
  const {f,r,t}=await groupWithMembers();
  await changeRole(f,r,owner,outsider.id,'promote');
  await changeRole(f,r,owner,outsider.id,'transfer');
  const previous=(await detail(f,r,owner)).room,next=(await detail(f,r,outsider)).room;
  assert.equal(previous.owner,false);assert.equal(previous.manage,false);
  assert.equal(next.owner,true);assert.equal(next.groupAdmin,false);assert.equal(next.canClose,true);assert.equal(next.count,3);
  assert.equal((await manage(f,r,outsider)).token,t);
  await assert.rejects(changeRole(f,r,owner,thirdMember.id,'transfer'),{status:403});
  await assert.rejects(leave(f,r,outsider),{status:400});
  await changeRole(f,r,outsider,thirdMember.id,'promote');
  await assert.rejects(changeRole(f,r,thirdMember,outsider.id,'kick'),{status:403});
  await leave(f,r,owner);await assert.rejects(detail(f,r,owner),{status:404});
});
test('Legacy groups support admin promotion; leaving clears admin role and rejoining does not restore it',async()=>{
  const {f,r,t}=await groupWithMembers();delete f.data.get('rooms')[0].groupAdminIds;
  await changeRole(f,r,owner,outsider.id,'promote');
  await leave(f,r,outsider);await join(f,outsider,t);
  assert.equal((await detail(f,r,outsider)).room.manage,false);
  await assert.rejects(manage(f,r,outsider),{status:403});
});
test('Concurrent transfer and kick cannot remove the new owner or grant two owners',async()=>{
  const {f,r}=await groupWithMembers();
  await changeRole(f,r,owner,thirdMember.id,'promote');
  const outcomes=await Promise.allSettled([changeRole(f,r,owner,outsider.id,'transfer'),changeRole(f,r,thirdMember,outsider.id,'kick')]);
  assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
  const stored=f.data.get('rooms')[0];assert.ok(stored.members.includes(stored.ownerId));
  assert.ok(!stored.groupAdminIds.includes(stored.ownerId));
});
test('Group management UI only shows allowed actions, escapes names, and transfer is in group settings',()=>{
  const members=[{id:'owner',name:'Owner',owner:true,available:true,actions:{}},{id:'other',name:'<test>',available:true,groupAdmin:true,actions:{demote:true,kick:true,transfer:true}}];
  const markup=manageMemberRows(members);
  assert.match(markup,/Admin grup/);assert.match(markup,/data-group-action="demote"/);assert.match(markup,/data-group-action="kick"/);assert.doesNotMatch(markup,/data-member-index="0"|<test>|data-group-action="transfer"/);
  assert.match(manageMemberRows(members,true),/data-group-action="transfer"/);
  const chat=readFileSync(new URL('../public/js/chat.js',import.meta.url),'utf8');assert.match(chat,/room.owner \? '<button type="button" data-transfer-owner/);
});
