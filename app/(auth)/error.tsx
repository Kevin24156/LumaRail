'use client';
export default function AuthError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <section className="auth-card"><h1>Connection interrupted.</h1><p className="muted">Authentication could not be completed. Please check your connection and try again.</p><button className="button button-primary" type="button" onClick={reset}>Try again</button></section>;
}
