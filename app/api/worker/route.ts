import { createHash, timingSafeEqual } from 'node:crypto';
import { runWorker } from '@/lib/jobs/worker';
import { jsonResult } from '@/lib/jobs/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || secret.length < 32) return jsonResult({ error: 'Worker is not configured.' }, 503);
  const digest = (s: string) => createHash('sha256').update(s).digest();
  if (!timingSafeEqual(digest(request.headers.get('authorization') || ''), digest(`Bearer ${secret}`))) return jsonResult({ error: 'Unauthorized.' }, 401);
  try { return jsonResult(await runWorker()); }
  catch { console.error('LumaRail worker invocation failed'); return jsonResult({ error: 'Worker could not process jobs.' }, 503); }
}
