import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

// Minimal stand-ins for Supabase-managed schemas, roles and auth.uid(). The
// LumaRail SQL, constraints, triggers, functions, grants and RLS are unmodified.
// This is real embedded PostgreSQL, but not a hosted Supabase integration test.
const fixture = 'supabase/tests/supabase-fixture.sql';

it('executes the actual SQL migrations and credit, refund, transition and RLS regression', async () => {
  const db = new PGlite();
  try {
    await db.exec(await readFile(fixture, 'utf8'));
    for (const path of [
      'supabase/migrations/202612190001_schema.sql',
      'supabase/migrations/202612190002_job_functions.sql',
      'supabase/migrations/202612190003_worker_and_storage.sql', 
      'supabase/tests/credits_and_security.sql',
    ]) {
      await db.exec(await readFile(path, 'utf8'));
    }
    const result = await db.query<{ count: number }>('select count(*)::integer as count from public.credit_transactions');
    expect(result.rows[0].count).toBe(0); // regression transaction rolled back
  } finally {
    await db.close();
  }
}, 30000);
