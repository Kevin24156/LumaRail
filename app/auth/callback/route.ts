import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServer } from '@/lib/supabase/server';
import { supabaseConfig } from '@/lib/supabase/config';

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  const base = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';
  if (code && supabaseConfig()) {
    const supabase = await createSupabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL('/dashboard', base));
  }
  return NextResponse.redirect(new URL('/sign-in?confirmation=failed', base));
}
