import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateMemberAliases, memberAliases, duplicateFields } from '../src/member-schema.js';
const record = { _id:'old',name:'OldMember',nameKey:'oldmember',gmailKey:'oldmember@gmail.com',salt:'a'.repeat(32),hash:'b'.repeat(128) };
function fake(rows, conflict) {
  return {
    async *find(){yield* rows;},
    async updateOne(filter,update){
      const row=rows.find(x=>x._id===filter._id);
      const [key,value]=Object.entries(update.$set)[0];
      if(key===conflict) throw Object.assign(new Error('duplicate'),{code:11000});
      assert.equal(filter[key],null);
      if(row[key]!=null)return {modifiedCount:0};
      row[key]=value;return {modifiedCount:1};
    }
  };
}
test('Migrasi mengisi alias kosong, aman diulang dan mempertahankan kredensial',async()=>{
  const row={...record,username:null}; const foreign={_id:'foreign',username:'other'};
  const db=fake([row,foreign]);
  assert.deepEqual(await migrateMemberAliases(db),{repaired:3,conflicts:0});
  assert.deepEqual(row,{...record,...memberAliases(record.nameKey,record.gmailKey)});
  assert.deepEqual(foreign,{_id:'foreign',username:'other'});
  assert.deepEqual(await migrateMemberAliases(db),{repaired:0,conflicts:0});
});
test('Migrasi tidak menimpa alias lama atau menghapus akun saat bentrok',async()=>{
  const row={...record,username:'old-custom'};
  assert.deepEqual(await migrateMemberAliases(fake([row],'email')),{repaired:1,conflicts:1});
  assert.equal(row.username,'old-custom');assert.equal(row.gmail,record.gmailKey);assert.equal(row.email,undefined);assert.equal(row.hash,record.hash);
  assert.deepEqual(duplicateFields({keyValue:{username:null}}),['username']);
});
