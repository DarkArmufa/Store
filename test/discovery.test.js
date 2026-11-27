import test from 'node:test';
import assert from 'node:assert/strict';
import { discoveryRoutes } from '../src/discovery.js';
import { discoveryRows } from '../public/js/discovery.js';
import { readFileSync } from 'node:fs';

function matches(d,f){return Object.entries(f).every(([k,v])=>{
  if(k==='$or')return v.some(x=>matches(d,x));
  if(v && typeof v==='object'){
    if('$regex' in v)return typeof d[k]==='string'&&new RegExp(v.$regex,v.$options).test(d[k]);
    if('$in' in v)return v.$in.includes(d[k]);
    if('$nin' in v)return !v.$nin.includes(d[k]);
    if('$ne' in v)return d[k]!==v.$ne;
    throw new Error('Unsupported '+k);
  }
  return d[k]===v;
});}
function fixture(){
  const data={users:[{_id:'me',name:'MyName'},{_id:'a',name:'Aria',username:'aria',gmail:'secret@gmail.com',hash:'secret'},{_id:'b',name:'Second',username:'second'},{_id:'c',name:'AriaBanned',banned:true},{_id:'d',name:'AriaDeleting',deleting:true}],profiles:[{_id:'a',displayName:'Seller [A]',avatar:{version:'v'}},{_id:'b',displayName:'Aria shop',banner:{version:'b'}},{_id:'c',displayName:'Aria'},{_id:'orphan',displayName:'Aria'}],listings:[{_id:'s1',ownerId:'a',title:'Minecraft',price:10000,status:'tersedia',categoryId:'game',image:{version:'v'},secret:'private'},{_id:'s2',ownerId:'b',title:'Other',price:2}]};
  const routes=new Map(), limits=[];
  const db={collection(name){const rows=data[name];assert.ok(rows);return {find(f){let list=rows.filter(d=>matches(d,f));return {sort(){list.sort((a,b)=>a._id.localeCompare(b._id));return this;},skip(n){list=list.slice(n);return this;},limit(n){list=list.slice(0,n);return this;},async toArray(){return list;}};},async findOne(f){return rows.find(d=>matches(d,f))||null;},async countDocuments(f){return rows.filter(d=>matches(d,f)).length;}};}};
  discoveryRoutes((m,p,a,fn)=>routes.set(p,{access:a,fn}),db,{throttle(...args){limits.push(args);}});
  const call=(q,uid,page)=>routes.get(uid?'/api/discover/users/:uid':'/api/discover/users').fn({user:{id:'me'},query:new URLSearchParams({q,page:page||1}),params:{uid}});
  return {call,data,routes,limits};
}
test('Search matches username and display name, merges results, excludes banned/deleting/missing accounts and private fields',async()=>{
  const f=fixture(),r=await f.call('ARIA');assert.deepEqual(r.items.map(u=>u.id),['a','b']);assert.equal(r.total,2);assert.equal(r.items[0].username,'Aria');assert.equal(r.items[0].name,'Seller [A]');assert.equal(r.items[1].name,'Aria shop');assert.doesNotMatch(JSON.stringify(r),/gmail|secret|hash|password/);assert.equal(f.limits.length,1);
  assert.deepEqual((await f.call('@aria')).items.map(u=>u.id),['a']);assert.equal((await f.call('MyName')).total,0);
});
test('Regex is literal and short or empty searches cannot enumerate all users',async()=>{const f=fixture();assert.deepEqual((await f.call('[A]')).items.map(u=>u.id),['a']);assert.equal((await f.call('.*')).total,0);assert.equal((await f.call('')).total,0);await assert.rejects(f.call('a'),{status:400});});
test('Profile lists only selected user stock and all discovery routes require member authentication',async()=>{const f=fixture();for(const r of f.routes.values())assert.equal(r.access,'member');const r=await f.call('','a');assert.equal(r.member.name,'Seller [A]');assert.equal(r.member.avatar,'/media/profile/a/avatar?v=v');assert.deepEqual(r.items.map(x=>x.id),['s1']);assert.doesNotMatch(JSON.stringify(r),/gmail|secret|hash/);for(const uid of ['c','d','orphan','@admin'])await assert.rejects(f.call('',uid),{status:404});});
test('Search results paginate active member accounts without leaking duplicate or own IDs',async()=>{const f=fixture();for(let i=0;i<25;i++)f.data.users.push({_id:'z'+i,name:'Aria'+i});const first=await f.call('aria'),second=await f.call('aria',null,2);assert.equal(first.total,27);assert.equal(first.pages,2);assert.equal(first.items.length,20);assert.equal(second.items.length,7);assert.equal(new Set([...first.items,...second.items].map(u=>u.id)).size,27);});
test('Search rejects excessive display-name matches and prompts narrowing',async()=>{const f=fixture();for(let i=0;i<1000;i++)f.data.profiles.push({_id:'new'+i,displayName:'Aria'});await assert.rejects(f.call('Aria'),{status:400});});
test('UI escapes display names and wires member directory, profile, chat and stock grid',()=>{const markup=discoveryRows([{id:'one',name:'<img>',username:'user',avatar:null}]);assert.match(markup,/&lt;img&gt;/);assert.match(markup,/data-view="one"/);assert.match(markup,/data-direct="one"/);const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');assert.match(read('public/js/app.js'),/route === 'cari-user'\) await discoveryPage/);assert.match(read('public/js/chat.js'),/Cari user baru/);assert.match(read('public/js/catalog.js'),/seller-profile-link/);assert.match(read('public/js/discovery.js'),/startDirect\(m.id, true\)/);assert.match(read('public/js/discovery.js'),/discovery-stock-grid/);});
