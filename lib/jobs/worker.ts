import 'server-only';
import { createSupabaseAdmin, type AdminClient } from '@/lib/supabase/admin';
import { composePrompt, generationSchema } from '@/lib/settings';
import { providerFor } from './providers';
import { ProviderError, type JobRecord, type ProviderJob, type Submission } from './types';

const MAX_RETRIES = 6;
type Step = 'begin' | 'accepted' | 'pending' | 'processing' | 'provider_completed' | 'retry' | 'complete' | 'fail';

function outputPath(job: Pick<JobRecord, 'user_id' | 'id'>) { return `${job.user_id}/${job.id}/video.mp4`; }

async function processJob(admin: AdminClient, job: JobRecord) {
  const token = job.lease_token;
  if (!token) return;
  const step = async (action: Step, value: Record<string, string | number | boolean> = {}) => {
    const { data, error } = await admin.rpc('lumarail_worker_step', { p_job_id: job.id, p_token: token, p_action: action, p_value: value });
    if (error) throw new Error('Worker transition failed.');
    return data === true;
  };
  const fail = (message: string, uncertain = false) => step('fail', { message, uncertain });
  const retry = (message: string, error?: unknown) => {
    const permanent = error instanceof ProviderError && error.disposition === 'rejected';
    if (permanent || job.retry_count + 1 >= MAX_RETRIES) return fail(message, job.provider === 'openrouter' && !!job.provider_job_id && !job.provider_completed_at);
    return step('retry');
  };

  if (!job.input_ready) { await fail('The image upload expired. Your credits were refunded.'); return; }
  if (job.submit_started_at && !job.provider_job_id) {
    await fail('Submission could not be confirmed. Your credits were refunded.', job.provider === 'openrouter'); return;
  }
  // A previous worker may have stored the file just before a timeout.
  if (job.provider_completed_at && await step('complete')) return;
  if (Date.now() >= Date.parse(job.deadline_at)) {
    await fail('The generation timed out. Your credits were refunded.', job.provider === 'openrouter' && !!job.provider_job_id && !job.provider_completed_at); return;
  }
  let provider;
  try { provider = providerFor(job.provider); }
  catch (error) { await retry('The video provider is unavailable. Your credits were refunded.', error); return; }

  if (!job.provider_job_id) {
    // Preflight anything that can fail before marking the non-repeatable POST.
    let imageUrl: string | undefined;
    if (job.source_image_path && job.provider === 'openrouter') {
      if (!job.source_image_path.startsWith(`${job.user_id}/${job.id}/`)) { await fail('Invalid source image. Your credits were refunded.'); return; }
      const { data, error } = await admin.storage.from('generation-inputs').createSignedUrl(job.source_image_path, 900);
      if (error || !data?.signedUrl) { await retry('The source image could not be retrieved. Your credits were refunded.'); return; }
      imageUrl = data.signedUrl;
    }
    const parsed = generationSchema.safeParse({ requestId: job.request_id, prompt: job.prompt, negativePrompt: job.negative_prompt, cameraPreset: job.camera_preset, motionIntensity: job.motion_intensity, effect: job.effect, aspectRatio: job.aspect_ratio, duration: job.duration, hasImage: !!job.source_image_path });
    if (!parsed.success) { await fail('Invalid saved settings. Your credits were refunded.'); return; }
    if (!await step('begin')) return;
    let submission: Submission;
    try { submission = await provider.submit({ jobId: job.id, prompt: composePrompt(parsed.data), aspectRatio: job.aspect_ratio, duration: job.duration, imageUrl }); }
    catch (error) {
      const rejected = error instanceof ProviderError && error.disposition === 'rejected';
      await fail(rejected ? 'The provider rejected the request. Your credits were refunded.' : 'Submission could not be confirmed. Your credits were refunded.', !rejected && job.provider === 'openrouter');
      return;
    }
    const { providerJobId, pollUrl } = submission;
    // Retry the DB persistence, NOT the paid request. A crashed worker with the
    // send marker but no recorded upstream ID will refund and flag uncertainty.
    for (let attempt = 0; attempt < 2; attempt++) {
      try { if (await step('accepted', { providerJobId, ...(pollUrl ? { pollUrl } : {}) })) return; break; }
      catch { /* Response may have been lost after DB commit. */ }
    }
    const { data } = await admin.from('generations').select('provider_job_id').eq('id', job.id).maybeSingle();
    if (data?.provider_job_id !== providerJobId) console.error('LumaRail: accepted provider ID needs reconciliation', { jobId: job.id });
    return;
  }

  if (!job.submitted_at) { await fail('Job submission data is missing. Your credits were refunded.', job.provider === 'openrouter'); return; }
  const upstream: ProviderJob = { pollUrl: job.provider_poll_url ?? undefined, contentUrl: job.provider_content_url ?? undefined, providerJobId: job.provider_job_id, submittedAt: job.submitted_at, prompt: job.prompt, duration: job.duration, aspectRatio: job.aspect_ratio };
  if (!job.provider_completed_at) {
    let result;
    try { result = await provider.poll(upstream); }
    catch (error) { await retry('The provider stopped responding. Your credits were refunded.', error); return; }
    if (result.status === 'failed' || result.status === 'cancelled' || result.status === 'expired') {
      await fail('The video provider could not finish this generation. Your credits were refunded.'); return;
    }
    if (result.status === 'completed') {
      await step('provider_completed', { ...(result.cost === undefined ? {} : { cost: result.cost }), ...(result.contentUrl ? { contentUrl: result.contentUrl } : {}) }); return;
    }
    const progress = 'progress' in result ? result.progress : undefined;
    await step(result.status === 'pending' ? 'pending' : 'processing', progress === undefined ? {} : { progress });
    return;
  }

  let video: Uint8Array<ArrayBuffer>;
  try { video = await provider.download(upstream); }
  catch (error) { await retry('The completed video could not be downloaded. Your credits were refunded.', error); return; }
  await admin.storage.from('generation-outputs').upload(outputPath(job), video, { contentType: 'video/mp4', cacheControl: '0', upsert: true });
  // The upload may have completed despite a network error; SQL verifies existence.
  if (await step('complete')) return;
  await retry('The completed video could not be stored. Your credits were refunded.');
}

async function cleanup(admin: AdminClient) {
  // Grace period exceeds the worker lease/function limit and covers upload races.
  const { data, error } = await admin.from('generations').select('id,user_id,source_image_path').or('status.eq.failed,deleted_at.not.is.null').is('media_cleaned_at', null).lte('updated_at', new Date(Date.now() - 5 * 60000).toISOString()).limit(5);
  if (error) throw new Error('Cleanup scan failed.');
  const results = await Promise.allSettled((data ?? []).map(async (job) => {
    const operations = [admin.storage.from('generation-outputs').remove([outputPath(job)])];
    if (job.source_image_path?.startsWith(`${job.user_id}/${job.id}/`)) operations.push(admin.storage.from('generation-inputs').remove([job.source_image_path]));
    if ((await Promise.all(operations)).some((result) => result.error)) return false;
    const marked = await admin.rpc('lumarail_mark_cleaned', { p_job_id: job.id });
    return !marked.error && marked.data === true;
  }));
  return results.filter((result) => result.status === 'fulfilled' && result.value).length;
}

export async function runWorker() {
  const admin = createSupabaseAdmin();
  const { data, error } = await admin.rpc('lumarail_claim', { p_limit: 3 });
  if (error) throw new Error('Could not claim jobs.');
  const jobs = (data ?? []) as JobRecord[];
  const [results, cleaned] = await Promise.all([
    Promise.allSettled(jobs.map((job) => processJob(admin, job))),
    cleanup(admin).catch(() => { console.error('LumaRail media cleanup failed'); return 0; }),
  ]);
  const errors = results.filter((item) => item.status === 'rejected').length;
  if (errors) console.error('LumaRail worker will recover expired leases', { count: errors });
  return { claimed: jobs.length, errors, cleaned };
}
