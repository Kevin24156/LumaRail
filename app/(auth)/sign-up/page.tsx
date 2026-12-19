import { AuthForm } from '@/components/auth-form';
import { supabaseConfig } from '@/lib/supabase/config';
import { getViewer } from '@/lib/auth';
import { redirect } from 'next/navigation';

export const metadata = { title: 'Create account' };
export default async function SignUpPage() {
  if (await getViewer()) redirect('/dashboard');
  return <AuthForm mode="sign-up" configured={!!supabaseConfig()} />;
}
