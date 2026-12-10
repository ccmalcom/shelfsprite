# CLAUDE.md — ShelfSprite

Project context for AI assistants. Read this file first, then load the relevant sub-document or
source file before changing behavior.

## What this is

ShelfSprite is a personal, AI-assisted book-analysis and recommendation app at
`shelfsprite.app`. It starts from a Goodreads or StoryGraph CSV export, or from books the reader
adds directly (a pasted list, the quick-rate grid, or search), enriches each book with catalog
metadata, derives a taste profile, and recommends real books from the catalog.

The application is a TypeScript/Next.js app rooted at the repository root, deployed only on
Vercel. Next route handlers under `app/api/` are the backend, and `lib/api.ts` calls them at the
same-origin `/api` prefix. Supabase provides authentication and user identity. User-owned
application data is tenant-scoped in Supabase Postgres, accessed through drizzle-orm using the
schema in `lib/server/schema.ts`; drizzle-kit owns schema migrations. There is no
separate web service or worker deployment.

The product is invite-only. Supabase JWT `sub` values are the tenant keys, and every data access
path must preserve its `user_id` boundary. Local mode uses the `local` user only when no Supabase
variable is set, `ALLOW_LOCAL_AUTH=true`, and `NODE_ENV` is not `production` (see “The auth-mode
decision” below).

`invite_requests` is the one deliberate exception to that tenancy rule. Waitlist rows are submitted
from the public marketing page by people who have no Supabase `sub` yet, so there is nothing to
scope them to; they are readable only by admins. Do not "fix" it by adding a `user_id`.

## Code map

- `app/` — pages and same-origin API route handlers.
- `components/` — application and design-system components.
- `lib/api.ts` — typed browser client for `/api`.
- `lib/server/` — database, auth, catalog, enrichment, profile, recommender, import,
  export, administration, and wire-format domain code.
- `drizzle/` — generated migration SQL and drizzle metadata snapshots.
- `proxy.ts` — page-session middleware; API authentication stays in route handlers.
- `utils/supabase/` — browser and middleware Supabase clients; `hooks/` — shared React hooks.
- `scripts/` — operator scripts run by hand: `rotate-encryption-key.ts`
  (`npm run db:rotate-encryption-key`), `stamp-baseline.ts` (one-time adoption of an existing
  database, not for a fresh one), `screen-classes.ts`, `generate-pwa-icons.mjs` (install icons
  from `app/icon.svg`), fixture recorders and the benchmark.

See `docs/architecture.md` for the server module map, `docs/frontend.md` for UI and client
patterns, `docs/hosting.md` for deployment and operational history, and `docs/conventions.md` for
repository conventions. Agent config, design tooling, working notes and the historical planning
archive (`docs/superpowers/`) live in the private shelfsprite-toolbox repo, checked out into this
folder by `scripts/toolbox.sh`; do not rewrite that archive to match the current implementation.

## Load-bearing invariants

### Ratings

Ratings use a 0.5 grid from 0.5 through 5.0. `books.app_rating` and
`books.goodreads_rating` are `numeric(2,1)` columns and must keep drizzle
`mode: 'number'`; otherwise Postgres values arrive as strings and numeric comparisons silently
misbehave. Keep `lib/server/rating.ts` dependency-free: client code imports it, so adding
Zod or another server dependency there increases every affected browser bundle.

`0` is a sentinel, never a rating. `app_rating IS NULL` means there is no in-app override,
`goodreads_rating = 0` means unrated, and `0` on an API mutation means “clear this rating.” The
Zod schemas for `POST /books` and `PATCH /books/{id}/feedback` deliberately accept a permissive
`z.number()`; each route then special-cases `0` and applies the manual `isValidRating` guard. Do
not move the grid/range rule into the Zod object, because the manual guard owns the API's stable
422 message. Whole ratings serialize as integers (`4`, not `4.0`), while half ratings serialize
as decimals (`4.5`).

### API wire-format primitives

`lib/server/serialize.ts` defines the API and prompt wire format. Client behavior and
stored prompt inputs depend on these exact representations even though the helpers retain their
`py*` names:

- `pyRound` applies ties-to-even (banker's) rounding to the exact binary value. `round2` and
  `round4` must
  continue to route through it; `Math.round(x * 10 ** d) / 10 ** d` is wrong on exact ties (odd
  eighths at two digits and odd 32nds at four digits). `pyRoundHalfEven` supplies the same
  ties-to-even rule for integer rounding.
- `pyFloatStr` preserves float identity: integral floats end in `.0`, negative zero is `-0.0`,
  and ordinary non-integral, exponent-form, and non-finite values retain their current shortest
  string representation. Use `pyFloat` where a value must remain visibly a float.
- `pyRepr` is not JSON. It emits single-quoted strings where possible, `None`/`True`/`False`, and
  comma-space separators for containers. Mappings that require insertion order must be `Map`
  instances.
- `pyJsonDumps` is compact only in the sense of having no indentation: it preserves Unicode and
  emits a space after every comma and colon. It is recursive so punctuation inside strings is
  never rewritten. Use an ordered `Map` for order-sensitive JSON objects because V8 reorders
  integer-like keys on plain objects. `pyJsonDumpsIndented` is a separate export format with
  two-space indentation, lowercase ASCII escapes (including UTF-16 surrogate pairs), and no
  trailing newline; it is not interchangeable with `pyJsonDumps`.

### Enrichment jobs and Vercel duration

`app/api/enrich/start/route.ts` and `app/api/enrich/tick/route.ts` must each
export the literal `maxDuration = 300`. Do not replace the literal with an imported binding,
including `FUNCTION_CEILING_SECONDS`: Next's static segment-config analyzer requires a literal,
and the imported form makes `next build` fail during “Collecting page data” without naming the
offending file.

Background enrichment uses atomic conditional lease claims. Chunks are time-bounded, never
count-bounded: `CHUNK_BUDGET_MS = 240_000` reserves time below the 300-second function ceiling.
Continuation uses Next's `after()` only to send a job ID to the separate `/api/enrich/tick`
route. Never run chunk work inside `after()`, and never replace this with `waitUntil`.

Progress is derived by recounting persisted enrichment rows, including the run-relative
`resolved_at >= started_at` rule; never accumulate an in-memory counter as job truth. Job creation
must explicitly pass `progress: 0` and `total: 0`, because those NOT NULL columns do not have a
reliable server default across database vintages. The hand-written `NewJobValues` interface in
`lib/server/enrichmentJobs.ts` is the TypeScript guard that keeps both fields required;
do not replace that insert type with drizzle's looser `$inferInsert`.

### Administration and transaction boundaries

Transaction boundaries are chosen per operation and deliberately differ. In
`lib/server/invites.ts`, `backfillFromSupabase` is transactional after its remote read;
`createInvite` is not wrapped in one transaction because its GoTrue write cannot roll back; and
`revokeUser` records revocation before its separately transactional purge so a purge failure does
not cause a retry of the irreversible GoTrue deletion. Do not “harmonize” these functions.

`lib/server/supabaseAdmin.ts` sends the Supabase secret on the `apikey` header only,
never `Authorization`; Supabase interprets an Authorization value as a JWT, while current
`sb_secret_*` keys are opaque. Its error-message fallback must remain `data.msg || data.message`,
not `??`: `||` falls through on every falsy value, including an empty string, while `??` falls
through only for null or undefined. The `admin_me` handler at `GET /api/admin/me` is intentionally
configured with `requireAuth: false`; the route itself performs the admin check and must answer
unauthenticated and non-admin callers instead of being pre-empted by the wrapper. Its own `catch`
swallows `AuthError` into `is_admin: false`, but must rethrow `AuthConfigError` so a misconfigured
deployment answers 503 instead of a confident `false` it cannot stand behind.

### The auth-mode decision

`lib/server/authMode.ts#resolveAuthMode` is the single validated decision about whether auth is on.
API bearer verification and page middleware both call it; neither may re-derive the answer from
`process.env`, because two independent derivations are how the layers came to disagree.

It fails closed by construction. Any Supabase variable present means hosted auth is intended and
the set must be complete; a partial set raises `AuthConfigError` rather than downgrading to local
mode. Local unauthenticated mode requires `ALLOW_LOCAL_AUTH=true` and a non-`production`
`NODE_ENV`. `AuthConfigError` is a configuration fault, not an auth failure: `withApi` answers 503,
never 401, and callers must not catch it into a permissive default. Keep `authMode.ts`
dependency-free — page middleware imports it, so anything added there ships in the middleware
bundle.

Server tests run in that deliberate local mode via `vitest.setup.ts`, which sets the flag with
`??=` so a test file can still delete it to exercise the fail-closed path.

### Page middleware versus API authentication

`proxy.ts` must keep `api` in the matcher's negative lookahead, and must keep excluding
`manifest.webmanifest`, `sw.js` and `offline.html`: Chrome fetches the manifest without cookies,
so gating it redirects to `/login` and makes the installable app silently uninstallable. The
service worker (`public/sw.js`) caches only hashed `/_next/static/*` output and its offline page;
it must never cache HTML, RSC payloads, `/api/*` or anything carrying credentials (see
`docs/frontend.md`). The proxy gates page
routes only; API handlers perform their own bearer authentication through `withApi`, and internal
enrichment routes validate `CRON_SECRET`. When the proxy once matched `/api/*`, cookieless
internal tick requests were redirected to `/login`. The bug stayed invisible for a long stretch
because a 307 redirect is a successful fetch and therefore throws no network error.

An unauthenticated `/` is **rewritten** to `/welcome`, not redirected, so the shared URL stays
`shelfsprite.app`. Two consequences are load-bearing. The rewrite response must carry
`supabaseResponse`'s cookies, or a token `getUser()` just refreshed is silently discarded — and the
same rule applies to the `/login` gate's own redirect responses (`!user` → `/login`,
authenticated-on-`/login` → `/`), which must copy `supabaseResponse`'s cookies for the same
reason. And because the URL never changes, `/login` never loads for that visitor, so
`components/InviteHashRedirect.tsx` must stay mounted on the marketing page as well as on `/login`
— otherwise a misdirected Supabase invite link strands its one-time token in the address bar with
no error and no failed request.

### Tests and build gate

There are two test runners with disjoint ownership. `npm test` runs Jest for everything except
`lib/server/**` and `app/api/**`. `npm run test:server` runs Vitest for exactly those two paths,
as fixed by `vitest.config.ts`'s `include`. Running only one runner is not a complete test pass.
`npm run build` is also required: it is the only gate that catches Next segment-config and
prerender failures.

### Database migrations and production shape

`drizzle-kit generate` never reads a live database. It only diffs
`lib/server/schema.ts` against `drizzle/meta/*.json`, so “generate emitted
nothing” does not prove production has no drift. Verify production columns, nullability, and defaults with
`information_schema.columns`, never with `schema.ts` comments. Generate migrations from the
checked-in schema and snapshot, inspect the SQL, then apply through the documented drizzle
workflow. On an empty database, `npm run db:migrate` builds the whole schema from `0000` onward.

Every table in `schema.ts` must end with `.enableRLS()`, so its migration turns row-level security
on. With no policies, RLS shuts the Supabase Data API's `anon` and `authenticated` roles out of
application data; the app is unaffected because it connects as the tables' owner through
`DATABASE_URL`. `lib/server/__tests__/schema-rls.test.ts` fails on a table without it.

**Before merging a PR that adds a migration**, run `npm run db:migrate` against production and
confirm the new shape with `information_schema.columns`. Merging deploys on its own, so unmigrated
code goes live the moment the merge lands, and a "migrate before deploying" note in the PR body is
not a guard: PR #98 (2026-09-23) merged with exactly that note in place and the live app failed for
over an hour until the migration was run by hand.

## Product decisions

The approved application design combines Ink & Paper’s desktop rail and reading-first layout
with Ember & Ivory’s warm palette. See `docs/design-concepts/home-library/implementation.md`
and `docs/frontend.md` before extending it. The warm palette is shared globally, including
public entry pages and setup. Reuse `PageHeading` for editorial app-page headings and
`EntryFrame` for authentication entry screens. Marketing screenshots use labeled fictional
fixtures; refresh them when their pictured UI changes.

1. Books come only from what the reader hands ShelfSprite: a CSV export (Goodreads, The
   StoryGraph, a ShelfSprite backup, or a column-mapped CSV), a pasted list, the quick-rate grid,
   or manual add. Never scrape Goodreads or any other reading site, or call its API.
2. CSV import is import-once cold-start seeding. Later imports must never overwrite
   ShelfSprite-owned `app_rating` or `app_review` values.
3. Recommendations are two-stage: deterministic retrieval produces real catalog candidates,
   then Claude reranks and explains them. Claude is never the recommender and invented titles
   never enter the candidate set.
4. Enrichment is the foundation. Every book receives a `resolution_confidence` label of
   `HIGH`, `MEDIUM`, or `LOW`; ambiguity stays `LOW` so it can be surfaced for correction.
5. Taste profiles are metadata-driven from ratings plus enriched metadata grouped by rating tier.
   In-app reviews are direct evidence and outweigh metadata inference once present.
6. Evals are a later-phase product differentiator.

## Commands

Run every gate from the repository root:

```bash
npm run test:server  # Vitest: lib/server/** and app/api/**
npm test             # Jest: everything else
npm run type-check   # tsc --noEmit
npm run lint
npm run format:check
npm run build        # required Next segment-config/prerender gate
```

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
