# LumaRail project status

Updated 2026-12-19 IST. Phases 1–6 and the requested final security and architecture review are complete locally. No deployment, external account configuration or paid call.

## Decisions

- Original dark, mobile-first Next.js 16 / React 19 / TypeScript / Tailwind PWA. npm lockfile present. Use Node 24. Webpack for dev/build because the Windows sandbox rejected Turbopack junction creation for Sharp.
- Official OpenRouter docs and live catalog checked December 19 (HTTP 200, 35 models). Selected Alibaba HappyWan, ID `alibaba/happywan`, for text and first-frame image generation. MVP 480p, 5 or 10 seconds, 16:9 / 9:16 / 1:1. Published estimate $0.05/s. Camera, motion, effect and negative instructions are prompt text. No percentage progress for real jobs.
- Supabase Auth, private Storage and Postgres. Default grant 20 credits, cost one per second, three active jobs per user. Live daily cap defaults to zero. Server-only RPCs reserve and refund atomically. Soft deletion retains the immutable ledger. Auth account deletion requires a separate retention workflow.
- Independent worker every minute. Heartbeat within five minutes, two-minute leases, ten-minute upload expiry, one-hour deadline, six consecutive retries. A lost paid POST response is refunded and flagged for reconciliation without resubmission. Operator billing can still occur. Demo uses the same ledger with original sample footage and a simulated failure option.

## Final review changes

- Third migration `202612190003_worker_and_storage.sql` adds private provider URLs, wall-clock lease checks and restrictive bucket protections. Preserve validated OpenRouter polling_url and unsigned_urls[0] across invocations. Default OpenRouter origin only. Never follow redirects with credentials.
- Confirmed email access, mode-change guard, no-store requests, metadata-stripped Sharp image decoding, tighter worker timeouts and settlement of already-stored video before timeout. Private media redirects check ownership on demand and expire after five minutes. Added gallery pagination and server-side filters. Added `npm run worker:local` and gitignored `.env.local` with a generated local worker secret and blank account values.
- Main files: README.md, .env.example, app/api, components, lib/jobs, lib/supabase, supabase/migrations, supabase/scheduler.sql.example, tests/workflow.test.ts, supabase/tests, scripts, public/demo and public/sw.js.

## Evidence

- PASS lint (zero warnings), typecheck, 18 Vitest tests in four files, production Webpack build, 17 production HTTP checks, production dependency audit (zero known findings), six MP4s, four icons, PWA cache simulation, local worker loopback. No local worker secret or server variable names found in 38 browser bundles.
- PASS all three migrations and rollback regression on embedded PGlite and standalone PostgreSQL 18.6 with Supabase schema fixtures. Native parallel races passed charge deduplication, insufficient balance and exactly-once refund. Real route/worker/ledger mock flow passed with simulated user, Storage and OpenRouter transports, including stale lease and ambiguous submit. Earlier public browser checks covered 390px/1440px landing and anonymous sign-in redirect.
- Reproduce with `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run verify:production` (credential-free build), `npm run verify:pwa`, `npm run verify:assets`, `node scripts/verify-db-races.mjs "C:/Program Files/PostgreSQL/18/bin"`. Run build separately from typecheck.

## Exact next task

Use a disposable Supabase project. Add URL, publishable and server secret keys locally. Apply all three migrations in filename order, enable email/password and allow the local callback. Run `npm run dev` and `npm run worker:local` in separate terminals. Verify two-user isolation, signup, 20 → 15 after success, 15 → 10 → 15 after demo failure, private playback/download, deletion and cleanup. Check installation/offline on a device. Deploy using README Vercel instructions and configure Supabase Cron/Vault. No hosted integration has run. Keep the provider key blank and cap zero until ready for a paid test. No remaining planned styling changes. For optional styling or small follow-up fixes use GPT-6.2 Sol, Medium.
