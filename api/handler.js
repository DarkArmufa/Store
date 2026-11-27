import { createRuntime } from '../src/runtime.js';
let runtime;
export default async function handler(req,res) {
  // Keep one runtime per warm instance; retry initialization after a failure.
  try {
    runtime ||= createRuntime().catch(e=>{runtime=undefined;throw e;});
    const {server}=await runtime;
    const incoming=new URL(req.url,'http://localhost');
    const rewritten=incoming.searchParams.get('__sg_path');
    // Reserved routing parameter is injected by vercel.json; do not use it to bypass access checks.
    if (rewritten!==null) {
      if (!rewritten.startsWith('/') || rewritten.startsWith('//') || /[?#\\]/.test(rewritten)) {res.statusCode=400;return res.end('Invalid path');}
      incoming.searchParams.delete('__sg_path');
      req.url=rewritten+(incoming.searchParams.size?'?'+incoming.searchParams.toString():'');
    }
    await server.listeners('request')[0](req,res);
  } catch(e) {
    console.error('[vercel]',e.message);
    if (!res.headersSent) { res.writeHead(503,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify({error:'Supabase belum siap. Cek Environment Variables, jalankan supabase/schema.sql, lalu redeploy.'})); }
    else res.end();
  }
}
