import { z } from 'zod';
import { MAX_IMAGE_BYTES } from './video-config';
export { MODEL, RESOLUTION, MAX_IMAGE_BYTES } from './video-config';

export const DURATIONS = [5, 10] as const;
export const RATIOS = ['16:9', '9:16', '1:1'] as const;
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const CAMERAS = [
  { id: 'zoom-in', label: 'Zoom in', symbol: '↗', direction: 'Smooth optical zoom toward the subject' },
  { id: 'zoom-out', label: 'Zoom out', symbol: '↙', direction: 'Smooth optical zoom away from the subject' },
  { id: 'pan-left', label: 'Pan left', symbol: '←', direction: 'Rotate the camera horizontally toward the left' },
  { id: 'pan-right', label: 'Pan right', symbol: '→', direction: 'Rotate the camera horizontally toward the right' },
  { id: 'orbit', label: 'Orbit', symbol: '⟳', direction: 'Arc the camera around the subject, keeping it framed' },
  { id: 'dolly', label: 'Dolly', symbol: '⇢', direction: 'Translate the camera smoothly forward through the scene' },
  { id: 'crane-up', label: 'Crane up', symbol: '↑', direction: 'Lift the camera vertically for a sweeping reveal' },
  { id: 'handheld', label: 'Handheld', symbol: '≈', direction: 'Natural restrained handheld camera movement' },
  { id: 'static', label: 'Static', symbol: '□', direction: 'Fixed tripod shot with no camera movement' },
] as const;
export const CAMERA_IDS = ['zoom-in', 'zoom-out', 'pan-left', 'pan-right', 'orbit', 'dolly', 'crane-up', 'handheld', 'static'] as const;
export const EFFECTS = [
  { id: 'none', label: 'Natural', instruction: '' },
  { id: 'film', label: 'Film grain', instruction: 'Fine analog film grain, softly rolled-off highlights' },
  { id: 'haze', label: 'Atmospheric', instruction: 'Subtle atmospheric haze and volumetric lighting' },
  { id: 'slow-motion', label: 'Slow motion', instruction: 'Gracefully slowed subject movement with cinematic pacing' },
] as const;
export const EFFECT_IDS = ['none', 'film', 'haze', 'slow-motion'] as const;

export const generationSchema = z.object({
  requestId: z.uuid(),
  prompt: z.string().trim().max(2000),
  negativePrompt: z.string().trim().max(500).default(''),
  cameraPreset: z.enum(CAMERA_IDS),
  motionIntensity: z.number().int().min(0).max(100),
  effect: z.enum(EFFECT_IDS).default('none'),
  aspectRatio: z.enum(RATIOS),
  duration: z.union([z.literal(5), z.literal(10)]),
  hasImage: z.boolean(),
}).strict().superRefine((input, ctx) => {
  if (!input.prompt && !input.hasImage) ctx.addIssue({ code: 'custom', path: ['prompt'], message: 'Describe your shot or upload an image.' });
});

export type GenerationInput = z.infer<typeof generationSchema>;
export type CameraPreset = GenerationInput['cameraPreset'];
export type Effect = GenerationInput['effect'];
export type Ratio = GenerationInput['aspectRatio'];
export type Duration = GenerationInput['duration'];

export function estimateCredits(duration: Duration) { return duration; }
export function estimateUsd(duration: Duration) { return duration * 0.05; }

export function imageValidationError(file: Pick<File, 'type' | 'size'>): string | null {
  if (!IMAGE_TYPES.some((type) => type === file.type)) return 'Choose a JPEG, PNG or WebP image.';
  if (file.size === 0 || file.size > MAX_IMAGE_BYTES) return 'Choose an image smaller than 3 MiB.';
  return null;
}

export function composePrompt(input: GenerationInput): string {
  const camera = CAMERAS.find((item) => item.id === input.cameraPreset)!;
  const effect = EFFECTS.find((item) => item.id === input.effect)!;
  return [
    input.prompt || 'Animate the provided image naturally while preserving the subject and composition.',
    `Camera: ${camera.direction}.`,
    `Scene motion: ${input.motionIntensity < 34 ? 'subtle' : input.motionIntensity < 67 ? 'moderate' : 'pronounced'}.`,
    effect.instruction && `Visual style: ${effect.instruction}.`,
    input.negativePrompt && `Avoid: ${input.negativePrompt}.`,
  ].filter(Boolean).join(' ');
}
