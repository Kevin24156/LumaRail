'use client';
/* eslint-disable @next/next/no-img-element -- Local blob previews require no network optimization. */

import { useEffect, useRef, useState, type FormEvent, type DragEvent } from 'react';
import { useRouter } from 'next/navigation';
import { CAMERAS, DURATIONS, EFFECTS, RATIOS, MODEL, RESOLUTION, estimateCredits, estimateUsd, generationSchema, imageValidationError, type CameraPreset, type Duration, type Effect, type Ratio } from '@/lib/settings';

export function CreateForm({ demo, ready, balance }: { demo: boolean; ready: boolean; balance: number | null }) {
  const [prompt, setPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [cameraPreset, setCamera] = useState<CameraPreset>('dolly');
  const [motionIntensity, setIntensity] = useState(45);
  const [effect, setEffect] = useState<Effect>('none');
  const [aspectRatio, setRatio] = useState<Ratio>('16:9');
  const [duration, setDuration] = useState<Duration>(5);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const previous = useRef<{ fingerprint: string; file: File | null; id: string } | null>(null);
  const router = useRouter();

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  function chooseImage(next?: File) {
    if (!next) return;
    const issue = imageValidationError(next);
    if (issue) { setError(issue); return; }
    setError(''); setFile(next); setPreview(URL.createObjectURL(next));
  }
  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault(); setDragging(false); if (!busy) chooseImage(event.dataTransfer.files[0]);
  }
  function removeImage() { setFile(null); setPreview(null); if (fileInput.current) fileInput.current.value = ''; }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!ready || busy) return;
    setError('');
    const fields = { prompt, negativePrompt, cameraPreset, motionIntensity, effect, aspectRatio, duration, hasImage: !!file };
    const fingerprint = JSON.stringify(fields);
    if (!previous.current || previous.current.fingerprint !== fingerprint || previous.current.file !== file) previous.current = { fingerprint, file, id: crypto.randomUUID() };
    const parsed = generationSchema.safeParse({ ...fields, requestId: previous.current.id });
    if (!parsed.success) { setError(parsed.error.issues[0]?.message || 'Check your shot settings.'); return; }
    if (balance === null || balance < duration) { setError('Insufficient or unavailable credits.'); return; }
    const body = new FormData(); body.set('mode', demo ? 'demo' : 'live'); body.set('input', JSON.stringify(parsed.data)); if (file) body.set('image', file);
    setBusy(true);
    try {
      const response = await fetch('/api/generations', { method: 'POST', body });
      const result: { error?: string } = await response.json();
      if (!response.ok) throw new Error(result.error || 'Generation could not be queued.');
      router.push('/gallery'); router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Generation could not be queued.'); }
    finally { setBusy(false); }
  }

  const cost = estimateCredits(duration);
  const insufficient = balance !== null && balance < cost;
  return <form onSubmit={submit} className="create-grid"><div className="create-settings stack">
    <section className="panel form-panel"><div className="section-heading"><h2>Source &amp; scene</h2><span className="muted">Image optional</span></div>
      <div className={`upload-zone ${dragging ? 'drag-active' : ''} ${preview ? 'has-preview' : ''}`} onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
        <input ref={fileInput} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Upload source image" disabled={busy} onChange={(e) => chooseImage(e.target.files?.[0])}/>
        {preview ? <><div className="upload-preview"><img src={preview} alt="Uploaded first frame"/></div><div className="upload-file"><span>{file?.name}</span><button type="button" className="button button-secondary small" disabled={busy} onClick={removeImage}>Remove</button></div></> : <button type="button" className="upload-trigger" disabled={busy} onClick={() => fileInput.current?.click()}><span className="upload-icon">＋</span><strong>Drop a first frame here</strong><span>or browse · JPEG, PNG, WebP · 3 MiB max</span></button>}
      </div>
      <label className="field-label">Describe your shot<textarea value={prompt} maxLength={2000} rows={4} onChange={(e) => setPrompt(e.target.value)} disabled={busy} placeholder="A lone car drives through a misty mountain pass at dawn, warm light breaking across the road…"/><span className="field-footer"><span>Text or a source image is required.</span><span>{prompt.length}/2000</span></span></label>
      <label className="field-label">Negative prompt <span className="muted">Optional</span><textarea value={negativePrompt} maxLength={500} rows={2} onChange={(e) => setNegativePrompt(e.target.value)} disabled={busy} placeholder="Avoid distorted shapes, flickering, abrupt cuts…"/></label>
    </section>
    <section className="panel form-panel"><div className="section-heading"><h2>Camera direction</h2><span className="muted">Select one</span></div><div className="camera-grid" role="group" aria-label="Camera movement">{CAMERAS.map((camera) => <button key={camera.id} disabled={busy} type="button" aria-pressed={cameraPreset === camera.id} onClick={() => setCamera(camera.id)} className={`camera-option ${cameraPreset === camera.id ? 'selected' : ''}`}><span aria-hidden="true">{camera.symbol}</span>{camera.label}</button>)}</div>
      <label className="field-label">Motion intensity <output className="range-value">{motionIntensity}%</output><input type="range" min="0" max="100" value={motionIntensity} disabled={busy} onChange={(e) => setIntensity(Number(e.target.value))}/><span className="field-footer"><span>Subtle</span><span>Pronounced</span></span></label>
      <p className="muted hint">Camera movement and intensity guide the model through prompt text, rather than controlling a physical camera.</p>
    </section>
    <section className="panel form-panel"><h2>Visual mood</h2><div className="choice-grid" role="group" aria-label="Visual effect">{EFFECTS.map((item) => <button type="button" key={item.id} disabled={busy} aria-pressed={effect === item.id} className={`choice ${effect === item.id ? 'selected' : ''}`} onClick={() => setEffect(item.id)}>{item.label}</button>)}</div><p className="hint muted">Mood and negative prompts are descriptive instructions, not guaranteed effects.</p></section>
  </div><aside className="create-summary stack"><section className="panel preview-panel"><div className="section-heading"><h2>Shot preview</h2><span className="muted">Framing</span></div><div className="frame-stage"><div className={`preview-frame ratio-${aspectRatio.replace(':', '-')}`}>{preview ? (<img src={preview} alt="Source image in selected frame"/>) : <div className="frame-placeholder"><span>◈</span><small>{aspectRatio}</small></div>}<div className="frame-cross"/></div></div><p className="hint muted">Preview shows framing only, not an AI result.</p></section>
    <section className="panel form-panel render-settings"><h2>Output</h2><label className="field-label">Aspect ratio</label><div className="ratios" role="group" aria-label="Aspect ratio">{RATIOS.map((ratio) => <button type="button" disabled={busy} key={ratio} className={`choice ${ratio === aspectRatio ? 'selected' : ''}`} aria-pressed={aspectRatio === ratio} onClick={() => setRatio(ratio)}><span className={`ratio-icon r-${ratio.replace(':', '-')}`} />{ratio}</button>)}</div>
      <label className="field-label">Duration</label><div className="choice-grid" role="group" aria-label="Video duration">{DURATIONS.map((seconds) => <button type="button" disabled={busy} key={seconds} className={`choice ${seconds === duration ? 'selected' : ''}`} aria-pressed={duration === seconds} onClick={() => setDuration(seconds)}>{seconds} seconds</button>)}</div>
      <div className="detail-list"><div><span>Model</span><strong>{demo ? 'Demo sample' : 'HappyWan'}</strong></div><div><span>Resolution</span><strong>{RESOLUTION}</strong></div><div><span>Provider rate estimate</span><strong>{demo ? '$0.00' : `$${estimateUsd(duration).toFixed(2)}`}</strong></div><div className="total"><span>Credit cost</span><strong>{cost} credits</strong></div></div>
      {demo && <><p className="hint muted">Demo mode plays original sample footage with your selected duration and framing, rather than animating your prompt or image. No provider charges. Live model: {MODEL}.</p><button type="button" className="button button-secondary small" disabled={busy} onClick={() => setPrompt('[demo-fail] '+prompt.replace(/^\[demo-fail\]\s*/, '').slice(0,1988))}>Try a simulated failure</button><p className="hint muted">A prompt beginning with [demo-fail] tests the refund flow. Generate to run the test.</p></>}
      {!demo && <p className="hint muted">Your prompt and optional image are sent to OpenRouter and its video provider for generation. Video requests are not zero-retention.</p>}
      {!ready && <p role="status" className="notice">Generation requires the server database and worker configuration.</p>}
      {insufficient && <p role="alert" className="notice error">Not enough credits for this duration.</p>}
      {error && <p className="notice error" role="alert">{error}</p>}
      <button className="button button-primary button-large full" type="submit" disabled={!ready || busy || insufficient || balance === null}>{busy ? 'Queuing your shot…' : `Generate · ${cost} credits ↗`}</button><small className="muted">{balance === null ? 'Credit balance unavailable' : `${balance} credits available`}</small>
    </section></aside></form>;
}
