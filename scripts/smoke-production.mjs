// Run after npm run build. The test deliberately uses no Supabase/provider credentials.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const socket = createServer().listen(0, '127.0.0.1');
await once(socket, 'listening');
const { port } = socket.address();
await new Promise((done) => socket.close(done));
const origin = `http://127.0.0.1:${port}`;
// Next inlines NEXT_PUBLIC_* at build time. The local HTTP test server
// listens on a random port, while the accepted browser Origin stays fixed.
if (existsSync('.env.local')) process.loadEnvFile('.env.local');
const siteOrigin = new URL(process.env.NEXT_PUBLIC_SITE_URL || origin).origin;
if (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
  throw Error('Use a separate credential-free build for this anonymous HTTP smoke test.');
}
const secret = 'smoke-only-dummy-secret-not-for-deployment';
const server = spawn(process.execPath, [resolve('node_modules/next/dist/bin/next'), 'start', '-p', String(port), '-H', '127.0.0.1'], {
  env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: '', NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '', SUPABASE_SERVICE_ROLE_KEY: '', OPENROUTER_API_KEY: '', CRON_SECRET: secret, NEXT_PUBLIC_SITE_URL: siteOrigin },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let logs = '';
for (const stream of [server.stdout, server.stderr]) stream.on('data', (chunk) => { logs = (logs + chunk).slice(-8000); });
const request = (path, init = {}) => fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(5000), ...init });
let count = 0;
async function check(path, expected, init = {}, validate = () => {}) {
  const response = await request(path, init);
  assert.equal(response.status, expected, `${init.method || 'GET'} ${path}`);
  await validate(response);
  console.log(`PASS ${init.method || 'GET'} ${path} (${expected})`);
  count++;
}
try {
  let started = false;
  for (let i = 0; i < 60 && server.exitCode === null; i++) {
    try { const response = await request('/'); if (response.ok) { started = true; break; } } catch { /* wait for Next */ }
    await sleep(250);
  }
  assert.ok(started, 'Production server did not start');
  await check('/', 200, {}, async (r) => assert.match(await r.text(), /LumaRail/));
  await check('/sign-in', 200, {}, async (r) => assert.match(await r.text(), /Supabase is not configured/));
  await check('/sign-up', 200, {}, async (r) => assert.match(await r.text(), /Supabase is not configured/));
  for (const path of ['/dashboard', '/create', '/gallery']) await check(path, 307, {}, (r) => assert.equal(new URL(r.headers.get('location'), origin).pathname, '/sign-in'));
  await check('/auth/callback', 307, {}, (r) => assert.match(r.headers.get('location'), /\/sign-in\?confirmation=failed$/));
  await check('/api/generations', 403, { method: 'POST', headers: { Origin: 'https://example.invalid' } });
  await check('/api/generations', 401, { method: 'POST', headers: { Origin: siteOrigin } }, (r) => assert.match(r.headers.get('cache-control'), /no-store/));
  await check('/api/generations/00000000-0000-4000-8000-000000000001', 401, { method: 'DELETE', headers: { Origin: siteOrigin } });
  await check('/api/generations/00000000-0000-4000-8000-000000000001/media', 401);
  await check('/api/worker', 401);
  await check('/api/worker', 503, { headers: { Authorization: `Bearer ${secret}` } });
  await check('/manifest.webmanifest', 200, {}, async (r) => assert.equal((await r.json()).display, 'standalone'));
  await check('/sw.js', 200, {}, (r) => assert.match(r.headers.get('cache-control'), /no-store/));
  await check('/offline.html', 200);
  await check('/icons/icon-192.png', 200, { method: 'HEAD' }, (r) => assert.match(r.headers.get('content-type'), /image\/png/));
  console.log(`${count} production HTTP checks passed (no credentials, no generation).`);
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  if (server.exitCode === null) { server.kill(); await once(server, 'exit'); }
}
