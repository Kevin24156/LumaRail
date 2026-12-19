import 'server-only';

import { supabaseConfig } from '@/lib/supabase/config';

export function studioConfig() {
  const demo = !process.env.OPENROUTER_API_KEY?.trim();
  const configured = !!supabaseConfig() && !!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() && (process.env.CRON_SECRET?.trim().length ?? 0) >= 32;
  return { demo, mutationsReady: configured };
}
