import { MODEL, RESOLUTION } from '../video-config';
import { hasMp4Header, MAX_VIDEO_BYTES, PayloadTooLarge, readLimited } from './bytes';
import { ProviderError, type VideoProvider, type PollResult } from './types';

const BASE = 'https://openrouter.ai/api/v1/videos';
const rejectedCodes = new Set([400,401,402,403,404,413,429]);
type ApiJob = { id?: unknown; status?: unknown; polling_url?: unknown; unsigned_urls?: unknown; usage?: { cost?: unknown } | null };

// Preserve the issued URL. Only authenticate requests to this configured origin,
// bound to this exact job. Reject credentials, redirects, fragments and signed links.
function issuedUrl(raw: unknown, id: string, content = false) {
  if (typeof raw !== 'string' || raw.length > 2048 || !raw.startsWith(BASE + '/')) throw new Error('Invalid job URL.');
  const url = new URL(raw);
  const expected = '/api/v1/videos/' + encodeURIComponent(id) + (content ? '/content' : '');
  if (url.href !== raw || url.origin !== new URL(BASE).origin || url.username || url.password ||
      url.hash || url.pathname !== expected || url.search !== (content ? '?index=0' : '')) throw new Error('Invalid job URL.');
  return raw;
}

export function createOpenRouterProvider(apiKey: string, http: typeof fetch = fetch): VideoProvider {
  const headers = { Authorization: `Bearer ${apiKey}` };
  async function json(response: Response): Promise<ApiJob> {
    const bytes = await readLimited(response.body, 128 * 1024);
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid provider response.');
    return parsed as ApiJob;
  }
  return {
    async submit(input) {
      try {
        const body = { model: MODEL, prompt: input.prompt, duration: input.duration, resolution: RESOLUTION, aspect_ratio: input.aspectRatio,
          ...(input.imageUrl ? { frame_images: [{ type: 'image_url', image_url: { url: input.imageUrl }, frame_type: 'first_frame' }] } : {}) };
        const response = await http(BASE, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body), redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000) });
        if (response.status !== 202) {
          await response.body?.cancel().catch(() => undefined);
          throw new ProviderError(rejectedCodes.has(response.status) ? 'rejected' : 'ambiguous');
        }
        const data = await json(response);
        if (typeof data.id !== 'string' || !/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,511}$/.test(data.id)) throw new ProviderError('ambiguous');
        return { providerJobId: data.id, pollUrl: issuedUrl(data.polling_url, data.id) };
      } catch (error) { throw error instanceof ProviderError ? error : new ProviderError('ambiguous'); }
    },
    async poll(job): Promise<PollResult> {
      try {
        const response = await http(issuedUrl(job.pollUrl, job.providerJobId), { headers, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(12000) });
        if (!response.ok) { await response.body?.cancel().catch(() => undefined); throw new ProviderError('retry'); }
        const data = await json(response);
        if (data.id !== job.providerJobId) throw new ProviderError('retry');
        switch (data.status) {
          case 'pending': case 'in_progress': case 'failed': case 'cancelled': case 'expired': return { status: data.status };
          case 'completed': {
            const cost = data.usage?.cost;
            const contentUrl = issuedUrl(Array.isArray(data.unsigned_urls) ? data.unsigned_urls[0] : null, job.providerJobId, true);
            return { status: 'completed', contentUrl, ...(typeof cost === 'number' && Number.isFinite(cost) && cost >= 0 ? { cost } : {}) };
          }
          default: throw new ProviderError('retry');
        }
      } catch (error) { throw error instanceof ProviderError ? error : new ProviderError('retry'); }
    },
    async download(job) {
      try {
        const response = await http(issuedUrl(job.contentUrl, job.providerJobId, true), { headers, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(19000) });
        if (response.status !== 200) { await response.body?.cancel().catch(() => undefined); throw new ProviderError('retry'); }
        const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
        if ((type !== 'video/mp4' && type !== 'application/octet-stream') || Number(response.headers.get('content-length')) > MAX_VIDEO_BYTES) {
          await response.body?.cancel().catch(() => undefined); throw new ProviderError('rejected');
        }
        const bytes = await readLimited(response.body, MAX_VIDEO_BYTES);
        if (!hasMp4Header(bytes)) throw new ProviderError('rejected');
        return bytes;
      } catch (error) { throw error instanceof ProviderError ? error : new ProviderError(error instanceof PayloadTooLarge ? 'rejected' : 'retry'); }
    },
  };
}
