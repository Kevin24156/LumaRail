import { createHash } from 'node:crypto';
import { getViewer } from '@/lib/auth';
import { generationSchema, MAX_IMAGE_BYTES } from '@/lib/settings';
import { studioConfig } from '@/lib/studio-config';
import { createSupabaseAdmin } from '@/lib/supabase/admin';
import { PayloadTooLarge, readLimited } from '@/lib/jobs/bytes';
import { validateImage } from '@/lib/jobs/images';
import { jsonResult, sameOrigin } from '@/lib/jobs/http';
import type { JobRecord } from '@/lib/jobs/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const MAX_REQUEST = MAX_IMAGE_BYTES + 65536;
const reservationErrors: Record<string, [number, string]> = {
  PROFILE_MISSING: [409, 'Your credit profile is not ready.'],
  REQUEST_CONFLICT: [409, 'This request ID was already used for different inputs.'],
  INSUFFICIENT_CREDITS: [402, 'Not enough credits for this video.'],
  TOO_MANY_JOBS: [429, 'You have too many active generations. Try again when one finishes.'],
  LIVE_CAP_REACHED: [503, 'Live video generation is paused or has reached its daily limit.'],
  WORKER_NOT_READY: [503, 'The background worker is offline. Please try again later.'],
  INVALID_SETTINGS: [400, 'Unsupported generation settings.'],
};

export async function POST(request: Request) {
  if (!sameOrigin(request)) return jsonResult({ error: 'Invalid request origin.' }, 403);
  const viewer = await getViewer();
  if (!viewer) return jsonResult({ error: 'Sign in to create a video.' }, 401);
  const config = studioConfig();
  if (!config.mutationsReady) return jsonResult({ error: 'Generation is not configured yet.' }, 503);
  const contentType = request.headers.get('content-type') || '';
  if (!contentType.toLowerCase().startsWith('multipart/form-data;')) return jsonResult({ error: 'Invalid request format.' }, 400);
  if (Number(request.headers.get('content-length')) > MAX_REQUEST) return jsonResult({ error: 'Upload exceeds the allowed size.' }, 413);
  try {
    let form: FormData;
    try {
      const bytes = await readLimited(request.body, MAX_REQUEST);
      form = await new Response(bytes, { headers: { 'Content-Type': contentType } }).formData();
    } catch (error) {
      return jsonResult({ error: error instanceof PayloadTooLarge ? 'Upload exceeds the allowed size.' : 'Invalid form data.' }, error instanceof PayloadTooLarge ? 413 : 400);
    }
    // An old demo tab must never send a paid job after a server configuration change.
    // Only the server chooses the provider. The form can veto a mode change.
    if (form.getAll('mode').length !== 1 || form.get('mode') !== (config.demo ? 'demo' : 'live')) {
      return jsonResult({ error: 'Generation mode changed. Reload this page and review the cost before submitting.' }, 409);
    }
    if (form.getAll('input').length !== 1 || form.getAll('image').length > 1 || [...form.keys()].some((name) => name !== 'input' && name !== 'image' && name !== 'mode')) return jsonResult({ error: 'Invalid generation request.' }, 400);
    const raw = form.get('input'), source = form.get('image');
    if (typeof raw !== 'string' || (source !== null && !(source instanceof File))) return jsonResult({ error: 'Invalid generation request.' }, 400);
    let fields: unknown;
    try { fields = JSON.parse(raw); } catch { return jsonResult({ error: 'Invalid generation settings.' }, 400); }
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return jsonResult({ error: 'Invalid generation settings.' }, 400);
    const parsed = generationSchema.safeParse({ ...fields, hasImage: source !== null });
    if (!parsed.success) return jsonResult({ error: 'Check the prompt and video settings.' }, 400);
    const input = parsed.data;
    const image = source ? await validateImage(source) : null;
    if (source && !image) return jsonResult({ error: 'Upload a single-frame JPEG, PNG or WebP up to 16 megapixels and 3 MiB before and after processing.' }, 400);
    // Fingerprint original bytes so an encoder upgrade cannot break retries.
    const fingerprint = createHash('sha256').update(JSON.stringify(input)).update('\0')
      .update(source ? new Uint8Array(await source.arrayBuffer()) : new Uint8Array()).digest('hex');
    const admin = createSupabaseAdmin();
    const { data, error } = await admin.rpc('lumarail_reserve', {
      p_user_id: viewer.user.id, p_request_id: input.requestId, p_fingerprint: fingerprint,
      p_provider: config.demo ? 'mock' : 'openrouter', p_prompt: input.prompt, p_negative_prompt: input.negativePrompt,
      p_camera: input.cameraPreset, p_intensity: input.motionIntensity, p_effect: input.effect, p_ratio: input.aspectRatio, p_duration: input.duration, p_image_ext: image?.ext ?? null,
    });
    if (error) {
      const known = Object.hasOwn(reservationErrors, error.message) ? reservationErrors[error.message] : undefined;
      if (known) return jsonResult({ error: known[1] }, known[0]);
      console.error('LumaRail reservation failed', { code: error.code });
      return jsonResult({ error: 'Could not reserve credits. Retry the same request.' }, 503);
    }
    const job = data as JobRecord;
    if (!job?.id || job.user_id !== viewer.user.id) throw new Error('Invalid reservation response.');
    if (job.deleted_at) return jsonResult({ error: 'This request was already deleted. Start a new shot.' }, 409);
    if (job.status === 'queued' && !job.input_ready) {
      if (!image || job.source_image_path !== `${job.user_id}/${job.id}/source.${image.ext}`) throw new Error('Invalid reserved image path.');
      // Identical replay has identical validated bytes. An unfinished upload is
      // never eligible for provider submission; the worker refunds after 10m.
      await admin.storage.from('generation-inputs').upload(job.source_image_path, image.bytes, { contentType: image.mime, cacheControl: '0', upsert: true });
      const attached = await admin.rpc('lumarail_attach_input', { p_user_id: viewer.user.id, p_job_id: job.id });
      if (attached.error || attached.data !== true) return jsonResult({ error: 'Image upload could not be confirmed. Retry without changing settings; an expired reservation is refunded automatically.' }, 503);
    }
    return jsonResult({ id: job.id, status: job.status }, 202);
  } catch {
    console.error('LumaRail generation request interrupted');
    return jsonResult({ error: 'Could not confirm the request. Retry without changing the shot settings.' }, 503);
  }
}
