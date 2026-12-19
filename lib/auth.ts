import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createSupabaseServer } from '@/lib/supabase/server';
import { supabaseConfig } from '@/lib/supabase/config';

export const getViewer = cache(async () => {
  if (!supabaseConfig()) return null;
  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user?.email || data.user.is_anonymous || !data.user.email_confirmed_at) return null;
  return { user: data.user, supabase };
});

export async function requireViewer() {
  const viewer = await getViewer();
  if (!viewer) redirect('/sign-in');
  return viewer;
}
