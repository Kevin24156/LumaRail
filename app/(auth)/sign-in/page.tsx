import { AuthForm } from '@/components/auth-form';
import { supabaseConfig } from '@/lib/supabase/config';
import { getViewer } from '@/lib/auth';
import { redirect } from 'next/navigation';

export const metadata = { title: 'Sign in' };
export default async function SignInPage({ searchParams }: { searchParams: Promise<{ confirmation?: string }> }) {
  if (await getViewer()) redirect('/dashboard');
  return <AuthForm mode="sign-in" configured={!!supabaseConfig()} callbackError={(await searchParams).confirmation === 'failed'} />;
}
