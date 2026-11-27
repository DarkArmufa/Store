import { randomBytes, createHmac } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { username } from './common.js';

// Private runtime file: never ship this file in the ZIP or place it in public/.
export function readAdminState(path) {
  const read = () => {
    const value = JSON.parse(readFileSync(path, 'utf8'));
    if (!/^[a-f0-9]{64}$/.test(value.secret) || !/^[A-Za-z0-9_-]{24}$/.test(value.password))
      throw new Error('File .admin-auth.json tidak valid. Pulihkan file atau hapus untuk membuat identitas baru.');
    return value;
  };
  try { return read(); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const value = { secret: randomBytes(32).toString('hex'), password: randomBytes(18).toString('base64url') };
  try { writeFileSync(path, JSON.stringify(value) + '\n', { mode: 0o600, flag: 'wx' }); }
  catch (e) { if (e.code === 'EEXIST') return read(); throw e; }
  return value;
}

export function loadConfig() {
  const envPath = fileURLToPath(new URL('../.env', import.meta.url));
  if (!process.env.VERCEL && existsSync(envPath)) process.loadEnvFile(envPath);
  const { ADMIN_USERNAME, ADMIN_PASSWORD, SUPABASE_URL, SUPABASE_SECRET_KEY, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  if (!SUPABASE_URL) throw new Error('Isi SUPABASE_URL di Environment Variables.');
  let url;
  try { url=new URL(SUPABASE_URL); } catch { throw new Error('SUPABASE_URL tidak valid.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('SUPABASE_URL harus berupa HTTPS Project URL tanpa path.');
  const supabaseKey=(SUPABASE_SECRET_KEY || SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseKey || supabaseKey.startsWith('sb_publishable_')) throw new Error('Isi SUPABASE_SECRET_KEY (secret server) atau SUPABASE_SERVICE_ROLE_KEY.');
  if (!ADMIN_PASSWORD || Buffer.byteLength(ADMIN_PASSWORD)>256) throw new Error('Isi ADMIN_PASSWORD (maksimal 256 byte).');
  const adminName = username(ADMIN_USERNAME || 'armufa');
  const adminSessionSecret = createHmac('sha256',supabaseKey).update('store-gamers-admin-session-v1').digest('hex');
  const port=Number(process.env.PORT || 3000);
  if (!Number.isInteger(port)||port<1||port>65535) throw new Error('PORT tidak valid.');
  return {port,adminName,adminPassword:ADMIN_PASSWORD,adminSessionSecret,supabaseUrl:url.origin,supabaseKey,serverless:!!process.env.VERCEL};
}
