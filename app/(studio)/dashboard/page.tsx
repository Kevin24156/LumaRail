import Link from 'next/link';
import { getGenerations, getProfile } from '@/lib/studio-data';
import { RefreshJobs, StatusPill } from '@/components/job-ui';

export const metadata = { title: 'Dashboard' };
export default async function DashboardPage() {
  const [profile, result] = await Promise.all([getProfile(), getGenerations()]);
  const active = result.jobs.filter((job) => ['queued', 'processing'].includes(job.status));
  const complete = result.jobs.filter((job) => job.status === 'completed');
  return <><RefreshJobs active={active.length > 0}/><div className="page-heading"><div><h1>Your studio</h1><p>Everything you&apos;re creating, in one place.</p></div><Link href="/create" className="button button-primary">+ Create video</Link></div>
    <div className="stats-grid"><article className="stat-card credit-card"><span>Available credits</span><strong>{profile.balance ?? '—'}</strong><p>{profile.error ?? 'Use credits to generate your next shot.'}</p></article><article className="stat-card"><span>In progress · recent</span><strong>{result.error ? '—' : active.length}</strong><p>Queued and processing jobs</p></article><article className="stat-card"><span>Completed · recent</span><strong>{result.error ? '—' : complete.length}</strong><p>Ready to watch in your gallery</p></article></div>
    <section className="dashboard-promo"><div><span className="eyebrow">Create a shot</span><h2>What will you direct next?</h2><p>Bring an idea into motion with your own framing and camera movement.</p><Link className="button button-primary" href="/create">Start a new video →</Link></div><div className="promo-visual" aria-hidden="true"><span/><span/><span/></div></section>
    <section className="panel activity"><div className="section-heading"><h2>Recent generations</h2><Link href="/gallery" className="text-link">View gallery →</Link></div>{result.error ? <p role="alert" className="notice error">{result.error}</p> : result.jobs.length ? <ul className="job-list">{result.jobs.slice(0, 8).map((job) => <li key={job.id}><span className="job-thumb">▷</span><div className="job-info"><strong>{job.prompt || 'Image to video'}</strong><small>{job.duration}s · {job.aspect_ratio} · {job.camera_preset.replaceAll('-', ' ')}</small></div><StatusPill status={job.status}/></li>)}</ul> : <div className="empty-state"><span className="empty-icon">▤</span><h3>No shots yet</h3><p>Your first video will appear here when you create it.</p><Link className="button button-secondary" href="/create">Create your first video</Link></div>}</section></>;
}
