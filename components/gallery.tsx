'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { RefreshJobs, StatusPill } from './job-ui';
import type { GalleryItem, JobStatus } from '@/lib/studio-data';

const filters = ['all', 'queued', 'processing', 'completed', 'failed'] as const;
export function Gallery({ items, ready, filter, page, hasNext }: {
  items: GalleryItem[]; ready: boolean; filter: JobStatus | 'all'; page: number; hasNext: boolean;
}) {
  const pageLink = (n: number) => '/gallery?page=' + n + (filter === 'all' ? '' : '&status=' + filter);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState('');
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const restricted = filter !== 'all' || page > 1;
  async function remove(item: GalleryItem) {
    if (!ready || deleting || !window.confirm('Delete this generation from your gallery? This cannot be undone.')) return;
    setDeleting(item.id); setError('');
    try {
      const response = await fetch(`/api/generations/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('Unable to delete this generation.');
      router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to delete.'); }
    finally { setDeleting(null); }
  }
  return <><RefreshJobs active={items.some((item) => item.status === 'queued' || item.status === 'processing')}/><div className="filter-row" role="group" aria-label="Filter generations">{filters.map((status) => <button type="button" key={status} className={`filter ${status === filter ? 'selected' : ''}`} aria-pressed={status === filter} onClick={() => router.push(status === 'all' ? '/gallery' : '/gallery?status=' + status)}>{status === 'all' ? 'All videos' : status}</button>)}</div><div className="filter-row"><button type="button" className="button button-secondary small" disabled={refreshing} onClick={() => startRefresh(() => router.refresh())}>{refreshing ? 'Refreshing…' : 'Refresh gallery'}</button></div>{error && <p className="notice error" role="alert">{error}</p>}
    {items.length ? <div className="gallery-grid">{items.map((item) => <article className="panel gallery-card" key={item.id}><div className="gallery-media">{item.videoUrl ? <video src={item.videoUrl} controls playsInline preload="metadata" aria-label={item.prompt || 'Generated video'}/> : <div className="gallery-placeholder"><span>{item.status === 'failed' ? '!' : item.status === 'completed' ? '▷' : '◷'}</span><small>{item.status === 'completed' ? 'Playback unavailable' : item.status === 'failed' ? 'Generation failed' : 'Waiting for your shot'}</small></div>}<StatusPill status={item.status}/></div><div className="gallery-details"><h2>{item.prompt || 'Image to video'}</h2><p>{item.provider === 'mock' ? 'Demo sample (not AI-generated)' : item.model} · {item.camera_preset.replaceAll('-', ' ')}</p><p>{item.duration}s · {item.aspect_ratio} · {new Date(item.created_at).toLocaleDateString('en-IN', { timeZone: 'UTC' })}</p>{item.progress !== null && item.status === 'processing' && <progress max={100} value={item.progress} aria-label="Generation progress"/>}{item.status === 'failed' && <p className="notice error">{item.safe_error || 'The shot could not be generated.'}</p>}<div className="card-actions">{item.downloadUrl && <a href={item.downloadUrl} className="button button-secondary small">Download ↓</a>}{ready && ['completed', 'failed'].includes(item.status) && <button type="button" className="button button-text small" onClick={() => remove(item)} disabled={deleting !== null}>{deleting === item.id ? 'Deleting…' : 'Delete'}</button>}</div></div></article>)}</div> : <div className="panel empty-state"><span className="empty-icon">▤</span><h2>{restricted ? 'No matching videos' : 'Your gallery is empty'}</h2><p>{restricted ? 'Choose another status filter.' : 'Your completed shots and their generation status will appear here.'}</p>{restricted ? <button className="button button-secondary" type="button" onClick={() => router.push('/gallery')}>Show all videos</button> : <Link className="button button-primary" href="/create">Create a video</Link>}</div>}
    {(page > 1 || hasNext) && <nav aria-label="Gallery pages" className="filter-row">
      {page > 1 && <Link href={pageLink(page - 1)} className="button button-secondary small">Previous</Link>}
      {hasNext && <Link href={pageLink(page + 1)} className="button button-secondary small">Next</Link>}
    </nav>}</>;
}
