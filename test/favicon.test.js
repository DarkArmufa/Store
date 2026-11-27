import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { brandAssets } from '../src/branding.js';
import { makeServer } from '../src/http.js';

const faviconBytes = await readFile(new URL('../public/assets/app-192.png', import.meta.url));
const logoBytes = await readFile(new URL('../public/assets/app-512.png', import.meta.url));
const defaultBytes = await readFile(new URL('../public/assets/favicon.png', import.meta.url));
const file = (version, data) => ({ version, data, type: 'image/png' });
async function fixture(t) {
  const state = { site: { name:'AVERSTORE', favicon:file('one',faviconBytes), logo:file('logo',logoBytes) } };
  const db = { collection: () => ({ findOne: async () => state.site, find: () => ({sort(){return this;},toArray:async()=>[]}) }) };
  const server = makeServer(db,{adminName:'admin',adminPassword:'test',adminSessionSecret:randomBytes(32).toString('hex')});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base = 'http://127.0.0.1:'+server.address().port;
  return {state,get:(path,options)=>fetch(base+path,options)};
}
test('HTML initial load, favicon.ico, site icon, manifest, and touch icon follow the admin branding', async t=>{
  const {state,get}=await fixture(t);
  const b=brandAssets(state.site);
  const response=await get('/');assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);
  const html=await response.text();assert.ok(html.includes(`rel="icon" type="image/png" href="${b.icon}"`));assert.ok(html.includes(`rel="apple-touch-icon" href="${b.icon}"`));assert.ok(html.includes(`rel="manifest" href="${b.manifest}"`));assert.ok(!html.includes('/assets/favicon.png'));
  for(const path of [b.icon,'/favicon.ico']){const r=await get(path);assert.equal(r.headers.get('content-type'),'image/png');assert.match(r.headers.get('cache-control'),/no-store/);assert.deepEqual(Buffer.from(await r.arrayBuffer()),faviconBytes);}
  const manifest=await get(b.manifest);assert.match(manifest.headers.get('cache-control'),/no-store/);const m=await manifest.json();assert.equal(m.name,'AVERSTORE');assert.equal(m.icons[0].src,b.icon);
  const head=await get(b.icon,{method:'HEAD'});assert.equal(head.status,200);assert.equal(Number(head.headers.get('content-length')),faviconBytes.length);assert.equal(await head.text(),'');
});
test('New favicon version, logo fallback, then default work without server restart', async t=>{
  const {state,get}=await fixture(t);const first=brandAssets(state.site);
  state.site.favicon=file('two',logoBytes);let b=brandAssets(state.site);assert.notEqual(b.icon,first.icon);assert.notEqual(b.manifest,first.manifest);assert.deepEqual(Buffer.from(await (await get(b.icon)).arrayBuffer()),logoBytes);
  state.site.favicon=null;b=brandAssets(state.site);assert.ok((await (await get('/index.html')).text()).includes(b.icon));assert.deepEqual(Buffer.from(await (await get('/favicon.ico')).arrayBuffer()),logoBytes);
  state.site.logo=null;b=brandAssets(state.site);assert.deepEqual(Buffer.from(await (await get(b.icon)).arrayBuffer()),defaultBytes);assert.equal((await (await get(b.manifest)).json()).icons[0].src,'/assets/app-192.png');
});
test('Branding version is safe for HTML and tracks name changes in manifest',()=>{
  const s={name:'Store',favicon:{version:'\"><script>',type:'image/jpeg'}};const b=brandAssets(s);assert.match(b.icon,/^\/site-icon\?v=[a-f0-9]{24}$/);assert.equal(b.iconType,'image/jpeg');s.name='Changed';assert.notEqual(brandAssets(s).manifest,b.manifest);assert.equal(brandAssets(s).icon,b.icon);
});
