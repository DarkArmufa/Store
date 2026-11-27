import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { catalogRoutes } from '../src/catalog.js';

test('Notification branding follows current favicon, logo fallback, then default', async () => {
  let site = { favicon: { version:'one' }, logo:{ version:'logo' } };
  let route;
  catalogRoutes((method,path,access,handle) => { if(path === '/api/notification-brand') { assert.equal(access,'public'); route=handle; } }, {collection:()=>({findOne:async()=>site})});
  assert.equal((await route()).icon,'/media/site/favicon?v=one');
  site.favicon.version='two'; assert.equal((await route()).icon,'/media/site/favicon?v=two');
  site.favicon=null; assert.equal((await route()).icon,'/media/site/logo?v=logo');
  site.logo=null; assert.equal((await route()).icon,'/assets/favicon.png');
});

test('Service worker loads current same-origin notification icon and falls back safely', async () => {
  const events={}, displayed=[];
  let icon='/media/site/favicon?v=latest', failure=false;
  const self={addEventListener:(name,fn)=>events[name]=fn, registration:{showNotification:async(title,options)=>displayed.push({title,options})}};
  runInNewContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'), {self,AbortSignal,fetch:async(path,options)=>{assert.equal(path,'/api/notification-brand');assert.equal(options.cache,'no-store');if(failure)throw Error('offline');return {ok:true,json:async()=>({icon})};}});
  async function push(kind) { let wait;events.push({data:{json:()=>({kind,roomId:'abc'})},waitUntil:p=>wait=p});await wait;return displayed.at(-1); }
  assert.equal((await push('group')).options.icon,icon);
  icon='/media/site/logo?v=other';assert.equal((await push('private')).options.icon,icon);
  icon='https://example.org/evil.png';assert.equal((await push('admin')).options.icon,'/assets/favicon.png');
  failure=true;const last=await push('group');assert.equal(last.options.icon,'/assets/favicon.png');assert.equal(last.options.data.path,'/#/chat/abc');
  assert.equal(last.options.body,'Buka website untuk membaca pesan.');
});
