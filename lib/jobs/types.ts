import type { CameraPreset, Duration, Effect, Ratio } from '@/lib/settings';

export type ProviderName = 'openrouter' | 'mock';
export type JobStatus = 'queued' | 'processing' | 'completed' | 'failed';
export interface JobRecord {
  id: string; user_id: string; request_id: string; request_fingerprint: string;
  prompt: string; negative_prompt: string; camera_preset: CameraPreset; motion_intensity: number;
  effect: Effect; aspect_ratio: Ratio; duration: Duration; credit_cost: number;
  source_image_path: string | null; output_video_path: string | null; input_ready: boolean;
  provider: ProviderName; model: string; provider_job_id: string | null;
  provider_poll_url: string | null; provider_content_url: string | null;
  status: JobStatus; progress: number | null; retry_count: number; lease_token: string | null;
  submit_started_at: string | null; submitted_at: string | null; provider_completed_at: string | null;
  created_at: string; deadline_at: string; deleted_at: string | null;
}

export interface ProviderInput {
  jobId: string; prompt: string; duration: Duration; aspectRatio: Ratio; imageUrl?: string;
}
export interface Submission { providerJobId: string; pollUrl?: string }
export interface ProviderJob extends Submission {
  contentUrl?: string;
  submittedAt: string; prompt: string; duration: Duration; aspectRatio: Ratio;
}
export type PollResult =
  | { status: 'pending' | 'in_progress'; progress?: number }
  | { status: 'completed'; cost?: number; contentUrl?: string }
  | { status: 'failed' | 'cancelled' | 'expired' };

export interface VideoProvider {
  submit(input: ProviderInput): Promise<Submission>;
  poll(job: ProviderJob): Promise<PollResult>;
  download(job: ProviderJob): Promise<Uint8Array<ArrayBuffer>>;
}

export class ProviderError extends Error {
  constructor(public readonly disposition: 'retry' | 'rejected' | 'ambiguous') { super('Video provider request failed.'); }
}
