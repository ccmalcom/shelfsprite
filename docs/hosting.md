# Hosting & Deployment — ShelfSprite

## Current runtime

ShelfSprite is one Next.js application deployed on Vercel. Pages and same-origin `/api` route
handlers run from the repository root; server modules access Supabase Postgres through drizzle-orm and
verify Supabase sessions through JWKS. There is no separate web service or resident worker.

The product is invite-only. Users may store an encrypted Anthropic key, with a server-level key as
fallback, and the Google Books integration may use a shared server key.

## Configuration ownership

Application environment variables live in **Vercel project settings**. Auth redirect policy,
users, and other Supabase-managed settings live in the **Supabase dashboard**. Treat both as part
of the deployed system: a missing variable or dashboard allowlist entry is not repairable with a
code-only change.

Current source readers under `lib`, `app`, and `utils` use:

| Variable                               | Purpose                                                                                                    |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                         | Supabase Postgres connection used by `getDb`; required for data access.                                    |
| `NEXT_PUBLIC_SUPABASE_URL`             | Browser Supabase client and server-side fallback for the project URL.                                      |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Browser/session middleware key. Required whenever any Supabase variable is set.                            |
| `SUPABASE_URL`                         | Preferred server-side Supabase URL for JWKS and admin calls.                                               |
| `SUPABASE_JWKS_URL`                    | Optional explicit JWKS endpoint override.                                                                  |
| `SUPABASE_JWT_ISSUER`                  | Optional expected `iss` override; defaults to `<project URL>/auth/v1`.                                     |
| `ALLOW_LOCAL_AUTH`                     | Opt-in for local unauthenticated mode. Never honoured in production.                                       |
| `SUPABASE_SECRET_KEY`                  | Server-only GoTrue admin credential for invite/list/delete calls.                                          |
| `ADMIN_EMAILS`                         | Comma-separated, case-insensitive admin allowlist.                                                         |
| `FRONTEND_URL`                         | Public app origin used to build invite `redirect_to`; no trailing slash.                                   |
| `ENCRYPTION_KEY`                       | AES-256-GCM key for stored per-user Anthropic credentials.                                                 |
| `ANTHROPIC_API_KEY`                    | Server fallback when a user has no stored key.                                                             |
| `GOOGLE_BOOKS_API_KEY`                 | Optional Google Books credential.                                                                          |
| `NEXT_PUBLIC_BOOKSHOP_AFFILIATE_ID`    | Optional Bookshop.org affiliate ID, inlined at build. Unset, book links go out plain with no disclosure.   |
| `MYLIBRARY_MODEL`                      | Profile and rerank model override; defaults to `claude-sonnet-5-5`. Never applies to the Haiku operations. |
| `MYLIBRARY_MODEL_PROFILE`              | Profile build/update model; falls back to `MYLIBRARY_MODEL`.                                               |
| `MYLIBRARY_MODEL_RERANK`               | Rerank model (recommend, similar, discover); falls back to `MYLIBRARY_MODEL`.                              |
| `MYLIBRARY_MODEL_SEED`                 | Seed/interpret model; defaults to `claude-haiku-5-5`.                                                      |
| `MYLIBRARY_MODEL_ARCHETYPE`            | Archetype model; defaults to `claude-haiku-5-5`.                                                           |
| `MYLIBRARY_MODEL_DISTILL`              | Directive-distill model; defaults to `claude-haiku-5-5`.                                                   |
| `MYLIBRARY_MODEL_REVEAL`               | Reveal-line model; defaults to `claude-haiku-5-5`.                                                         |
| `MYLIBRARY_REQ_PER_SEC`                | Catalog request-rate override.                                                                             |
| `MYLIBRARY_MONTHLY_SOFT_CAP_USD`       | Per-user monthly visibility cap; warn-only.                                                                |
| `MYLIBRARY_USAGE_WARN_THRESHOLD`       | Fraction of the soft cap at which the warning appears.                                                     |
| `FEEDBACK_PROMPTS_ENABLED`             | Global targeted-feedback prompt switch; defaults to `true`.                                                |
| `FEEDBACK_SNOOZE_HOURS`                | Prompt snooze period; defaults to 72 hours.                                                                |
| `GITHUB_TOKEN`                         | Fine-grained token used to create feedback issues.                                                         |
| `GITHUB_REPO`                          | Target `owner/name`; defaults to `ccmalcom/shelfsprite`.                                                   |
| `GITHUB_WEBHOOK_SECRET`                | Shared secret used to verify GitHub webhook signatures.                                                    |
| `GITHUB_IN_PROGRESS_LABEL`             | Issue label mapped to active work; defaults to `in progress`.                                              |
| `CRON_SECRET`                          | Bearer secret for enrichment tick and janitor routes.                                                      |

`getDb` requires Postgres even when auth is disabled.

### The auth-mode decision (fail-closed)

`lib/server/authMode.ts#resolveAuthMode` is the one place that decides whether auth is on. Both API
bearer verification (`lib/server/auth.ts`) and page middleware
(`utils/supabase/middleware.ts`) call it, so the two layers can no longer disagree:

1. **Any** Supabase variable present means hosted auth is intended. The set must then be complete —
   a project URL (`SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_URL`) **and**
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. A partial set is a configuration error, never a
   downgrade to local mode.
2. Local unauthenticated mode requires `ALLOW_LOCAL_AUTH=true` **and** a `NODE_ENV` other than
   `production`. Absent variables alone no longer mean "auth off".

A configuration error is not an authentication failure. API routes answer `503 Server
authentication is not configured` and log the detail; page middleware answers a plain `503` and
logs; `instrumentation.ts` reports the same condition once at server start so it shows up in the
deploy's first log lines. Nothing serves an anonymous request as the `local` administrator.

The historical failure this closes: `authEnabled()` was false whenever no Supabase URL or JWKS URL
was present, and `verifyRequestUser` then returned `{ userId: 'local', isAdmin: true }`. A
production deploy missing one Supabase variable served every unauthenticated request — the admin
APIs included — as the local administrator, with page middleware silently no-oping alongside it.

Access tokens are verified against the project's JWKS with `aud: authenticated`, `alg: ES256`, and
now an `iss` check against `<project URL>/auth/v1` (override with `SUPABASE_JWT_ISSUER`).

### GitHub issue integration

Set these keys on Vercel for Preview and Production, and in the local environment file for local
work:

| Key                        | Notes                                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GITHUB_TOKEN`             | Fine-grained PAT scoped to `ccmalcom/shelfsprite` with Issues: read & write. Required; issue creation is hidden in the admin UI when it is unset. |
| `GITHUB_REPO`              | Target repository in `owner/name` form. Defaults to `ccmalcom/shelfsprite`.                                                                       |
| `GITHUB_WEBHOOK_SECRET`    | Shared secret for `x-hub-signature-256`. Required; the webhook answers 503 when unset and never skips verification.                               |
| `GITHUB_IN_PROGRESS_LABEL` | Label that means the issue is being worked. Defaults to `in progress`.                                                                            |

Create the repository webhook under GitHub → Settings → Webhooks → Add webhook:

- Payload URL: `https://shelfsprite.app/api/github/webhook`
- Content type: `application/json`
- Secret: the value of `GITHUB_WEBHOOK_SECRET`
- Events: Let me select individual events → **Issues** only

The route maps `closed` to `resolved`, `reopened` and `assigned` to `in_progress`, and `labeled`
with the configured label to `in_progress`. Every other event is a 200 no-op. Missed deliveries
can be redelivered from GitHub's webhook delivery log, and status remains editable by hand in the
admin Feedback tab.

### Invite redirect configuration

`supabaseAdmin.ts#inviteUser` includes
`redirect_to=<FRONTEND_URL>/auth/callback` only when `FRONTEND_URL` is set. The exact callback URL
must also appear in Supabase Auth → URL Configuration → Redirect URLs. If either half is absent,
GoTrue falls back to its configured Site URL and invite tokens can land on a page that does not
establish the session. Because the app is invite-only, this configuration is load-bearing.

At the 2026-08-14 retirement capture, `FRONTEND_URL` was absent from Vercel. The open remediation
is recorded in `todo.md` (private toolbox repo); do not assume an external setting changed merely because the code is
correct.

### Auth email: Resend SMTP and templates

Supabase Auth sends the invite and change-email messages; there is no email code in the app.
Since 2026-12-09 it sends through Resend's SMTP (Supabase Auth → SMTP Settings: host
`smtp.resend.com`, user `resend`, the password is a Resend API key) from a sender on
`shelfsprite.app`, replacing Supabase's built-in mailer and its low hourly limit. ShelfSprite has
its own Resend account, separate from any other project's. The domain's DKIM, the `send.` SPF and
MX records, and a monitoring-only `_dmarc` (`p=none`) live in Vercel DNS.

The message bodies live in `docs/email-templates/` and are pasted by hand into Supabase Auth →
Email Templates: `invite.html` into **Invite user** and `email-change.html` into **Change email
address**. The repository copy is the source of truth; after editing one, paste it again. Prettier
ignores that folder because it wraps Go template actions such as `{{ .Email }}` across lines.
A saved template can take up to 10 minutes to reach outgoing mail: Supabase Auth caches each
fetched template for `TemplateMaxAge` (10 minutes) and the dashboard save does not clear it. Wait
out the cache before deciding a template was rejected. A template is only refused for a Go
`html/template` parse error (logged as `templatemailer_template_body_parse_error`) or for being
larger than 1 MB.
Subjects are set in the same dashboard: "You're invited to ShelfSprite" and "Confirm your
ShelfSprite email change". The templates load their wordmark from `public/email/lockup.png` at
`https://shelfsprite.app/email/lockup.png`, so that file must stay at that path.

The invite button links to `https://shelfsprite.app/auth/confirm?token_hash={{ .TokenHash }}&type=invite`
rather than `{{ .ConfirmationURL }}`, because `ConfirmationURL` points at the Supabase project's
`/auth/v1/verify` address and mail providers flag a link whose domain differs from the sender's.
The domain is written out instead of `{{ .SiteURL }}` so the link does not depend on the dashboard's
Site URL setting. `/auth/confirm` verifies nothing on load: it renders a button that posts the token
hash to `/auth/confirm/verify`, which calls `verifyOtp`, sets the session cookies and redirects to
`/auth/callback` for the password step. The click is deliberate, because mail security scanners open
links before the recipient does and would otherwise spend the one-time token. Invites sent with the
older template still go through Supabase's `/verify` and land on `/auth/callback` with tokens in
the hash, which keeps working, so `FRONTEND_URL` and the Redirect URLs entry above still matter for
those and for any recovery link sent from the dashboard.

### Rotating ENCRYPTION_KEY

`ENCRYPTION_KEY` encrypts every user's saved Anthropic key (`user_settings.anthropic_api_key_encrypted`).
Swapping it alone strands those rows: `resolveAnthropicKey` silently falls back to the server key
and `GET /api/settings/api-key/status` answers 500. Re-encrypt first with
`scripts/rotate-encryption-key.ts`, which reads `ENCRYPTION_KEY_OLD`, `ENCRYPTION_KEY_NEW` and
`DATABASE_URL`, is a dry run unless given `--apply`, writes in one transaction, skips rows already
on the new key (so it is safe to rerun), and prints counts and row ids only.

1. Generate the new key: `openssl rand -base64 32`.
2. Dry run against production and check the printed host and counts:
   `ENCRYPTION_KEY_OLD=… ENCRYPTION_KEY_NEW=… npm run db:rotate-encryption-key`.
3. Apply: the same command with `-- --apply`.
4. Set `ENCRYPTION_KEY` to the new value in every Vercel environment that has it, and in the
   local `.env`.
5. Redeploy production.
6. Rerun step 3. A key saved through the old deployment between steps 3 and 5 was written under the
   old key; the rerun re-encrypts it and reports everything else as already on the new key.

Between steps 3 and 5 the live deployment cannot read the rotated rows, so keep that window short.
A non-zero "unreadable" count names rows that decrypt under neither key; they are left untouched.

## Railway's environment, recorded at retirement (2026-08-14)

Railway's variable set was captured before the service disappeared. Only names were recorded;
values were never read. Eleven variables were present:

`ADMIN_EMAILS`, `CORS_ORIGINS`, `DATABASE_URL`, `ENCRYPTION_KEY`, `FEEDBACK_PROMPTS_ENABLED`,
`FEEDBACK_SNOOZE_HOURS`, `FRONTEND_URL`, `GOOGLE_BOOKS_API_KEY`, `MYLIBRARY_DATA_DIR`,
`SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_URL`.

Two absences were findings. `REDIS_URL` was never set, confirming that the optional queue was not
the production path. None of the four `MYLIBRARY_*` tuning variables (`MODEL`, `REQ_PER_SEC`,
`MONTHLY_SOFT_CAP_USD`, `USAGE_WARN_THRESHOLD`) was set, so the retired service used code
defaults.

`CORS_ORIGINS` and `MYLIBRARY_DATA_DIR` died with that service: same-origin route handlers need no
CORS setting, and catalog caching is in Postgres. `SUPABASE_SERVICE_ROLE_KEY` was the old name for
the credential now read as `SUPABASE_SECRET_KEY` in Vercel.

Three values used by the current app were present on Railway and absent from Vercel at capture
time:

| Variable                   | Current reader                | Fallback when unset | Retirement finding                            |
| -------------------------- | ----------------------------- | ------------------- | --------------------------------------------- |
| `FEEDBACK_SNOOZE_HOURS`    | `feedbackPrompts.ts`          | `72`                | Benign.                                       |
| `FEEDBACK_PROMPTS_ENABLED` | `feedbackPrompts.ts`          | `true`              | Benign only if the old value was also `true`. |
| `FRONTEND_URL`             | `supabaseAdmin.ts#inviteUser` | Omits `redirect_to` | Invite configuration defect until set.        |

The value of `FEEDBACK_PROMPTS_ENABLED` was masked during the capture and remains an open question.
If Railway held `false`, leaving it unset in Vercel silently re-enabled targeted prompts. Preserve
this question until the old value is independently confirmed or the desired current value is set
explicitly.

## Closing an account on request

The privacy policy (`/privacy`) promises that an emailed request closes the account and removes
everything, within the window in `lib/legal.ts`. No single tool does that yet. Revoking the user
from the admin page deletes the Supabase sign-in user and every row `deleteAccountRows` covers
(including the activity log), but leaves these behind:

- the `invites` row, with the email, marked revoked;
- `feedback` and `feedback_prompt_state` rows for the user;
- any `invite_requests` row for the email;
- the user's `rate_limits` rows (bucket keys end in `:<user_id>`).

After revoking, remove them by hand, with the user's Supabase `sub` and email:

```sql
delete from feedback where user_id = :user_id;
delete from feedback_prompt_state where user_id = :user_id;
delete from rate_limits where bucket_key like '%:' || :user_id;
delete from invite_requests where lower(email) = lower(:email);
delete from invites where lower(email) = lower(:email);
```

Then confirm by email from the contact address. IP-keyed `invite_request:<ip>` rate-limit rows
are not linked to an account and are not covered.

## Vercel cron and enrichment continuation

`vercel.json` registers one cron:

```text
/api/enrich/janitor  17 3 * * *
```

Vercel cron jobs run against **production deployments only**. Preview deployments do not exercise
this schedule. When `CRON_SECRET` exists, Vercel sends it as `Authorization: Bearer
$CRON_SECRET`; `isValidCronSecret` fails closed when the value or header is absent.

The enrichment flow is serverless:

- `POST /api/enrich/start` creates/claims a durable job and runs one bounded chunk.
- `app/api/enrich/start/route.ts` and `tick/route.ts` each export the literal
  `maxDuration = 300`.
- `CHUNK_BUDGET_MS = 240_000` stops work below that function ceiling.
- `rearmAfterResponse` uses Next's `after()` to send only the job ID to
  `POST /api/enrich/tick`; chunk work never runs inside `after()`.
- `GET /api/enrich/status/{job_id}` can repair an active reclaimable job during polling.
- The janitor calls `repairActiveJobs` to mark stale work failed or re-arm an expired/null lease.

Dispatch failures are guarded. `runClaimedChunk` preserves progress and returns `rearmed: false`
when synchronous scheduling fails; `repairActiveJobs` catches failures per job and reports them in
`dispatchFailed`. This is recoverable, not self-healing: if a missing `CRON_SECRET` also prevents
the janitor from authenticating, the job remains intact but cannot resume until configuration is
fixed and a healthy repair path runs.

`proxy.ts` must continue to exclude `api`. Internal tick and cron calls carry a bearer
secret but no Supabase session cookie; when page middleware matched `/api/*`, it redirected those
requests to `/login`. A 307 did not throw, so the failure looked like successful scheduling.
`rearmAfterResponse` now checks `response.ok` and logs non-2xx outcomes.

### Continuation verification caveat

Continuation can be tested reliably only through the production custom domain. The dispatcher
builds the tick URL from the request origin. Vercel deployment protection can intercept a preview
self-fetch before the route handler sees `CRON_SECRET`, producing the same symptom as a broken
secret. Do not diagnose that path from a protected preview URL.

A useful smoke test must force more than one chunk. Tick count alone is insufficient: status-poll
repair can schedule repeated ticks while progress remains frozen. Require both a successful tick
invocation and persisted progress advancing across the chunk boundary.

Production verification on 2026-08-13 used a temporary 100-second chunk budget and a forced
159-book run. One tick advanced the job across the boundary and it completed at 159/159; the budget
was restored to 240 seconds immediately afterward. This proves start→tick continuation. It does
**not** prove tick→tick chaining, because the first tick completed the remaining work. Exercising
that caveat requires a substantially larger library or a temporary budget near 40 seconds.

The scheduled janitor's first observed run remains an operational follow-up in `todo.md` (private toolbox repo). Vercel's
runtime-log retention did not cover the original observation window, so an absent log line was not
evidence that the cron failed.

## Database migrations: drizzle-kit

All new migrations use drizzle-kit from the repository root:

```bash
npm run db:generate
# inspect drizzle/NNNN_*.sql before continuing
npm run db:migrate
```

`drizzle-kit generate` compares `lib/server/schema.ts` with `drizzle/meta/*.json`. It **never reads
the database**, so an empty diff says nothing about production drift. Verify production columns,
nullability, and defaults through direct database introspection.

Always inspect generated SQL. A drop-and-recreate for a `books` type change can destroy ratings;
type changes must be expressed as an in-place `ALTER COLUMN ... TYPE ... USING ...` operation.
`0001_half_star_ratings.sql` is the worked example.

Migrations are manual and never part of `npm run build`. Vercel builds may run concurrently for
production, previews, and rollbacks; applying schema changes there can race or target the wrong
database. Apply a reviewed migration in a deliberate release window against a known
`DATABASE_URL`.

### Baseline adoption and schema drift

`drizzle/0000_baseline.sql` snapshots the production schema that already existed. It was stamped,
not executed: `npm run db:stamp-baseline` records only migration `0000` in drizzle's ledger after
confirming `public.books` exists. Later migrations must be applied normally; stamping them would
mark real work complete without running its SQL.

The baseline came from a production `pg_dump`, never from a fresh `alembic upgrade head`. The two
lineages gave `enrich_jobs.progress` and `total` different, legitimate server-default shapes.
Current code is compatible with both because job creation explicitly supplies `progress: 0` and
`total: 0`, and `NewJobValues` keeps those fields required at compile time.

`0002_align_nullability.sql` is intentionally hand-written. The checked-in schema and snapshots
already said the affected fields were not null, so generate could not detect that the live
database differed. It is safe on both lineages because setting NOT NULL on an already-NOT NULL
column is a no-op.

Server defaults that remain only in production do not need to be copied into the drizzle schema
when application inserts always supply the values. Adding such defaults to `schema.ts` can weaken
drizzle's inferred insert type and remove useful compile-time checks.

## Retired migration and deployment history

Alembic owned the production schema while the retired service was live and stopped at
`0019_add_enrich_job_leases`. The database's historical `alembic_version` row and the deleted
`alembic/versions/` chain explain the lineage from which `0000_baseline.sql` was captured; neither
is a live migration mechanism now. Do not author a new legacy revision or restore migration-on-boot
behavior.

The old container ran `alembic upgrade head` before binding its web port. That made a deployment
depend on the image containing the database's recorded revision and caused a real failure when a
migration was applied from a branch the deployed image did not contain. This remains useful
history, but it is not a Vercel runbook: current schema changes follow the manual drizzle workflow
above.
