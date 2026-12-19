import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { expect, it, vi } from 'vitest';
import { POST } from '@/app/api/generations/route';
import { DELETE } from '@/app/api/generations/[id]/route';
import { runWorker } from '@/lib/jobs/worker';

// Exercise the production routes, worker, mock adapter and SQL together.
// The authentication boundary, Storage HTTP service and PostgREST transport
// are simulated here. The DB still checks object paths and ledger constraints.
const context = vi.hoisted(() => ({ admin: {} as object, demo:true, user: '00000000-0000-4000-8000-000000000901' }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth', () => ({ getViewer: async () => ({ user: { id: context.user } }) }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdmin: () => context.admin }));
vi.mock('@/lib/studio-config', () => ({ studioConfig: () => ({ demo: context.demo, mutationsReady: true }) }));

it('runs authenticated-handler demo success, replay, failure, refund, deletion and expired upload paths with fixtures', async () => {
  const db = new PGlite();
  const owner = context.user;
  const origin = 'http://localhost:3000';
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', origin);
  const files = new Map<string, Uint8Array>();
  const http = vi.fn<typeof fetch>(() => { throw Error('Unexpected network call'); });
  const query = async (sql: string, values: unknown[] = []) => (await db.query<Record<string, unknown>>(sql, values)).rows;
  const get = async (id: string) => (await query('select * from public.generations where id=$1', [id]))[0];
  const balance = async () => (await query('select credit_balance from public.profiles where user_id=$1', [owner]))[0].credit_balance;
  const advance = async () => {
    await db.exec("update public.generations set next_attempt_at=now() where status in ('queued','processing')");
    const result = await runWorker();
    expect(result.errors).toBe(0);
    return result.claimed;
  };
  try {
    await db.exec(await readFile('supabase/tests/supabase-fixture.sql', 'utf8'));
    for (const path of (await readdir('supabase/migrations')).filter((f) => f.endsWith('.sql')).sort()) {
      await db.exec(await readFile('supabase/migrations/' + path, 'utf8'));
    }
    await query('insert into auth.users(id) values ($1)', [owner]);
    vi.stubGlobal('fetch', http);
    let failUpload = false;
    context.admin = {
      async rpc(name: string, args: Record<string, unknown>) {
        if (!/^lumarail_[a-z_]+$/.test(name) || Object.keys(args).some((key) => !/^p_[a-z_]+$/.test(key))) throw Error('Invalid test RPC');
        const placeholders = Object.keys(args).map((key, i) => key + ' => $' + (i + 1)).join(',');
        const call = 'public.' + name + '(' + placeholders + ')';
        const values = Object.values(args).map((v) => typeof v === 'object' && v !== null ? JSON.stringify(v) : v);
        if (name === 'lumarail_claim') return { data: await query('select * from ' + call, values) };
        return { data: (await query('select ' + call + ' as result', values))[0].result };
      },
      storage: { from: (bucket: string) => ({
        async upload(path: string, bytes: Uint8Array) {
          if (failUpload) return { error: 'Storage unavailable' };
          files.set(bucket + '/' + path, bytes);
          await query('insert into storage.objects(bucket_id,name) values ($1,$2) on conflict do nothing', [bucket, path]);
          return { error: null };
        },
        async remove(paths: string[]) {
          for (const path of paths) {
            files.delete(bucket + '/' + path);
            await query('delete from storage.objects where bucket_id=$1 and name=$2', [bucket,path]);
          }
          return { error: null };
        },
      }) },
      from: () => ({ select: () => ({ or: () => ({ is: () => ({ lte: (_field: string, cutoff: string) => ({
        limit: async () => ({ data: await query("select * from public.generations where (status='failed' or deleted_at is not null) and media_cleaned_at is null and updated_at <= $1", [cutoff]) }),
      }) }) }) }) }),
    };
    expect(await advance()).toBe(0);
    const image = new File([new Uint8Array(await readFile('public/icons/icon-192.png'))], 'image.png', { type: 'image/png' });
    const submit = (requestId: string, prompt: string, includeImage = false, mode = 'demo') => {
      const body = new FormData();
      body.set('mode', mode);
      body.set('input', JSON.stringify({ requestId, prompt, cameraPreset:'orbit', motionIntensity:45, duration:5, aspectRatio:'16:9' }));
      if (includeImage) body.set('image', image);
      return POST(new Request(origin + '/api/generations', { method:'POST', headers:{ origin }, body }));
    };
    const key = crypto.randomUUID();
    const response = await submit(key, '', true);
    expect(response.status).toBe(202);
    const { id } = await response.json();
    expect((await (await submit(key, '', true)).json()).id).toBe(id);
    expect(await balance()).toBe(15);
    expect((await get(id)).input_ready).toBe(true);
    expect(await advance()).toBe(1);
    expect((await get(id)).provider_job_id).toBe('mock-' + id);
    await advance();
    expect((await get(id)).status).toBe('queued');
    await query("update public.generations set submitted_at=now()-interval '50 seconds' where id=$1", [id]);
    await advance();
    expect((await get(id)).status).toBe('processing');
    await query("update public.generations set submitted_at=now()-interval '100 seconds' where id=$1", [id]);
    await advance();
    expect((await get(id)).provider_completed_at).toBeTruthy();
    await advance();
    const completed = await get(id);
    expect(completed.status).toBe('completed');
    const bytes = files.get('generation-outputs/' + completed.output_video_path);
    expect(Buffer.from(bytes!).equals(await readFile('public/demo/16x9-5s.mp4'))).toBe(true);
    const remove = () => DELETE(new Request(origin + '/api/generations/' + id, { method:'DELETE', headers:{ origin } }), { params:Promise.resolve({ id }) });
    context.user = crypto.randomUUID();
    expect((await remove()).status).toBe(409);
    context.user = owner;
    expect((await remove()).status).toBe(200);
    expect((await submit(key, '', true)).status).toBe(409);
    // Move the worker's cleanup clock past the grace period.
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 360000);
    expect((await runWorker()).cleaned).toBe(1);
    clock.mockRestore();
    expect(files.size).toBe(0);
    const failId = (await (await submit(crypto.randomUUID(), '[demo-fail] test')).json()).id;
    expect(await balance()).toBe(10);
    await advance();
    await query("update public.generations set submitted_at=now()-interval '100 seconds' where id=$1", [failId]);
    await advance();
    expect((await get(failId)).status).toBe('failed');
    expect(await advance()).toBe(0);
    expect(await balance()).toBe(15);
    failUpload = true;
    expect((await submit(crypto.randomUUID(), '', true)).status).toBe(503);
    expect(await balance()).toBe(10);
    expect(await advance()).toBe(0);
    await db.exec("update public.generations set created_at=now()-interval '11 minutes' where not input_ready");
    await advance();
    expect(await balance()).toBe(15);
    expect(http).not.toHaveBeenCalled();
    // Only this isolated DB can reserve live-mode jobs. Fetch has been replaced
    // with a rejecting stub before any provider is constructed.
    context.demo = false;
    expect((await submit(crypto.randomUUID(), 'stale demo tab')).status).toBe(409);
    expect(await balance()).toBe(15);
    vi.stubEnv('OPENROUTER_API_KEY', 'fixture-only');
    await db.exec('update public.lumarail_settings set daily_live_credit_limit=15');
    failUpload = false;
    const lost = (await (await submit(crypto.randomUUID(), 'Interrupted', false, 'live')).json()).id;
    await advance();
    expect((await get(lost)).provider_outcome_uncertain).toBe(true);
    expect(await advance()).toBe(0);
    expect(http).toHaveBeenCalledTimes(1);
    expect(await balance()).toBe(15);
    const stuck = (await (await submit(crypto.randomUUID(), 'Crash after begin', false, 'live')).json()).id;
    await query("select public.lumarail_worker_step(id,lease_token,'begin','{}') from public.lumarail_claim(1) where id=$1", [stuck]);
    await query("update public.generations set lease_until=now()-interval '1 minute' where id=$1", [stuck]);
    await advance();
    expect((await get(stuck)).status).toBe('failed');
    expect(await balance()).toBe(15);
    expect(http).toHaveBeenCalledTimes(1);
    const pollUrl = 'https://openrouter.ai/api/v1/videos/fixture-1';
    const contentUrl = pollUrl + '/content?index=0';
    http.mockResolvedValueOnce(Response.json({ id:'fixture-1', polling_url:pollUrl }, { status:202 }))
      .mockResolvedValueOnce(new Response(null, { status:503 }))
      .mockResolvedValueOnce(Response.json({ id:'fixture-1', status:'completed', unsigned_urls:[contentUrl] }))
      .mockResolvedValueOnce(new Response(new Uint8Array(bytes!), { headers:{'Content-Type':'video/mp4'} }));
    const live = (await (await submit(crypto.randomUUID(), 'Fixture job', false, 'live')).json()).id;
    await advance();
    expect((await get(live)).provider_poll_url).toBe(pollUrl);
    await advance();
    expect((await get(live)).retry_count).toBe(1);
    await advance();
    expect((await get(live)).provider_content_url).toBe(contentUrl);
    await advance();
    expect((await get(live)).status).toBe('completed');
    expect(http.mock.calls.slice(1).map(([url]) => url)).toEqual(['https://openrouter.ai/api/v1/videos',pollUrl,pollUrl,contentUrl]);
    expect(await balance()).toBe(10);
  } finally {
    context.user = owner;
    context.demo = true;
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await db.close();
  }
}, 30000);
