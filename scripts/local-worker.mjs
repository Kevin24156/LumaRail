import { setTimeout as wait } from 'node:timers/promises';

const secret = process.env.CRON_SECRET?.trim();
const url = new URL('/api/worker', process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000');
if (!secret || secret.length < 32 || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  || url.username || url.password || !['http:', 'https:'].includes(url.protocol)) {
  throw Error('Set a local site URL and a dedicated CRON_SECRET of at least 32 characters in .env.local.');
}

console.log('Calling the local worker once per minute. Press Ctrl+C to stop.');
for (;;) {
  const start = Date.now();
  try {
    const response = await fetch(url, {
      headers: { Authorization: 'Bearer ' + secret },
      redirect: 'error', signal: AbortSignal.timeout(65000),
    });
    if (!response.ok) console.warn('Worker HTTP status', response.status);
    else {
      const { claimed, cleaned, errors } = await response.json();
      console.log(new Date().toISOString(), { claimed, cleaned, errors });
    }
  } catch { console.warn('Worker unavailable. Check the development server and local configuration.'); }
  await wait(Math.max(1000, 60000 - (Date.now() - start)));
}
