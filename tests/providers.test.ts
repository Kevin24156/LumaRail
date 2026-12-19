import { describe, expect, it, vi } from 'vitest';
import { createOpenRouterProvider } from '@/lib/jobs/openrouter';
import { mockProvider } from '@/lib/jobs/mock';
import sharp from 'sharp';
import { identifyImage, validateImage } from '@/lib/jobs/images';
import { readLimited, PayloadTooLarge } from '@/lib/jobs/bytes';
import type { ProviderInput, ProviderJob } from '@/lib/jobs/types';

const input: ProviderInput = { jobId: 'a', prompt: 'A landscape', aspectRatio: '9:16', duration: 5, imageUrl: 'https://example.invalid/image.png' };
const pollUrl = 'https://openrouter.ai/api/v1/videos/job-test';
const contentUrl = pollUrl + '/content?index=0';
const job: ProviderJob = { pollUrl, contentUrl, providerJobId: 'job-test', submittedAt: new Date(0).toISOString(), prompt: 'A landscape', duration: 5, aspectRatio: '9:16' };
const json = (data: object, status = 200) => new Response(JSON.stringify(data), { status });

describe('OpenRouter adapter (no real network)', () => {
  it('submits the documented first-frame schema and exact model', async () => {
    const http = vi.fn<typeof fetch>().mockResolvedValue(json({ id: 'job-test', status: 'pending', polling_url: pollUrl }, 202));
    const provider = createOpenRouterProvider('test-key', http);
    expect(await provider.submit(input)).toEqual({ providerJobId: 'job-test', pollUrl });
    const [url, options] = http.mock.calls[0];
    expect(url).toBe('https://openrouter.ai/api/v1/videos');
    expect(options?.redirect).toBe('error');
    expect(JSON.parse(String(options?.body))).toEqual({ model:'alibaba/happywan', prompt:'A landscape', duration:5, resolution:'480p', aspect_ratio:'9:16', frame_images:[{ type:'image_url', image_url:{ url:'https://example.invalid/image.png' }, frame_type:'first_frame' }] });
  });
  it('classifies rejected, malformed and interrupted submissions without retrying', async () => {
    const http = vi.fn<typeof fetch>().mockResolvedValueOnce(json({},402)).mockResolvedValueOnce(json({},202)).mockRejectedValueOnce(new Error('timeout'));
    const provider = createOpenRouterProvider('test-key',http);
    await expect(provider.submit(input)).rejects.toMatchObject({ disposition:'rejected' });
    await expect(provider.submit(input)).rejects.toMatchObject({ disposition:'ambiguous' });
    await expect(provider.submit(input)).rejects.toMatchObject({ disposition:'ambiguous' });
    expect(http).toHaveBeenCalledTimes(3);
  });
  it('uses only a fixed trusted origin during polling and download', async () => {
    const bytes = Uint8Array.from([0,0,0,16,102,116,121,112,105,115,111,109,0,0,0,0]);
    const http = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ id:job.providerJobId, status:'completed', usage:{ cost:0.25 }, unsigned_urls:[contentUrl] })).mockResolvedValueOnce(new Response(bytes, { headers:{ 'content-type':'video/mp4' } }));
    const provider = createOpenRouterProvider('test-key',http);
    expect(await provider.poll(job)).toEqual({ status:'completed', cost:0.25, contentUrl });
    expect(await provider.download(job)).toEqual(bytes);
    expect(http.mock.calls[0][0]).toBe('https://openrouter.ai/api/v1/videos/job-test');
    expect(http.mock.calls[1][0]).toBe('https://openrouter.ai/api/v1/videos/job-test/content?index=0');
  });
  it('refuses untrusted, mismatched, redirected and absent provider links', async () => {
    const http = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ id:'job-test', polling_url:'https://example.invalid/' }, 202))
      .mockResolvedValueOnce(json({ id:'job-test', status:'completed', unsigned_urls:[contentUrl + '&token=private'] }))
      .mockResolvedValueOnce(new Response(null, { status:302, headers:{ location:'https://example.invalid/' } }));
    const provider = createOpenRouterProvider('test-key',http);
    await expect(provider.submit(input)).rejects.toMatchObject({ disposition:'ambiguous' });
    await expect(provider.poll({ ...job, pollUrl:'https://example.invalid' })).rejects.toMatchObject({ disposition:'retry' });
    await expect(provider.poll({ ...job, pollUrl:undefined })).rejects.toMatchObject({ disposition:'retry' });
    await expect(provider.poll(job)).rejects.toMatchObject({ disposition:'retry' });
    await expect(provider.download({ ...job, providerJobId:'other' })).rejects.toMatchObject({ disposition:'retry' });
    await expect(provider.download(job)).rejects.toMatchObject({ disposition:'retry' });
    expect(http).toHaveBeenCalledTimes(3);
    expect(http.mock.calls.every(([url,init]) => new URL(String(url)).origin === 'https://openrouter.ai' && init?.redirect === 'error')).toBe(true);
  });
  it('treats failed status polls differently from terminal jobs', async () => {
    const http = vi.fn<typeof fetch>().mockResolvedValueOnce(json({},500)).mockResolvedValueOnce(json({ id:job.providerJobId,status:'failed' }));
    const provider = createOpenRouterProvider('test-key',http);
    await expect(provider.poll(job)).rejects.toMatchObject({ disposition:'retry' });
    expect(await provider.poll(job)).toEqual({ status:'failed' });
  });
});

describe('mock and media guards', () => {
  it('reports queued and processing before terminal completion', async () => {
    const now = Date.now();
    expect(await mockProvider.poll({ ...job, submittedAt: new Date(now).toISOString() })).toEqual({ status:'pending', progress:10 });
    expect(await mockProvider.poll({ ...job, submittedAt: new Date(now - 45000).toISOString() })).toMatchObject({ status:'in_progress' });
    expect(await mockProvider.poll({ ...job, submittedAt: new Date(now - 100000).toISOString() })).toEqual({ status:'completed',cost:0 });
  });
  it('fails explicitly tagged mock jobs without calling OpenRouter', async () => {
    expect(await mockProvider.submit(input)).toEqual({ providerJobId:'mock-a' });
    expect(await mockProvider.poll({ ...job, prompt:'[demo-fail] test' })).toEqual({ status:'failed' });
    expect(await mockProvider.poll(job)).toEqual({ status:'completed',cost:0 });
  });
  it('loads the six bundled playable sample files by duration and framing', async () => {
    for (const aspectRatio of ['16:9','9:16','1:1'] as const) for (const duration of [5,10] as const) {
      const bytes = await mockProvider.download({ ...job, aspectRatio, duration });
      expect(Buffer.from(bytes.subarray(4,8)).toString('ascii')).toBe('ftyp');
    }
  });
  it('identifies a PNG and rejects a disguised HTML file', () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aT2kAAAAASUVORK5CYII=','base64');
    expect(identifyImage(png)).toEqual({ ext:'png',mime:'image/png' });
    expect(identifyImage(new TextEncoder().encode('<html><script>alert(1)</script></html>'))).toBeNull();
  });
  it('decodes image pixels, removes metadata and rejects corrupted pixel data', async () => {
    const original = await sharp({ create: { width:8, height:8, channels:3, background:'#b0b0b0' } })
      .withExif({ IFD0:{ Artist:'Private test data' } }).jpeg().toBuffer();
    const clean = await validateImage(new File([new Uint8Array(original)],'scene.jpg',{type:'image/jpeg'}));
    expect(clean?.mime).toBe('image/jpeg');
    expect((await sharp(clean!.bytes).metadata()).exif).toBeUndefined();
    const png = await sharp(original).png().toBuffer();
    png[png.indexOf('IDAT') + 4] ^= 255;
    expect(identifyImage(png)?.ext).toBe('png');
    expect(await validateImage(new File([new Uint8Array(png)],'scene.png',{type:'image/png'}))).toBeNull();
  });
  it('bounds streamed bodies', async () => {
    await expect(readLimited(new Response(new Uint8Array(20)).body,10)).rejects.toBeInstanceOf(PayloadTooLarge);
    expect(await readLimited(new Response(Uint8Array.from([1,2,3])).body,10)).toEqual(Uint8Array.from([1,2,3]));
  });
});
