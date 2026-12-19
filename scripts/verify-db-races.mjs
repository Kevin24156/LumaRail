// Optional native PostgreSQL race test. Never connects to an existing database.
// Usage: node scripts/verify-db-races.mjs "C:/Program Files/PostgreSQL/18/bin"
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const bin = process.argv[2];
if (!bin) throw Error('Pass the path to an installed PostgreSQL bin directory.');
const exe = (name) => resolve(bin, name + (process.platform === 'win32' ? '.exe' : ''));
const base = await realpath(tmpdir());
const root = await mkdtemp(join(base, 'lumarail-pg-'));
const data = join(root, 'data'), passwordFile = join(root, 'password');
const password = randomBytes(24).toString('hex');
const socket = createServer().listen(0, '127.0.0.1');
await once(socket, 'listening');
const { port } = socket.address();
await new Promise((done) => socket.close(done));
const run = (name, args, options = {}) => exec(exe(name), args, { windowsHide: true, timeout: 60000, ...options });
const psql = (...args) => run('psql', ['-X', '-w', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-d', 'postgres', ...args], { env: { ...process.env, PGPASSWORD: password } });
const query = async (sql) => (await psql('-c', sql)).stdout.trim();
const user = '00000000-0000-4000-8000-000000000301';
const request = (n) => `00000000-0000-4000-8000-00000000040${n}`;
const reserve = (n, hash) => `select public.lumarail_reserve('${user}','${request(n)}',repeat('${hash}',64),'mock','Race','','static',50,'none','16:9',10,null)->>'id'`;
const balance = () => query(`select credit_balance from public.profiles where user_id='${user}'`);
const count = (type) => query(`select count(*) from public.credit_transactions where user_id='${user}' and transaction_type='${type}'`);
const race = (sql1, sql2) => Promise.allSettled([query(`begin; ${sql1}; select pg_sleep(1); commit;`), query(`begin; ${sql2}; select pg_sleep(1); commit;`)]);
let startAttempted = false;
try {
  await writeFile(passwordFile, password + '\n', { mode: 0o600 });
  await run('initdb', ['-D', data, '-U', 'postgres', '-A', 'scram-sha-256', '--pwfile', passwordFile, '--no-locale', '--encoding=UTF8']);
  await rm(passwordFile);
  startAttempted = true;
  await run('pg_ctl', ['-D', data, '-l', join(root, 'postgres.log'), '-o', `-p ${port} -h 127.0.0.1`, '-w', '-t', '30', 'start']);
  for (const file of ['supabase/tests/supabase-fixture.sql', 'supabase/migrations/202612190001_schema.sql', 'supabase/migrations/202612190002_job_functions.sql', 'supabase/migrations/202612190003_worker_and_storage.sql', 'supabase/tests/credits_and_security.sql']) await psql('-f', resolve(file));
  console.log('PASS native PostgreSQL: migrations and rollback regression');
  await query(`update public.lumarail_settings set worker_heartbeat_at=now() where singleton; insert into auth.users(id,email) values ('${user}','lumarail-race@example.invalid');`);
  const duplicates = await race(reserve(1,'a'), reserve(1,'a'));
  assert.ok(duplicates.every((r) => r.status === 'fulfilled'));
  assert.equal(duplicates[0].value, duplicates[1].value);
  assert.equal(await count('charge'), '1'); assert.equal(await balance(), '10');
  console.log('PASS simultaneous duplicate reservation: one charge');
  const competing = await race(reserve(2,'b'), reserve(3,'c'));
  assert.equal(competing.filter((r) => r.status === 'fulfilled').length, 1);
  assert.match(String(competing.find((r) => r.status === 'rejected')?.reason?.stderr), /INSUFFICIENT_CREDITS/);
  assert.equal(await count('charge'), '2'); assert.equal(await balance(), '0');
  console.log('PASS competing reservations: no negative balance');
  const [jobId, token] = (await query(`select id,lease_token from public.lumarail_claim(3) where request_id='${request(1)}'`)).split('|');
  assert.match(jobId, /^[a-f0-9-]{36}$/); assert.match(token, /^[a-f0-9-]{36}$/);
  const refund = `select public.lumarail_worker_step('${jobId}','${token}','fail','{}')`;
  const refunds = await race(refund, refund);
  assert.deepEqual(refunds.map((r) => r.status === 'fulfilled' ? r.value : 'error').sort(), ['f','t']);
  assert.equal(await count('refund'), '1'); assert.equal(await balance(), '10');
  assert.equal(await query(`select sum(amount) from public.credit_transactions where user_id='${user}'`), '10');
  console.log('PASS competing refunds: exactly one refund, reconciled ledger');
} catch (error) {
  console.error(error.stderr || error.message);
  try { console.error((await readFile(join(root,'postgres.log'),'utf8')).slice(-2000)); } catch { /* no server log */ }
  process.exitCode = 1;
} finally {
  // Only remove our verified, uniquely-created temporary directory after stopping its server.
  let stopped = !startAttempted;
  if (startAttempted) {
    try { await run('pg_ctl', ['-D', data, '-w', '-t', '30', '-m', 'fast', 'stop']); stopped = true; }
    catch {
      try { await run('pg_ctl', ['-D', data, 'status']); }
      catch (error) { if (error.code === 3) stopped = true; }
      if (!stopped) { console.error('Temporary PostgreSQL may still be running; inspect', root); process.exitCode = 1; }
    }
  }
  const actual = await realpath(root), rel = relative(base, actual);
  if (stopped && !isAbsolute(rel) && !rel.startsWith('..') && rel.startsWith('lumarail-pg-') && !rel.includes('/') && !rel.includes('\\')) await rm(actual, { recursive: true, force: true, maxRetries: 3 });
}
