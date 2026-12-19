'use client';
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) { return <section className="panel empty-state"><h1>Something went wrong</h1><p>We couldn&apos;t load this part of your studio.</p><button type="button" className="button button-primary" onClick={reset}>Try again</button></section>; }
