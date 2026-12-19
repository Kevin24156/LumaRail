'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import type { JobStatus } from '@/lib/studio-data';

export function StatusPill({ status }: { status: JobStatus }) { return <span className={`status-pill ${status}`}><i />{status}</span>; }

export function RefreshJobs({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => { if (!document.hidden) router.refresh(); }, 15000);
    return () => window.clearInterval(timer);
  }, [active, router]);
  return null;
}
