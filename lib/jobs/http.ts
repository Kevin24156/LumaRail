import 'server-only';
import { NextResponse } from 'next/server';

export function jsonResult(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}
export function sameOrigin(request: Request) {
  try {
    const expected = process.env.NEXT_PUBLIC_SITE_URL;
    if (!expected && process.env.NODE_ENV === 'production') return false;
    const site = new URL(expected || 'http://localhost:3000');
    return (site.protocol === 'https:' || (site.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(site.hostname))) &&
      request.headers.get('origin') === site.origin;
  } catch { return false; }
}
