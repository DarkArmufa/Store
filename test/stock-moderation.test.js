import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogRoutes } from '../src/catalog.js';
import { adminStockCard } from '../public/js/catalog.js';
function fixture() {
 const rows=[{_id:'s1',ownerId:'member1',image:{data:'img'}},{_id:'s2',ownerId:'member2'},{_id:'s3',ownerId:'@admin'}];
 const routes=new Map();
 const stocks={async findOne(f){return rows.find(r=>r._id===f._id)||null},async deleteOne(f){const i=rows.findIndex(r=>r._id===f._id&&r.ownerId===f.ownerId);if(i<0)return {deletedCount:0};rows.splice(i,1);return {deletedCount:1}}};
 catalogRoutes((method,path,access,handle)=>routes.set(method+' '+path,{access,handle}),{collection:n=>n==='listings'?stocks:{}});
 const route=routes.get('DELETE /api/stocks/:id');
 return {rows,route,remove:(id,user)=>route.handle({params:{id},user})};
}
test('Admin can permanently delete another member stock without affecting other stocks',async()=>{
 const f=fixture();assert.equal(f.route.access,'member');
 assert.deepEqual(await f.remove('s1',{id:'@admin',admin:true}),{ok:true});
 assert.deepEqual(f.rows.map(r=>r._id),['s2','s3']);
 await assert.rejects(f.remove('s1',{id:'@admin',admin:true}),{status:404});
});
test('Member cannot remove another seller or admin stock; owner can remove own',async()=>{
 const f=fixture();const user={id:'member1'};
 await assert.rejects(f.remove('s2',user),{status:403});
 await assert.rejects(f.remove('s3',user),{status:403});
 await assert.rejects(f.remove('s2',null),{status:403});
 assert.equal(f.rows.length,3);await f.remove('s1',user);assert.equal(f.rows.length,2);
});
test('Admin card has independent edit and delete controls and escaped title',()=>{
 const html=adminStockCard({id:'abc',title:'<script>',seller:'User',categoryId:'test',price:12000,status:'tersedia',source:'member'});
 assert.match(html,/<\/a><div class="stock-moderation-actions">/);
 assert.match(html,/href="#\/edit\/abc"/);assert.match(html,/data-remove-stock="abc"/);
 assert.doesNotMatch(html,/<script>/);
});
