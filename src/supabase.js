// Server-only adapter. The database is PostgreSQL; RPCs preserve the existing
// document-shaped domain models and atomic conditional writes.
const collections = new Set(['users','sessions','admin_sessions','push_devices','categories','listings','rooms','messages','settings','profiles','social_links','rate_limits']);
const dateFields = new Set(['createdAt','updatedAt','expiresAt']);
function encode(v) {
  if (v instanceof Date) return v.toISOString();
  if (Buffer.isBuffer(v)) return { $binary: v.toString('base64') };
  if (Array.isArray(v)) return v.map(encode);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).map(([k,x])=>[k,encode(x)]));
  return v;
}
function decode(v, key) {
  if (Array.isArray(v)) return v.map(x=>decode(x));
  if (v && typeof v === 'object') {
    if (Object.keys(v).length===1 && typeof v.$binary==='string') return Buffer.from(v.$binary,'base64');
    return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,decode(x,k)]));
  }
  return dateFields.has(key) && typeof v==='string' ? new Date(v) : v;
}
export function makeDatabase({ supabaseUrl, supabaseKey }, transport=fetch) {
  async function rpc(op, collection, args={}) {
    if (!collections.has(collection)) throw new Error('Invalid collection');
    const headers = { apikey: supabaseKey, 'Content-Type':'application/json' };
    if (!supabaseKey.startsWith('sb_secret_')) headers.Authorization='Bearer '+supabaseKey;
    const response = await transport(supabaseUrl+'/rest/v1/rpc/store_gamers_rpc', { method:'POST', headers, body:JSON.stringify({p_op:op,p_collection:collection,p_args:encode(args)}), signal:AbortSignal.timeout(25000) });
    const result = await response.json().catch(()=>null);
    if (!response.ok) {
      const error = new Error('Supabase RPC gagal: '+(result?.code || response.status));
      error.code=result?.code || String(response.status);
      if (error.code==='23505') {
        error.code=11000;
        const field = /sg_unique_(nameKey|gmailKey|categoryKey|inviteToken|sendKey)/.exec(result?.message || '')?.[1];
        if (field) error.keyPattern={[field]:1};
      }
      throw error;
    }
    return decode(result);
  }
  function collection(name) {
    const call=(op,args)=>rpc(op,name,args);
    return {
      createIndex: async()=>{}, // indexes are installed in schema.sql
      find(filter={},options={}) {
        const a={filter, projection:options.projection||{},sort:{},sortKeys:[],skip:0,limit:null};
        const cursor={ sort(v){a.sort=v;a.sortKeys=Object.keys(v);return this;},skip(v){a.skip=v;return this;},limit(v){a.limit=v;return this;},toArray(){return call('find',a);},async *[Symbol.asyncIterator](){ let offset=a.skip; let remaining=a.limit; for(;;){const n=Math.min(remaining??100,100);if(n<=0)return;const rows=await call('find',{...a,skip:offset,limit:n});yield* rows;if(rows.length<n)return;offset+=n;if(remaining!==null)remaining-=n;}}};
        return cursor;
      },
      async findOne(filter={},options={}){return (await call('find',{filter,projection:options.projection||{},limit:1}))[0]??null;},
      countDocuments(filter={}){return call('count',{filter});},
      distinct(key,filter={}){return call('distinct',{key,filter});},
      insertOne(doc){return call('insert',{doc});},
      updateOne(filter,update,options={}){return call('update',{filter,update,upsert:!!options.upsert});},
      updateMany(filter,update){return call('updateMany',{filter,update});},
      findOneAndUpdate(filter,update,options={}){return call('findOneAndUpdate',{filter,update,projection:options.projection||{},upsert:!!options.upsert});},
      deleteOne(filter){return call('delete',{filter});},
      deleteMany(filter){return call('deleteMany',{filter});},
    };
  }
  return {collection, throttle:(key,max,ms)=>rpc('throttle','rate_limits',{key,max,ms})};
}
