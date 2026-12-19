'use client';

import { useActionState } from 'react';
import Link from 'next/link';
import { signIn, signUp, type AuthState } from '@/app/(auth)/actions';

const initial: AuthState = {};
export function AuthForm({ mode, configured, callbackError }: { mode: 'sign-in' | 'sign-up'; configured: boolean; callbackError?: boolean }) {
  const creating = mode === 'sign-up';
  const [state, action, pending] = useActionState(creating ? signUp : signIn, initial);
  return <section className="auth-card"><h1>{creating ? 'Your studio awaits.' : 'Welcome back.'}</h1><p className="muted">{creating ? 'Create an account to start directing.' : 'Sign in to your LumaRail studio.'}</p>
    {!configured && <p role="status" className="notice">Supabase is not configured yet. Add the project URL and publishable key to enable accounts.</p>}
    {callbackError && <p role="alert" className="notice error">This confirmation link could not be verified. Sign in or request a new confirmation.</p>}
    <form className="stack" action={action}>
      <label className="field-label">Email address<input name="email" type="email" autoComplete="email" placeholder="you@example.com" required /></label>
      <label className="field-label">Password<input name="password" type="password" minLength={8} maxLength={128} autoComplete={creating ? 'new-password' : 'current-password'} placeholder="At least 8 characters" required /></label>
      {state.error && <p role="alert" className="notice error">{state.error}</p>}
      {state.message && <p role="status" className="notice success">{state.message}</p>}
      <button className="button button-primary" type="submit" disabled={pending || !configured}>{pending ? 'Please wait…' : creating ? 'Create account' : 'Sign in'}</button>
    </form>
    <p className="auth-switch">{creating ? 'Already have an account?' : 'New to LumaRail?'} <Link href={creating ? '/sign-in' : '/sign-up'}>{creating ? 'Sign in' : 'Create account'}</Link></p>
  </section>;
}
