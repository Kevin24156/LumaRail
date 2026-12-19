import { z } from 'zod';
import { getViewer } from '@/lib/auth';
import { jsonResult, sameOrigin } from '@/lib/jobs/http';
import { createSupabaseAdmin } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return jsonResult({ error: 'Invalid request origin.' }, 403);
  const viewer = await getViewer();
  if (!viewer) return jsonResult({ error: 'Sign in first.' }, 401);
  const parsed = z.uuid().safeParse((await params).id);
  if (!parsed.success) return jsonResult({ error: 'Invalid generation.' }, 400);
  try {
    const { data, error } = await createSupabaseAdmin().rpc('lumarail_soft_delete', { p_user_id: viewer.user.id, p_job_id: parsed.data });
    if (error) return jsonResult({ error: 'Could not delete this generation.' }, 503);
    if (data !== true) return jsonResult({ error: 'Only your completed or failed generations can be deleted.' }, 409);
    return jsonResult({ deleted: true });
  } catch { return jsonResult({ error: 'Could not delete this generation.' }, 503); }
}
