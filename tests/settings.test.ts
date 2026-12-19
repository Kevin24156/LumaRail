import { describe, expect, it } from 'vitest';
import { composePrompt, estimateCredits, estimateUsd, generationSchema, imageValidationError, MAX_IMAGE_BYTES } from '@/lib/settings';

const request = {
  requestId: '93e10382-f2f1-4bd0-8022-a2a78d6d5100', prompt: 'A desert at sunrise', negativePrompt: '',
  cameraPreset: 'dolly', motionIntensity: 45, effect: 'none', aspectRatio: '16:9', duration: 5, hasImage: false,
};

describe('generation settings', () => {
  it('accepts text and first-frame requests', () => {
    expect(generationSchema.safeParse(request).success).toBe(true);
    expect(generationSchema.safeParse({ ...request, prompt: '', hasImage: true }).success).toBe(true);
  });
  it('rejects blank requests and unsupported settings', () => {
    expect(generationSchema.safeParse({ ...request, prompt: '   ' }).success).toBe(false);
    expect(generationSchema.safeParse({ ...request, duration: 12 }).success).toBe(false);
    expect(generationSchema.safeParse({ ...request, aspectRatio: '2:1' }).success).toBe(false);
    expect(generationSchema.safeParse({ ...request, motionIntensity: 101 }).success).toBe(false);
    expect(generationSchema.safeParse({ ...request, creditCost: 0 }).success).toBe(false);
  });
  it('calculates expected pricing', () => {
    expect(estimateCredits(10)).toBe(10);
    expect(estimateUsd(5)).toBe(0.25);
    expect(estimateUsd(10)).toBe(0.5);
  });
  it('expresses unsupported direct controls in the prompt', () => {
    const input = generationSchema.parse({ ...request, effect: 'film', negativePrompt: 'flicker' });
    expect(composePrompt(input)).toContain('Translate the camera');
    expect(composePrompt(input)).toContain('moderate');
    expect(composePrompt(input)).toContain('film grain');
    expect(composePrompt(input)).toContain('Avoid: flicker');
  });
  it('rejects invalid declared image type and size', () => {
    expect(imageValidationError({ type: 'image/png', size: 100 })).toBeNull();
    expect(imageValidationError({ type: 'image/svg+xml', size: 100 })).not.toBeNull();
    expect(imageValidationError({ type: 'image/jpeg', size: MAX_IMAGE_BYTES + 1 })).not.toBeNull();
    expect(imageValidationError({ type: 'image/webp', size: 0 })).not.toBeNull();
  });
});
