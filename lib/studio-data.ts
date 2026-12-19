import 'server-only';
import { requireViewer } from '@/lib/auth';

export const JOB_STATUSES = ['queued', 'processing', 'completed', 'failed'] as const;
export type JobStatus = typeof JOB_STATUSES[number];
export type GenerationRow = {
  id: string; prompt: string; negative_prompt: string | null; provider: string; model: string;
  camera_preset: string; motion_intensity: number; effect: string; aspect_ratio: string; duration: number;
  credit_cost: number; status: JobStatus; progress: number | null; safe_error: string | null;
  source_image_path: string | null; output_video_path: string | null; created_at: string;
};
export type GalleryItem = GenerationRow & { videoUrl: string | null; downloadUrl: string | null };
const fields = 'id,prompt,negative_prompt,provider,model,camera_preset,motion_intensity,effect,aspect_ratio,duration,credit_cost,status,progress,safe_error,source_image_path,output_video_path,created_at';

export async function getProfile() {
  const { user, supabase } = await requireViewer();
  const { data, error } = await supabase.from('profiles').select('credit_balance').eq('user_id', user.id).maybeSingle();
  return { balance: !error && typeof data?.credit_balance === 'number' ? data.credit_balance : null, error: error ? 'Could not load your credit balance.' : !data ? 'Your profile has not been created yet.' : null };
}

export async function getGenerations(limit = 100) {
  const { user, supabase } = await requireViewer();
  const { data, error } = await supabase.from('generations').select(fields).eq('user_id', user.id).is('deleted_at', null).order('created_at', { ascending: false }).limit(limit);
  return { jobs: (data ?? []) as GenerationRow[], error: error ? 'Could not load your generations. Please try again.' : null };
}

export async function getGallery(page: number, status?: JobStatus) {
  const { user, supabase } = await requireViewer();
  const size = 12;
  const start = (page - 1) * size;
  let query = supabase.from('generations').select(fields).eq('user_id', user.id).is('deleted_at', null);
  if (status) query = query.eq('status', status);
  const { data, error } = await query.order('created_at', { ascending: false }).order('id', { ascending: false })
    .range(start, start + size);
  const rows = (data ?? []) as GenerationRow[];
  const items: GalleryItem[] = rows.slice(0, size).map((job) => {
    const playable = job.status === 'completed' && job.output_video_path === user.id + '/' + job.id + '/video.mp4';
    const videoUrl = playable ? '/api/generations/' + job.id + '/media' : null;
    return { ...job, videoUrl, downloadUrl: videoUrl ? videoUrl + '?download=1' : null };
  });
  return { items, hasNext: rows.length > size, error: error ? 'Could not load your generations. Please try again.' : null };
}
