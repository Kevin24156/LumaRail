'use server';

import { z } from 'zod';
import { redirect } from 'next/navigation';
import { createSupabaseServer } from '@/lib/supabase/server';
import { supabaseConfig } from '@/lib/supabase/config';

export type AuthState = { error?: string; message?: string };
const credentials = z.object({ email: z.email(), password: z.string().min(8).max(128) });

export async function signIn(_: AuthState, form: FormData): Promise<AuthState> {
  const parsed = credentials.safeParse({ email: form.get('email'), password: form.get('password') });
  if (!parsed.success) return { error: 'Enter a valid email and a password of at least 8 characters.' };
  if (!supabaseConfig()) return { error: 'Connect Supabase before signing in.' };
  const supabase = await createSupabaseServer();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: 'Could not sign in. Check your email, password and email confirmation.' };
  redirect('/dashboard');
}

export async function signUp(_: AuthState, form: FormData): Promise<AuthState> {
  const parsed = credentials.safeParse({ email: form.get('email'), password: form.get('password') });
  if (!parsed.success) return { error: 'Enter a valid email and a password of at least 8 characters.' };
  if (!supabaseConfig()) return { error: 'Connect Supabase before creating an account.' };
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';
  const supabase = await createSupabaseServer();
  const { error, data } = await supabase.auth.signUp({ ...parsed.data, options: { emailRedirectTo: new URL('/auth/callback', siteUrl).toString() } });
  if (error) return { error: 'Account creation failed. Please try again later.' };
  if (data.session) redirect('/dashboard');
  return { message: 'Check your inbox for a confirmation link. After confirming, sign in to your studio.' };
}

export async function signOut() {
  if (supabaseConfig()) {
    const supabase = await createSupabaseServer();
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    if (error) throw new Error('Could not sign out. Please try again.');
  }
  redirect('/sign-in');
}
