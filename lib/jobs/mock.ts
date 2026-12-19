import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { hasMp4Header, MAX_VIDEO_BYTES } from './bytes';
import { ProviderError, type VideoProvider } from './types';

// Six bundled original sample clips, selected by real duration and framing.
// The adapter shares the durable job, storage and credit path with OpenRouter.
export const mockProvider: VideoProvider = {
  async submit(input) { return { providerJobId: "mock-" + input.jobId }; },
  async poll(job) {
    const age = Date.now() - Date.parse(job.submittedAt);
    if (age < 25000) return { status: 'pending', progress: 10 };
    if (age < 90000) return { status: 'in_progress', progress: Math.min(95, Math.floor(20 + age / 1300)) };
    if (job.prompt.trim().startsWith('[demo-fail]')) return { status: 'failed' };
    return { status: 'completed', cost: 0 };
  },
  async download(job) {
    // All components come from constrained DB settings, never arbitrary paths.
    if (![5,10].includes(job.duration) || !['16:9','9:16','1:1'].includes(job.aspectRatio)) throw new ProviderError('rejected');
    const file = await readFile(join(process.cwd(), 'public', 'demo', `${job.aspectRatio.replace(':','x')}-${job.duration}s.mp4`));
    if (file.length > MAX_VIDEO_BYTES || !hasMp4Header(file)) throw new ProviderError('rejected');
    return new Uint8Array(file);
  },
};
