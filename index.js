import { createRuntime } from './src/runtime.js';
try {
  const {server,config}=await createRuntime();
  server.listen(config.port,'0.0.0.0',()=>console.log('Store Gamers + Supabase siap di port '+config.port));
  for (const signal of ['SIGTERM','SIGINT']) process.on(signal,()=>server.close(()=>process.exit(0)));
} catch(e) { console.error('[startup]',e.message); process.exitCode=1; }
