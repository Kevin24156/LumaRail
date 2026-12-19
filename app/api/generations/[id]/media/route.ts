import { z } from 'zod';
import { getViewer } from '@/lib/auth';
import { jsonResult } from '@/lib/jobs/http';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  if (!viewer) return jsonResult({ error: 'Sign in first.' }, 401);
  const parsed = z.uuid().safeParse((await params).id);
  if (!parsed.success) return jsonResult({ error: 'Invalid generation.' }, 400);
  const id = parsed.data;
  const { supabase, user } = viewer;
  const { data: job, error } = await supabase.from('generations')
    .select('output_video_path,provider').eq('user_id', user.id).eq('id', id)
    .eq('status', 'completed').is('deleted_at', null).maybeSingle();
  if (error) return jsonResult({ error: 'Media lookup failed.' }, 503);
  const path = user.id + '/' + id + '/video.mp4';
  if (job?.output_video_path !== path) return jsonResult({ error: 'Video unavailable.' }, 404);
  const download = new URL(request.url).searchParams.get('download') === '1';
  const filename = 'lumarail-' + (job.provider === 'mock' ? 'demo-' : '') + id + '.mp4';
  const result = await supabase.storage.from('generation-outputs').createSignedUrl(
    path, 300, download ? { download: filename } : undefined,
  );
  if (result.error || !result.data?.signedUrl) return jsonResult({ error: 'Video unavailable.' }, 503);
  return new Response(null, { status: 307, headers: {
    Location: result.data.signedUrl, 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer',
  } });
}
