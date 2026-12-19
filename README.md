# LumaRail

An original mobile-first, cinematic AI video studio for turning a text idea or still photograph into a short moving shot. Local checks have passed. Hosted integration and deployment require account configuration. See `PROJECT_STATUS.md`.

## OpenRouter provider research (checked 2026-12-19 IST)

OpenRouter has a dedicated video generation API. The selected model is **Alibaba HappyWan (`alibaba/happywan`)**, served by Alibaba Cloud Int. It is available through OpenRouter and fits both text-to-video and first-frame image-to-video. The model was released December 7, 2026. No need to use a chat-completions endpoint or an unrelated video provider.

| Model | Published capabilities / base generation pricing | Decision |
|---|---|---|
| `alibaba/happywan` | Text and visual references; first/last frame input; whole-second clips 2–45 s; 480p $0.05/s, 720p $0.10/s, 1080p $0.20/s | Selected: required inputs/ratios, cheaper than its Prime variant |
| `alibaba/happywan-prime` | Similar inputs and duration; 480p $0.068/s, 720p $0.14/s, 1080p $0.28/s | Faster, higher cost |
| `alibaba/wan-3.0` | Text/image/reference video generation, 2–30 s, 480p–1080p; from $0.03/s at the time checked | Potential lower-cost future option, not automatic fallback |

HappyWan lists output ratios 16:9, 4:3, 1:1, 3:4, 9:16 and 21:9; it also advertises audio and seed support. Launch with the deliberate, cost-controlled subset **480p, 5 or 10 s, 16:9 / 9:16 / 1:1**, one optional first-frame image. Published estimated generation cost is $0.25 or $0.50 per job respectively, before possible fees/taxes or pricing changes. The app uses its own credits (1 credit per second in this preset), not OpenRouter account credits. No video/audio reference inputs, resolution picker or extra model switches for MVP. Audio is left at the model's default; no unverified control will be shown.

### API contract for implementation

Calls use `https://openrouter.ai/api/v1`, server-side bearer authentication and JSON for submission.

| Purpose | Method/path |
|---|---|
| Discover capabilities and pricing | `GET /videos/models` |
| Create video job | `POST /videos` |
| Check job | `GET /videos/{jobId}` |
| Fetch output bytes after completion | `GET /videos/{jobId}/content?index=0` |

Example text-to-video request (illustrative, not submitted):

```json
{
  "model": "alibaba/happywan",
  "prompt": "A cinematic close-up of rain on a window. Slow dolly forward.",
  "duration": 5,
  "resolution": "480p",
  "aspect_ratio": "16:9"
}
```

For image-to-video, add `frame_images` with a `type` of `image_url`, `image_url: { "url": "<HTTPS signed URL>" }`, and `frame_type: "first_frame"`. The image must be reachable by the provider; a data URL is also documented. Never send an arbitrary user-provided remote URL. Validate and store the uploaded bytes privately, and create a suitably short-lived signed URL server-side when submitting.

Camera presets (zoom in/out, pan left/right, orbit, dolly, crane up, handheld, static), motion intensity, optional effects and negative prompt are natural-language directions appended to the primary prompt. They are **not** verified dedicated camera controls or guaranteed physical motion. Negative instructions are phrased as things to avoid, not sent with an invented `negative_prompt` property. For image-only requests, supply a neutral animation prompt plus these directions.

Submission returns HTTP 202 with a provider job `id`, status and polling URL. Save the ID durably. Map `pending` to queued, `in_progress` to processing, `completed` to output retrieval, and `failed`, `cancelled`, `expired` to app failure/refund. Polling can also return `usage.cost` for completed jobs. No verified percentage-progress field: use indeterminate progress for real jobs. Keep the returned `polling_url` and first `unsigned_urls` entry intact. For this deployment the adapter accepts only `https://openrouter.ai`, the exact job path, and output index 0 for retrieval. It rejects unexpected origins, credentials, redirects and signed URLs before attaching authorization. Regional origins would require a matching configuration and migration change. Save bytes to private Supabase Storage. Do not forward a bearer key to arbitrary URLs; do not stream large files through a Vercel response to the browser. Use short-lived authorized storage URLs for playback/download.

OpenRouter also supports an HTTPS terminal-state callback via `callback_url`; signed webhooks use a timestamped HMAC and delivery-idempotency header. The MVP uses a durable scheduled poller, so a callback is not required. Webhook delivery idempotency does **not** establish idempotency of generation submissions. No documented client-supplied submit-idempotency parameter was verified; do not assume one exists.

### Limits and verification

- The public catalog returned HTTP 200 on December 19, 2026. Among 35 models, the HappyWan record confirmed the exact ID, text input, first/last frames, the three selected aspect ratios, whole-second durations from 2 through 45, and `pricing_skus.duration_seconds_480p` of `0.05`. The live catalog became accessible after an earlier DNS failure. Recheck before spending. No paid generation has run.
- The model's single upstream provider and async processing can be unavailable, delayed or rate-limited. Retry status checks with the stored job ID instead of starting expensive duplicate generations. Treat unknown submit outcomes separately (see design below).
- Provider output availability is time-limited; retrieve it promptly. Video generation does not qualify for OpenRouter Zero Data Retention. Disclose to users that submitted prompts/images are sent to the provider and are temporarily retained. No guarantee of generated camera motion, perfect visual fidelity or unchanged pricing.
- Mock mode when no OpenRouter key is configured generates sample playback, not AI-generated content. It still requires Supabase configuration for the authentic workflow. The library will not silently substitute demo footage for failed real-mode jobs.

Official sources (all checked December 19, 2026):

- [OpenRouter video generation guide](https://openrouter.ai/docs/guides/overview/multimodal/video-generation) — normalized fields, image format, response lifecycle, webhooks, retention.
- [Submit API schema](https://openrouter.ai/docs/api/api-reference/video-generation/submit-a-video-generation-request)
- [Poll API schema](https://openrouter.ai/docs/api/api-reference/video-generation/get-videos)
- [Content download schema](https://openrouter.ai/docs/api/api-reference/video-generation/list-videos-content)
- [Video models catalog endpoint](https://openrouter.ai/api/v1/videos/models) — live JSON checked during the final review.
- [HappyWan model listing](https://openrouter.ai/alibaba/happywan) and [HappyWan/Prime comparison](https://openrouter.ai/compare/alibaba/happywan/alibaba/happywan-prime) — exact slugs, whole-second durations, ratios, resolutions, image roles and prices.
- [Wan 3.0 model listing](https://openrouter.ai/alibaba/wan-3.0) — alternative.
- [Official video API code-first guide](https://openrouter.ai/blog/tutorials/video-generation-api/) — polling and duplicate-job precautions.

## Architecture

- **Web:** Next.js App Router, TypeScript, Tailwind CSS, mobile-first. Public landing and Supabase email sign-in/up; authenticated dashboard, create and gallery. Zod schemas validate the same bounded inputs on server and client; server is authoritative.
- **Data:** Supabase Auth and Postgres (`profiles`, `generations`, `credit_transactions`), with versioned migrations, foreign keys, constraints, RLS, user-scoped reads and no client mutation of credit/job state. Private input/output buckets, deterministic owner/job paths; server checks ownership before signing or deleting files. A source image limit of 3 MiB and real content-type checks keep multipart uploads under Vercel's default 4.5 MB request body limit. Generated videos transfer server-to-storage with bounded size/time.
- **Provider boundary:** `VideoProvider.submit(input) -> {providerJobId, pollUrl?}`, `poll(providerJobId) -> normalized state/error/usage`, `download(providerJobId) -> video bytes/stream`; a serializable capability descriptor is shared with validation/UI. Store provider and model on each job so an environment change does not misroute in-flight work. No OpenRouter secret in any client bundle.
- **Job lifecycle:** authenticated create validates the multipart request, checks the displayed mode against current server configuration, verifies image headers, type and dimensions, fully decodes and re-encodes single-frame images with Sharp, applies orientation and removes metadata (16 megapixels maximum, 3 MiB limit before and after processing) and uses a unique per-user request UUID, payload fingerprint and deterministic media path. Persist and reserve first, then store an optional image under that job ID: an image job is ineligible until SQL confirms the expected object exists. This prevents untracked uploads; interrupted uploads are refunded after ten minutes if not successfully retried. Charge/reserve the SQL-computed cost in a single transaction with a locked balance and immutable ledger. Repeated identical requests return the existing job, including after deletion; reusing the UUID for different inputs is rejected. Durable workers claim up to three jobs with two-minute leases and fenced writes. Persist upstream ID immediately when accepted; transient poll/download failures retry the same ID, with capped exponential backoff (six consecutive errors maximum; one-hour job deadline). Finalize completed only after private file storage; on terminal failure refund atomically and exactly once. A 45 MiB video limit bounds memory/storage. The worker removes failed or deleted jobs' input/output files after a five-minute grace period and retries incomplete cleanup. Gallery access is revoked at soft deletion; previously issued signed links can remain usable until object removal or their five-minute expiry. Gallery playback and downloads resolve fresh, owner-checked signed URLs via the private media endpoint. The input image link for live generation expires in 15 minutes. Ledger/idempotency rows remain permanently; direct Auth account deletion is intentionally restricted while accounting rows exist and needs a separate administrative retention/deletion workflow.
- **Ambiguous submit failures:** once a worker may have sent a POST, do not automatically issue a second POST if the response was lost or it crashed before saving the upstream ID. Recover known IDs and reconcile unknown outcomes where possible; otherwise mark the app job failed after a bounded interval, refund app credits, and flag possible upstream cost for operator investigation. Exactly-once external execution cannot be guaranteed without upstream submit idempotency; the app ledger must still be exactly-once. Limit active jobs and establish upstream spend caps before enabling publicly available live mode.
- **Independent processing:** `GET /api/worker` is a bounded Node.js server-side worker endpoint secured by a dedicated bearer secret. Invoke it once per minute independently of the browser. The claim transaction updates a database heartbeat even when no jobs are due; new reservations are refused if no worker has contacted the database in five minutes. Vercel Hobby's legacy cron is at most daily; use the Supabase Cron example below or another scheduler with secret headers. There is no minute-level Vercel cron default that would break Hobby deployments. Monitor scheduler invocations: an outage after reservation delays settlement until the worker is restored.
- **Demo/PWA:** mock adapter uses the same persistent jobs, validation, credits, file permissions and scheduler, time-based queued/processing states and six bundled playable original MP4s covering each duration/aspect ratio. A deterministic simulated failure exercises refunds. Service worker only precaches a public offline screen and app icons, never authenticated responses, API calls, or user media.
- **Verification:** Vitest unit tests, SQL/concurrency checks where Supabase is available, lint, typecheck, production build, real mock-flow verification (including failures); final security review before claiming production readiness.

Vercel references: [Function limits](https://vercel.com/docs/functions/limitations), [Cron plan restrictions](https://vercel.com/changelog/cron-jobs-now-support-100-per-project-on-every-plan).

## Setup and deployment

### Local setup

1. Install Node.js 24 and npm. Run `npm ci` in the project directory on a fresh checkout. The dependency lockfile is included. Both development and production builds use Webpack because Windows sandbox restrictions prevented Turbopack from creating its Sharp junction.
2. Edit `.env.local`. This workspace already has a gitignored copy with a randomly generated local worker secret. On a fresh checkout only, run `Copy-Item .env.example .env.local` in PowerShell first. Create a Supabase project and set its URL and **publishable** key in `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. In Supabase **Settings > API Keys**, copy the server-only `sb_secret_...` key into `SUPABASE_SERVICE_ROLE_KEY` (legacy `service_role` JWT also accepted; use the new secret key for new projects), and `CRON_SECRET` to a separate random value of at least 32 characters (`node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` generates one locally). Never put these keys in a `NEXT_PUBLIC_` variable. Set `NEXT_PUBLIC_SITE_URL` to the application's actual origin (localhost for development); mutation endpoints enforce this origin. `OPENROUTER_API_KEY` is optional (demo when absent). Do not commit `.env.local`.
3. In Supabase Authentication settings, enable email/password authentication and add `http://localhost:3000/auth/callback` to allowed redirect URLs. Set the deployed origin and corresponding HTTPS callback at deployment. The app uses the PKCE code exchange; keep the normal Supabase confirmation link and open it in the browser used for registration, or use a separately implemented token-hash flow if changing email templates later.
4. In Supabase SQL Editor, run `supabase/migrations/202612190001_schema.sql` then `supabase/migrations/202612190002_job_functions.sql`, then `supabase/migrations/202612190003_worker_and_storage.sql` as the project admin (or use `supabase db push` after linking the project with Supabase CLI). These create private buckets, RLS, triggers, constraints and restricted functions. Set global Storage upload limit to at least 45 MiB (within the Free plan limit), and verify buckets are private. Existing Auth accounts are backfilled; new accounts receive 20 app credits by default. Do not run the disposable regression test in a production database.
5. Run `npm run dev` and open `http://localhost:3000`. In a second PowerShell window in the same folder, run `npm run worker:local`. It reads the worker secret from `.env.local` and calls the local worker immediately and then once per minute. Keep both terminals running during local testing. Stop with Ctrl+C. Use a hosted scheduler for deployment. Keep development and production databases separate to avoid workers consuming each other's jobs.
6. For a project upgraded from the first two migrations, apply only the third migration before deploying the updated worker. Drain old live jobs first because their provider response URLs were never recorded. Never run the fixture SQL in `supabase/tests/supabase-fixture.sql` on Supabase.


The landing page, auth flow, dashboard, create form, gallery, job endpoints and SQL migrations are implemented in source. The public cinematic illustration is original CSS artwork, not example AI output. There is no mock login or fabricated credit/job data. The active model and demo label are determined server-side. Demo generation is available when Supabase and the worker are configured, without an OpenRouter key.

### Demo mode (no AI-provider charges)

Leave `OPENROUTER_API_KEY` blank, apply all three database migrations and start the worker as described above. Sign up or sign in, then open Create. Choose an image or text, a framing and a duration, and generate a shot. The job reserves app credits, is submitted by the worker, and proceeds through queued, processing and completed states. It takes several scheduled worker ticks (normally a few minutes on the one-minute schedule). The gallery plays the bundled sample matching the selected ratio and duration; it does **not** animate the prompt/image or apply the selected camera/effects. Downloads and gallery entries identify the sample as demo output. Failed and deleted media are cleaned by the worker; the accounting history is retained.

Use **Try a simulated failure** on the Create page to prefix the prompt with `[demo-fail]`, then generate. After the normal mock processing delay the worker marks the job failed and atomically refunds its credits. With the default 20 new-user credits, a 5-second success should leave 15; a subsequent 5-second simulated failure should temporarily reserve 5 and eventually return to 15. This is the expected end-to-end result, not a verified live test. Without an operational scheduler, new jobs are refused once the heartbeat expires.

The sample files are H.264/yuv420p/24 fps, fast-start MP4s generated from an original procedural desert sunset illustration; no external assets, AI model or fee used. The worker reads them from `public/demo/`; `next.config.ts` includes them in its server trace. They are shipped with the project; FFmpeg is only needed to recreate or inspect them, not to run the deployed app. To regenerate or verify the media: `npm run assets:generate` and `npm run verify:assets`.

### Installable PWA

The web manifest, 192px and 512px icons, maskable icon and iOS touch icon are bundled. The service worker registers for production builds on HTTPS or localhost. Test with `npm run build` followed by `npm start` (registration is intentionally disabled in development to avoid stale hot-reload caches). On supported browsers, use the browser's Install App / Add to Home Screen action; on iOS use Safari's Share → Add to Home Screen. Availability depends on platform/browser. The standalone app launches at the public landing page.

The service worker caches **only** `/offline.html` and four public icon files. It never stores authenticated routes, request/response API data, auth callbacks, signed URLs or video bytes. When offline, navigation shows a reconnect screen; generation, authentication and gallery playback require a connection. `npm run verify:pwa` executes dependency-free Node simulation checks for the manifest, public cache allowlist and private-navigation/media/API bypass; actual browser install and offline behavior still require runtime verification. Reference: [Next.js PWA guide](https://nextjs.org/docs/app/guides/progressive-web-apps), [manifest](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/manifest), [server file tracing](https://nextjs.org/docs/app/api-reference/config/next-config-js/output).

### Credits and live generation guard

Default daily live capacity is **zero**. The app operator must choose a budget after checking current OpenRouter pricing and configuring an upstream spend-limited API key. For example, the following permits 50 reserved live credits per UTC day (at the researched rate, that is an estimated $2.50 of generated duration, not a guaranteed billing cap). These limits are database settings and cannot be modified by clients:

```sql
update public.lumarail_settings
set starting_credits = 20, daily_live_credit_limit = 50, max_active_jobs = 3
where singleton;
```

The limit counts **all** live reservations even if refunded, and is serialized in SQL. It does not include provider price changes, fees, prior-day outstanding jobs or other API activity. Configure upstream budget limits and signup abuse prevention before allowing public paid traffic. Keep the cap at zero for demo-only use. Changing starting credits affects future profiles, not existing balances. App credits are not purchased or redeemable; no payment integration is implemented. Check uncertain upstream outcomes with `select id, provider_job_id, provider_outcome_uncertain from public.generations where provider_outcome_uncertain;` in the admin SQL Editor; a failed app job is refunded even if the upstream provider might bill the operator.

### Hosted job processing

1. Deploy the Next.js app on Vercel with all required server environment values and the production `NEXT_PUBLIC_SITE_URL`. Ensure `/api/worker` is accessible to the scheduler over HTTPS (no separate Vercel deployment protection gate, or configure its authorized bypass).
2. Configure a scheduler to send `GET https://YOUR-DEPLOYMENT/api/worker` once per minute with header `Authorization: Bearer <CRON_SECRET>`; never put the secret in a URL. Use the dedicated worker secret only, not the Supabase or OpenRouter key.
3. Optional: use Supabase Cron rather than paid per-minute Vercel cron. Enable Cron (`pg_cron`) and `pg_net` in Dashboard. Add `lumarail_worker_url` and `lumarail_cron_secret` in Supabase Vault, then execute `supabase/scheduler.sql.example` as admin. The cron command only references Vault names. `pg_net` briefly queues decrypted HTTP headers; restrict database access and use the dedicated worker secret. Check Cron run history and Vercel worker response/logs, then verify `select worker_heartbeat_at from public.lumarail_settings;` updates. This is a required account setup, not an already-running job.
4. On a disposable Supabase database, run `supabase/tests/credits_and_security.sql` as admin after the migrations; it rolls back test accounts and ledger rows. Complete mock and two-user concurrency/RLS verification before live deployment.

References: [Supabase database grants/RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [database functions](https://supabase.com/docs/guides/database/functions), [private buckets](https://supabase.com/docs/guides/storage/buckets/fundamentals), [upload limits](https://supabase.com/docs/guides/storage/uploads/file-limits), [Supabase Cron](https://supabase.com/docs/guides/cron), [pg_net](https://supabase.com/docs/guides/database/extensions/pg_net), [Vault-backed scheduling](https://supabase.com/docs/guides/functions/schedule-functions).

Reference: [Supabase Next.js SSR auth](https://supabase.com/docs/guides/auth/server-side/creating-a-client), [Next.js Proxy](https://nextjs.org/docs/app/getting-started/proxy), [Tailwind CSS with PostCSS](https://tailwindcss.com/docs/installation/using-postcss).

### Vercel deployment (demo first)

1. Complete local setup and checks. Create a separate Supabase project for deployment and apply all three migrations once, in order. Under **Settings > API Keys** obtain its publishable key and server secret key; use its project URL. Verify both private buckets and the Storage upload limit. Keep `daily_live_credit_limit = 0` and do not set an OpenRouter key.
2. Create an empty private GitHub repository. If the local project has not already been initialized, run `git init`, `git add .`, `git status --short` (confirm `.env.local`, `.next` and `node_modules` are absent), `git commit -m "Initial LumaRail implementation"`, `git branch -M main`, `git remote add origin <YOUR_REPOSITORY_URL>`, then `git push -u origin main`. If a repository already exists, use its existing remote and branch; never overwrite unrelated history. Include `package-lock.json` and `public/demo`.
3. In [Vercel Dashboard](https://vercel.com/dashboard), choose **Add New > Project** and import the repository. Use the Next.js framework preset, repository root, Node.js 24.x where available, build command `npm run build` (explicitly set this so Vercel uses Webpack), and the install command `npm ci`. Do not configure a static export.
4. In project environment variables, add the values from the table below for **Production**. Generate a distinct worker secret locally with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Set `NEXT_PUBLIC_SITE_URL` to the stable planned production HTTPS origin (no trailing pathname). Store secrets only in Vercel and your local secure configuration. Deploy, then copy the actual production domain from Vercel. If it differs, update the site URL and redeploy. Changes to public Next.js env values require a new build. Do not share real secrets in GitHub, chat or screenshots.
5. In Supabase **Authentication > URL Configuration**, set Site URL to the actual production origin and add the exact `https://YOUR-PRODUCTION-DOMAIN/auth/callback` redirect URL. Enable email sign-up and password auth. Configure a production SMTP service before inviting users; the default Supabase email service is restricted. Use an email you control for the first smoke test.
6. Configure the hosted worker scheduler above, then manually check an authorized worker invocation and heartbeat. Open the deployed app and run the demo success/failure checks and the two-user tests below. Use the canonical production origin, not an arbitrary preview domain, because mutation and callback origins are intentionally fixed. Do not expose the demo to unrestricted public signups without abuse limits.

| Environment variable | Value / visibility |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project HTTPS URL (public) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key (public) |
| `NEXT_PUBLIC_SITE_URL` | Exact production HTTPS origin (public); `http://localhost:3000` locally |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase secret key or legacy service-role key; server only |
| `CRON_SECRET` | Random 32+ character bearer secret; server and scheduler only |
| `OPENROUTER_API_KEY` | Optional, server only; leave unset until approved live test and budget configured |

References: [Vercel Git deployment](https://vercel.com/docs/git), [project setup](https://vercel.com/docs/projects/managing-projects), [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys).

### Verification checklist

From the project root (PowerShell):

```powershell
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npm run verify:assets
npm run verify:pwa
```

On a build made with no Supabase or OpenRouter credentials, with the same public origin at build and test time, run `npm run verify:production` for local HTTP checks of public pages, anonymous route guards, worker auth and PWA assets. The smoke runner starts and stops a temporary loopback Next server with blank provider/database credentials, not a live deployment.

For the database regression (disposable database only), in SQL Editor run `supabase/tests/credits_and_security.sql` after all three migrations. With psql use `psql -v ON_ERROR_STOP=1 -f supabase/tests/credits_and_security.sql` against a disposable Supabase database with credentials provided securely via your normal psql connection setup. It checks starting credits, insufficient funds, stale heartbeat refusal, replay/conflict handling, exact refunds, valid and invalid job transitions, storage metadata authorization and row permissions. It rolls back on completion. `npm test` also executes these exact migrations and regression SQL against an in-memory PGlite PostgreSQL database using minimal fixture schemas for Supabase-managed `auth` and `storage`. This validates the app SQL, not the hosted Supabase APIs. Run the parallel-session checks in `supabase/tests/concurrency.md` separately on a disposable project; the optional native PostgreSQL harness `node scripts/verify-db-races.mjs "C:/Program Files/PostgreSQL/18/bin"` creates an isolated temporary PostgreSQL cluster with a random password and loopback listener, never connects to an existing DB, and uses the same fixture schemas for concurrent reservation/refund tests.

After configuring a real disposable Supabase project and worker, verify:

- Create two test accounts A and B; each starts with 20 credits. In A create a 5-second demo job; verify queued/processing/completed, the 15-credit balance, playable sample and download. Verify `[demo-fail]` reserves 5 then restores it exactly once after failure. Refresh or close the browser mid-job to confirm independent worker processing. Delete a completed job and check it disappears without changing the ledger; worker cleanup occurs after the grace period.
- With B in a separate browser profile, A’s rows, credit ledger and private storage must not be visible. Try A’s job ID on the authenticated DELETE API as B; it must not delete A’s job. Check that B cannot obtain a new signed URL for A’s output via B’s authenticated Supabase client. Existing signed URLs are bearer links until their short expiry; do not share them. Sign out and confirm protected routes redirect.
- Run the app at phone and desktop sizes; exercise upload rejection/preview/removal, filters, download and delete confirmations. Install the production PWA in a supporting browser, go offline and navigate: verify the reconnect page and no private entries in Cache Storage. Reconnect and reopen the app. Enable paid generation only when ready to incur charges after checking the deployed demo workflow, signup limits and upstream budget.

### Final review and verification, December 19, 2026

- Passed on Windows with Node 24.16.0, npm 11.13.0 and Next 16.5.3. ESLint and TypeScript were clean. Vitest passed 18 tests in four files. The optimized Webpack build and 17 anonymous HTTP checks passed. Run typecheck separately from the build because Next regenerates its types. The production dependency audit reported zero known vulnerabilities. The local worker bearer secret and three server variable names were absent from all 38 client JS files inspected.
- Both embedded and native PostgreSQL executed all three migrations and the rollback regression on minimal Supabase schema fixtures. The native race tests passed duplicate submission, competing reservations, simultaneous refunds and ledger reconciliation. Restrictive Storage policies blocked cross-user reads and direct writes even with a permissive test policy. A separate worker test ran the real handlers, adapter, SQL and demo files with simulated authentication and Storage. It exercised successful upload, replay, polling, completion, refund, deletion, failed upload expiry, stale mode refusal, uncertain submissions, expired leases, and a mocked OpenRouter response sequence including a transient polling error. All paid requests were stubbed.
- The production route trace contains Sharp and the worker trace contains all six sample MP4s. Six FFmpeg decodes, format checks, four PNG sizes, simulated PWA cache/privacy checks and a local worker loopback invocation passed. Public browser checks covered narrow and wide landing views plus the anonymous Create redirect.
- Still requires a real account to verify hosted Supabase email, grants, storage and playback, scheduler operation, the authenticated app, Vercel deployment and paid OpenRouter generation. Browser PWA installation and offline behavior still need a device check. No deployment or paid call was made.
- Preserve separate deployment secrets. The example includes only variables used by the app. Avoid committing or sharing local configuration, particularly when working in a synced folder. Service-role access bypasses RLS. Use only trusted server code and restricted deployment environments. Before enabling real generation, verify signup abuse controls, upstream budget limits and current prices. The app refunds failures independently of external provider billing.
