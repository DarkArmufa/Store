import test from 'node:test';
import assert from 'node:assert/strict';
import {makeDatabase} from '../src/supabase.js';
const config={supabaseUrl:'https://example.supabase.co',supabaseKey:'sb_secret_test'};
test('Adapter sends server key only in header and serializes Date/Buffer; reads them back',async()=>{
 const date=new Date('2026-11-27T00:00:00Z'),bytes=Buffer.from('test');
 const db=makeDatabase(config,async(url,req)=>{
  assert.equal(url,config.supabaseUrl+'/rest/v1/rpc/store_gamers_rpc');assert.equal(req.headers.apikey,config.supabaseKey);assert.equal(req.headers.Authorization,undefined);
  const body=JSON.parse(req.body);assert.equal(body.p_collection,'profiles');
  if(body.p_op==='insert'){assert.equal(body.p_args.doc.updatedAt,date.toISOString());assert.deepEqual(body.p_args.doc.avatar.data,{$binary:bytes.toString('base64')});return Response.json({insertedId:'a'});}
  assert.deepEqual(body.p_args.filter,{_id:'a'});return Response.json([{_id:'a',updatedAt:date.toISOString(),avatar:{data:{$binary:bytes.toString('base64')}}}]);
 });
 const profiles=db.collection('profiles');assert.deepEqual(await profiles.insertOne({_id:'a',updatedAt:date,avatar:{data:bytes}}),{insertedId:'a'});assert.deepEqual(await profiles.findOne({_id:'a'}),{_id:'a',updatedAt:date,avatar:{data:bytes}});
});
test('Cursor keeps sort order, pagination and projections; conditional updates are delegated atomically',async()=>{
 const db=makeDatabase(config,async(_,req)=>{
  const {p_op,p_args}=JSON.parse(req.body);
  if(p_op==='find'){assert.deepEqual(p_args.sortKeys,['updatedAt','_id']);assert.equal(p_args.limit,20);assert.equal(p_args.skip,3);assert.deepEqual(p_args.projection,{'avatar.data':0});return Response.json([]);}
  assert.equal(p_op,'findOneAndUpdate');assert.deepEqual(p_args.filter,{ownerId:'a',members:'b'});assert.deepEqual(p_args.update,{$set:{ownerId:'b'},$pull:{groupAdminIds:'b'}});return Response.json({_id:'g',ownerId:'b'});
 });
 const rooms=db.collection('rooms');await rooms.find({active:true},{projection:{'avatar.data':0}}).sort({updatedAt:-1,_id:1}).skip(3).limit(20).toArray();assert.equal((await rooms.findOneAndUpdate({ownerId:'a',members:'b'},{$set:{ownerId:'b'},$pull:{groupAdminIds:'b'}})).ownerId,'b');
});
test('Supabase unique violation maps to existing register error code; errors are sanitized',async()=>{
 const db=makeDatabase({...config,supabaseKey:'legacy-key'},async(_,req)=>{assert.equal(req.headers.Authorization,'Bearer legacy-key');return Response.json({code:'23505',message:'duplicate key value violates unique constraint "sg_unique_nameKey"',details:'private data'}, {status:409});});
 await assert.rejects(db.collection('users').insertOne({_id:'x'}),e=>e.code===11000&&e.keyPattern.nameKey===1&&!e.message.includes('private data'));
});
test('Database rate limiter uses RPC and invalid collection is rejected',async()=>{
 const db=makeDatabase(config,async(_,req)=>{const b=JSON.parse(req.body);assert.equal(b.p_op,'throttle');assert.equal(b.p_collection,'rate_limits');return Response.json(false);});
 assert.equal(await db.throttle('test',10,60000),false);await assert.rejects(db.collection('invalid').findOne(),/Invalid collection/);
});
