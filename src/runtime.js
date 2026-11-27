import { loadConfig } from './config.js';
import { makeDatabase } from './supabase.js';
import { initialize } from './database.js';
import { ensurePushKeys } from './push.js';
import { cleanAdminSessions } from './auth.js';
import { makeServer } from './http.js';
export async function createRuntime({config=loadConfig(), transport=fetch}={}) {
  const db=makeDatabase(config,transport);
  await initialize(db,config.adminName);
  await ensurePushKeys(db);
  // Only expired records are pruned; no persistent runtime files required.
  await Promise.all(['sessions','admin_sessions','push_devices'].map(name=>db.collection(name).deleteMany({expiresAt:{$lte:new Date()}})));
  await db.collection('rate_limits').deleteMany({until:{$lte:Date.now()}});
  await cleanAdminSessions(db,config);
  return {config,db,server:makeServer(db,config)};
}
