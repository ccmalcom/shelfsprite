# Frontend — ShelfSprite

Next.js (App Router) + React + Tailwind + SWR (data fetching) + framer-motion (swipe).

The browser UI and backend are one Next.js application. Route handlers under
`app/api/**` call the drizzle-backed modules in `lib/server/**`, verify Supabase
JWTs, and own rate limiting and encryption. The typed client in `lib/api.ts` sends every request to
the same-origin `/api` prefix.

## Auth (Supabase, auth-only)

Supabase is used purely to get a session — never to query tables from the browser. The server route
handlers own application data. `utils/supabase/client.ts` is the singleton browser client;
browser `authEnabled` is false when the public Supabase variables are absent. With server-side
Supabase URL/JWKS configuration absent too, local development runs unauthenticated.
`lib/api.ts#authHeaders` attaches the session's `access_token` as
`Authorization: Bearer` on every request, and the route handler verifies it through JWKS.
`utils/supabase/middleware.ts` refreshes the session and gates page requests (a no-op in local
mode): an unauthenticated request for exactly `/` is **rewritten** to the public marketing page at
`/welcome`, and every other unauthenticated page is redirected to `/login`. The rewrite is
deliberately not a redirect — `shelfsprite.app` is the URL people share, and a redirect means that
is never the URL they land on. It, and both `/login`-gate redirects, are built from
`supabaseResponse`'s cookies so a session the `getUser()` call just refreshed is not thrown away.
`app/login` is the invite-only email-and-password sign-in. The
public variables are `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.

**Auth boundaries do a FULL document load, not client-side nav** (`window.location.assign`): sign-in, sign-out, and destructive clear-library / delete-account actions all hard-reload. The SWR cache + component state (notably `LibraryGate`'s latch) are in-memory and global, so a client-side `router.push` after these leaks previous user's state until a manual refresh. Don't revert these to `router.push`/`replace`. `app/auth/callback` (invite-link landing page — see `docs/hosting.md` Admin console notes) follows the same rule for its post-password-set and error-state navigations.

**Invite/recovery links must land on `/auth/callback`** (the only page that prompts for a
password; it also consumes hash tokens). Current invite emails reach it through `/auth/confirm`
(token-hash links on shelfsprite.app; see `docs/hosting.md`, Auth email), which redirects there
with the session already set. Links in the older implicit-grant form still arrive with the hash. This requires **both** `FRONTEND_URL` in the Vercel project,
so `supabaseAdmin.ts#inviteUser` sends `redirect_to=<FRONTEND_URL>/auth/callback`, **and** that exact
URL in the Supabase dashboard's Auth → URL Configuration → **Redirect URLs** allowlist. If either
is missing, GoTrue falls back to the project Site URL and the tokens arrive in the hash at the bare
app root. As a safety net, `components/InviteHashRedirect.tsx` forwards such a hash to
`/auth/callback` (via `lib/authRedirect.ts#forwardInviteHash`), so onboarding still completes when
that configuration is wrong.

It must stay mounted on **both** public entry points, because the app root is served two different
ways. On `/library`, `/settings` and every other page the proxy redirects to `/login` and the
fragment survives the 302, so `/login` sees the hash. On `/` with no session the proxy _rewrites_
to `/welcome`, so the URL never changes and `/login` never loads — without the component on the
marketing page, an invited user lands on a stranger's landing page with their one-time token
sitting unused in the address bar, and the failure is silent: no error, no failed request.

## Key files

- `lib/api.ts` — the single typed fetch client. All calls use the same-origin `/api` base. Types
  here mirror route-handler response shapes. `PROFILE_STATUS_KEY` is the shared SWR key for
  `/profile/status`, and `DIRECTIVE_KEY` is the shared key for the custom-instructions record and
  its `GET`/`PUT`/`DELETE /directive` plus `POST /directive/draft` calls.
- `app/providers.tsx` — client component wrapping `(main)` layout children with a global `SWRConfig` (`revalidateOnFocus: false`, `dedupingInterval: 30_000`). Prevents refetch thrash when switching browser tabs; per-page `useSWR` keys are unchanged.
  **Invalidating another page's key before navigating to it needs the three-argument `mutate`**: `mutate(key, undefined, { revalidate: true })`, not `mutate(key)`. SWR only fetches on `mutate` when a mounted component subscribes to that key, and the page you are about to push to is by definition not mounted yet — so the bare form finds no revalidator, returns the stale value, and leaves it in cache. The destination then mounts, reads that cached value, reports `isLoading: false`, and paints the previous data until its own refetch lands. Passing `undefined` as data clears the entry outright; `startRevalidate` still runs afterwards and drops the dedupe markers, so `dedupingInterval` is not what is at stake here. Verified against the real SWR module, since the page tests mock `swr` and only prove the call shape.
- `lib/bookLinks.ts` — pure function `bookLinks(book)` returning `{ label, href }[]` for Amazon, Bookshop.org, and WorldCat. Uses ISBN13 when present, falls back to title+author search query.
- `lib/authRedirect.ts` — pure `inviteCallbackRedirect(hash)`: returns the `/auth/callback` URL (hash preserved) when a URL hash carries Supabase invite/recovery tokens or an auth error, else `null`. `forwardInviteHash(loc)` applies it to a location. The redirect takes the location as an argument rather than reading `window` inline because jsdom's `window.location` is non-configurable and its `replace` is read-only, so an inline call cannot be asserted on. Used through `InviteHashRedirect` to rescue misdirected invite links (see Auth section).
- `lib/authCallback.ts` — pure `parseAuthCallbackHash(hash)`: classifies the callback hash as `error` (reused/expired link), `tokens` (implicit-grant `access_token`+`refresh_token`), or `none`. Used by `app/auth/callback` to consume the tokens itself (see Auth section for why the SSR client can't).
- `lib/tasteAccent.ts` — maps 4-letter archetype code to one of 16 curated HSL colors (warm for Immersive types, cool for Reflective); falls back to hash-derived color.
- `lib/useStickySort.ts` — `useStickySort(storageKey, fallback, allowed)`, a `useState` drop-in that persists a sort choice in `localStorage`. Built on `useSyncExternalStore` rather than `useState` + an effect: the server snapshot returns `fallback`, so the prerender and the hydrating render agree and React swaps the stored value in itself (reading storage during render is a hydration mismatch, and setting it from an effect trips `react-hooks/set-state-in-effect`). A stored value is only accepted if it is still in `allowed` — each caller's comparator is an exhaustive `switch` over its sort union, so a key left by a renamed option would fall through, return `undefined`, and throw inside `Array.prototype.sort`. Writes also land in a module-scoped map so the control keeps working where `setItem` throws (private browsing, disabled site data); the preference just doesn't outlive the session.

## ScreenSprite (movies & TV)

An opt-in section (spec §7, `docs/superpowers/specs/2026-09-22-screen-media-design.md` in the private
toolbox repo). User-facing
copy says ScreenSprite; code, routes and keys say `screen`.

- **Navigation.** `lib/nav.ts#sectionFor(pathname)` derives the section from the URL (`/screen`
  or `/screen/*`); it is never stored. `navRoutesFor(section)` picks `NAV_ROUTES` or
  `SCREEN_NAV_ROUTES` (For you, Library, Profile) for the rail and the bottom nav.
  `components/SectionSwitch.tsx` (Books | Screen) renders only while ScreenSprite is on, and the
  wordmark (`components/Wordmark.tsx`) reads ScreenSprite inside the section. At 390 px the
  account button drops to its icon and the logo narrows while the switch shows.
- **The gate.** `app/(main)/screen/layout.tsx` is a server layout (`metadata.title`
  `'ScreenSprite'`) wrapping `components/screen/ScreenGate.tsx`, which sends a reader without
  ScreenSprite to `/settings#screen`. Screen reads pass `handleScreenError`
  (`lib/screenCache.ts`) as SWR `onError`: a 403 re-reads the settings so the gate redirects
  without a reload. Screen routes are not behind `LibraryGate`.
- **Client.** `lib/api.ts#screenApi` throws `ApiRequestError(status, detail)`; show `message`,
  which is the route's `detail`. Keys: `SCREEN_SETTINGS_KEY`, `SCREEN_TITLES_KEY`,
  `SCREEN_RECS_KEY`, `SCREEN_ACTIVE_JOB_KEY`, `REVEAL_TITLES_KEY`, `BOOKS_ALL_KEY`.
- **Invalidation (§7.7).** `invalidateTitleEdits()` after any title edit, correction, removal or
  add (profile status goes dirty). `invalidateScreenState()` after turning ScreenSprite off or
  deleting the screen library (traits, archetype, reveal, status, every screen key, in the
  three-argument form). Neither blanks `SCREEN_SETTINGS_KEY`; callers write the fresh settings.
- **Images.** `components/screen/TitleTile.tsx` hotlinks posters with `next/image`
  `unoptimized`, so nothing is copied and `images.remotePatterns` stays limited to the book
  cover hosts. A missing or failed image falls back to a typographic tile, remembered per URL.
  Posters never appear on the marketing page.
- **Attribution (§7.9).** Every shown description carries `DescriptionSource` (Wikipedia names
  and links the article, CC BY-SA 4.0; TVmaze links back). Every `/screen` page ends with
  `ScreenCredits`. Recommendation cards and search results show no description.
- **Profile.** `components/profile/ProfileView.tsx` is the profile body; `/profile` and
  `/screen/profile` both render it. It passes a title evidence map to `TraitsSection` only while
  ScreenSprite is on; `TraitRow` and `lib/revealBeats.ts` put books first and let titles fill
  the remaining evidence slots, so a books-only reader sees no change. Only the closing stats
  differ by `section`: `/profile` shows the book rating distribution and genre breakdown
  (`/api/stats`, `/api/profile/subjects`); `/screen/profile` passes `section="screen"`, never
  requests those (it also passes `bookSubjects={false}` to `TasteHero`, which otherwise fetches the
  subjects for its accent seed), and renders `ScreenStats` instead — film/show and status counts, rating
  distribution, genre breakdown and repeat directors/creators, all derived client-side from the
  screen title list by the pure `lib/screenStats.ts`. Possible duplicates are skipped, and genres
  are grouped by display label (the Wikidata medium suffix stripped, hyphens folded) so Wikidata
  and TVmaze spellings share a bar. The mean is rounded half-to-even like the server's `round2`, so
  the two profiles never disagree on a tie. A failed title fetch shows a retry line rather than an
  empty section. Both sections draw their charts with `components/profile/StatSections.tsx`.
- **Watch date.** `titles.last_watched_on` is editable as "Date watched" in `TitleDetailModal`
  and `AddTitleModal`, shown for every status except `want` (`lib/screen.ts#hasWatchDate`).
  Like a book's date read it can be set or replaced but never cleared, so an emptied input sends
  nothing. The routes check it with `lib/server/titles.ts#isCalendarDate`, which owns the 422
  message the way `isValidRating` does. A Letterboxd re-import still replaces it with a later
  watch date. It drives the "Recently watched" sort and the profile's `watched_year`.
- **Library shelves.** `/screen/library` mirrors `/library`: one tab per `TitleStatus` (Watched,
  Watching, Want to watch, Dropped) in the same `library-shelves` strip, with counts, the active
  shelf in `?tab=` (default `watched`, so `?tab=want` is the watchlist's URL; phones label it
  "Watchlist"), and `useSearchParams` behind a `<Suspense>` boundary. There is no "All" shelf,
  as on books. Search (title, directors, creators), the Films/TV toggle and the sort apply within
  the open shelf; the sort is shared across shelves under `screen-library-sort`, and search and
  type stay transient. "Library care" counts `LOW` titles across every shelf and opens
  `CorrectTitleModal` on the first. An added title switches to its status's shelf. The poster
  grid stays; books use rows.
- **Reject picker.** `components/RejectReasonPicker.tsx` is shared by `/swipe` (book vocabulary)
  and `/screen` (`SCREEN_REJECT_REASONS`). An empty reason list is sent as a bare
  `{status: 'rejected'}` to the screen route, which refuses an empty list.
- **Recommendation card.** `TitleRecCard` shows at most three trait reasons
  (`MAX_TRAIT_REASONS`), rewards only and never a dismissed trait, as on the book `SwipeCard`;
  each chip is cut at a word boundary (`lib/truncate.ts`) with the full claim as its tooltip and
  accessible name. Title and book evidence chips both carry a media icon and a screen-reader
  label (`Film:`, `TV:`, `Book:`), so a film and the novel it adapts never read alike.
- **Adding titles.** `AddTitleModal` stays open after each add, like `AddBookModal`: the search
  clears, the Film/TV choice (held by the modal, since `CatalogSearch` unmounts while a pick is
  open) and the status carry over, a status line names the last title added, and Cancel becomes
  Done.
- **Custom instructions.** One directive record serves both sections. `/screen/profile` passes
  `section="screen"`: screen examples and placeholder, and the favorites under a "Book
  favorites" label, since only the book recommender reads `prefer_authors`/`prefer_subjects`.
  The eyebrow there reads "The viewer behind the ratings".

## Routes (`app/`)

- `/welcome` — the public marketing page, in the `(marketing)` route group. Served at `/` for
  signed-out visitors through the proxy rewrite, and directly reachable at `/welcome` (the only way
  to see it in local mode, where the proxy no-ops and `/` renders the dashboard). Its layout is
  chrome-free on purpose: no `NavBar`, `BottomNav`, `LibraryGate`, banners, `FeedbackLauncher` or
  `Providers`, because every one of those assumes a session. `metadata.alternates.canonical` is
  `'/'` so crawlers reaching `/welcome` attribute the page to the shared URL.
  `WaitlistForm` calls `fetch('/api/invite-requests')` directly rather than going through
  `lib/api.ts`, because that client attaches a Supabase token and would pull the Supabase browser
  client into a bundle whose entire audience is signed out. The hero is an explicitly illustrative shelf of three real books
  with example ratings, and states the bring-your-own-Anthropic-key requirement beside the
  waitlist form. The section right after it makes the real-books claim and carries
  `RecommendationExample`, a drawn recommendation card whose "Why for you" cites only the hero
  shelf's books at the ratings shown there; `ResolveArtifact` beside it explains catalog matching.
  The public header provides sign-in and a link to the import/enrichment/recommendation
  walkthrough. The two invite forms retain the same endpoint and honeypot behavior.
  The Library screenshot (`public/marketing/library-2026-12.png`) shows the Library, captured at
  **2x** from a 1200x800 desktop viewport (a 2400x1600 asset) only after every cover image has
  loaded. Its `next/image` dimensions match the asset and the figure is capped at 1000px. It is
  taken in local mode against the demo library in `scripts/demo-library.sql`, whose top-rated books
  match the hero shelf: no real account data and no paid Claude calls. A recapture gets a new file
  name, because image optimizer caches key on the URL and keep serving the old picture otherwise. The profile example is drawn, not screenshotted:
  `ProfileExample` is a static server component on the shared palette tokens, so it is in the
  prerendered HTML, cannot take a reader's accent hue, and shows short trait chips that never
  truncate. Its archetype and tagline are copied from `lib/server/archetype.ts`; keep them in
  step if that table changes. Captions identify every example.
  **Never write `text-base` on this page** — `base` is a registered color token, so Tailwind
  resolves `text-base` to `color: var(--bg)` and paints the copy in the background (see
  `docs/conventions.md`).
- `/` — reading-first Home: recommendation action, an actual to-read shelf preview, `CurrentReads` with finish/review, a compact reader-type link, and `YearCard compact`. The full `TasteHero` stays on Profile. Home reads the same shelf keys and 500-book limits as Library. Recommendations remain disabled until a current profile status is known; loading/errors and absent/stale profiles are explicit.
  The CTA **must check `served` before pushing to `/swipe`**: a run can finish 200 without persisting a row (empty retrieval pool, or a rerank whose every citation was dropped), and `GET /recommendations` serves the latest run that HAS rows — so navigating on a zero-served run shows the previous, fully-swiped batch and tells the reader they have seen everything (issue #64). A zero-served run surfaces `note` as a toast and stays put. `runRecommend` holds up its end by returning `run_id: null` rather than minting a run id nothing was written under.
  **Find my next books** first checks the to-read shelf: with `NEXT_READ_PROMPT_MIN` (10) or more saved and the prompt not turned off (`GET /settings/next-read`; a setting that has not loaded counts as on), it opens `NextReadPromptModal` instead of running. "Pick from my to-read shelf" goes to `/next-read`, "Find new books anyway" runs as before, and "Don't ask again" (either choice) saves `{prompt: false}` without blocking the choice. Settings' `NextReadSettingsCard` (`/settings#to-read`) turns it back on. The swipe deck's reroll does not ask: it replaces a batch the reader already chose to run. A "Pick from my to-read shelf" link sits beside "Explore a mood" once two books are saved.
- `/next-read` — "Pick my next read": `POST /next-read` once on mount (a ref guards React's dev double-mount, since each run is a paid Claude call), then the top three shelf books with a reason each. "Start reading" moves a pick to Currently reading; "Pick again" reruns. Ephemeral. Also linked from the To read tab's "Pick my next read".
- `/swipe` — rec swiping. `already_read` first asks for an optional rating and review
  (`AlreadyReadModal`); only "Mark as read" records the verdict and shelves the book, so Cancel
  changes nothing. Targeted feedback prompts (`useFeedbackPrompt`) open at most once per browser
  session, never over another dialog, and `post-setup` is deferred to a later session.
- `/discover` — natural-language discovery ("find me a book like X"). A search box posts
  `POST /discover`; renders the interpretation echo ("Looking for: …"), a ranked list of real
  catalog matches with a per-result rationale, and "Add to to-read" per result (routes through
  the existing `POST /books`). **Ephemeral** — results are not persisted and never touch the
  recommendations feed / swipe deck. Reachable from a NavBar "Discover" link, a home-page CTA, and
  the mobile `BottomNav` (`primary: true` in `NAV_ROUTES`). Suggested prompts fill the input;
  the reader still submits Search. Results use the same divided list rhythm as Library.
- `/year` — the reader's year in books: a full-screen layer over the app (`components/year/`), linked from Home by `YearBanner` in December and January only. `GET /api/year` returns the facts, `lib/yearBeats.ts` turns them into steps and sentences, and `lib/yearShelf.ts` places the books; all three are pure enough to test without rendering, so put wording and layout rules there and not in the components. A step whose facts are missing is dropped. The SWR key includes the visit, so an older answer never shows first and then changes mid-story. Browser-only state: `shelfsprite:year-opened:<year>` and `shelfsprite:book-of-the-year:<year>`. The final card is drawn on a canvas and uses no remote images, because cover hosts send no CORS headers.
- `/to-read` — legacy redirect to `/library?tab=to-read`; it has no independent page UI.
- `/library` — Read includes unrated books directly in its list, not only via the review queue; click a row to re-rate/review; each tab's sort dropdown is sticky per tab via `useStickySort` under `shelfsprite:library-sort:<tab>` (issue #63), so the hardcoded default only applies to a browser that has never chosen one — search text and the star-band filter stay transient by design; "N books waiting on a rating" button steps through unrated read books; **+ Add book** button opens `AddBookModal`; **Paste a list** opens `PasteImport` in a `Modal` (no cold-start meter there, since the page does not load the library's ratings for it) and switches to the Read tab after an add; "N books need a match check" button (shown whenever any book across all four shelves has `confidence_label === 'LOW'`) steps through `EnrichmentCorrectionModal`.
- `/profile` — `TasteHero` archetype card at top; taste traits as compact, independently expandable rows (`components/profile/TraitsSection.tsx`, `components/profile/TraitRow.tsx`): a collapsed row shows polarity, a two-line claim, confidence, any non-`proposed` status, the reduced-weight marker and rejected dimming; the expanded panel holds evidence (`e.g.` / `unlike`), Confirm / Not me / Apply less, and **Reword**, which opens the inline editor (a row cannot collapse while editing). `?trait=<id>` opens and scrolls to that trait once traits load, resetting the Loves/Avoids filter to All when it would hide it; it is read with `useSearchParams` inside a `<Suspense>` boundary (required for the production build) because Next's router navigates with `history.pushState`, so a `#hash` would not react to client navigation. Then the `CustomInstructions` editor, rating distribution, genre breakdown (book stats; `/screen/profile` shows screen stats instead — see the ScreenSprite Profile note). Also carries the **mobile escape-hatch row** (`sm:hidden`, top-right): links to `/settings` and — gated on `me?.is_admin` — `/admin`. Both routes are unreachable on a phone otherwise, since the `NavBar` link row is `hidden sm:flex` and the `BottomNav` is capped at 5 items (issue #80).
- `/setup` — CSV import wizard plus a no-CSV "add books manually" branch (`ManualStep`). Now a thin wrapper around `components/SetupWizard.tsx`. `UploadStep` also links a downloadable blank template (`public/shelfsprite-template.csv`, headers = the `canonical` import format) for testers with no Goodreads/StoryGraph export — fills through the same upload/`detect_format` path, no separate code path.
  `UploadStep` is the reader's first choice. It names Goodreads and The StoryGraph side by side,
  each with where its export lives (My Books › Import/Export; Manage Account › Export, the paths
  this page already gave), because both formats are detected by `import-csv.ts#detectFormat`.
  Below it, "No export? Start another way" offers three starts, each opening `ManualStep` in a
  `ManualMode`: `quick` (the quick-rate grid), `paste` (a pasted list) and `list` (search and add
  by hand). Both bulk flows return to the `list` view with their books appended, so the reader
  can mix them, and that view shows `ColdStartMeter` once it holds a book.
- `/settings` — API key management, **Claude usage this month** panel, + Danger Zone.
  The usage panel (`getUsage` / `USAGE_KEY` SWR call) shows month-to-date spend vs. the
  soft cap as a progress bar, a per-operation cost breakdown (`by_operation`), an
  "Approaching cap" badge when `usage.warn` is true, and a footnote clarifying it's a
  soft cap for visibility only — recommendations and profiling never stop running.
- `/admin` — admin console, tabs `users` / `requests` / `usage` / `feedback` / `system`. Only reachable by users in the `ADMIN_EMAILS` allowlist; in local mode all users can access it. The `requests` tab (`components/admin/InviteRequestsTab.tsx`) triages the waitlist: filter by status, then approve (sends the real invite and stamps the row) or decline. It is deliberately unpaginated and carries no count badge on the tab button — volume is expected to be small and no other admin tab has one.
- `/auth/confirm` — public landing page for token-hash email links (`?token_hash=…&type=invite|recovery`). It never verifies on GET, so a mail scanner opening the link cannot spend the single-use token; its button posts to `/auth/confirm/verify` (a route handler, not under `app/api`), which calls `verifyOtp`, writes the session cookies onto a 303 redirect and sends the browser to `/auth/callback`. A spent or malformed link goes to `/auth/confirm?error=invalid`. Pure parsing lives in `lib/authConfirm.ts`.
- `/auth/callback` — public (middleware's `PUBLIC_PREFIXES` includes `/auth`) landing page for Supabase invite links. Client-only: parses the session tokens Supabase puts in the URL hash (`lib/authCallback.ts`) and establishes the session via `supabase.auth.setSession(...)`, then prompts the invited user (no password yet) to set one before hard-reloading into `/`. **It must call `setSession` itself and cannot rely on the client auto-detecting the hash:** `@supabase/ssr` hardcodes `flowType: 'pkce'`, and invite/recovery links use the implicit grant (tokens in the hash), which auth-js refuses to auto-consume under PKCE (`_getSessionFromURL` throws "Not a valid PKCE flow url"). `setSession` ignores `flowType` and persists to the same cookie storage so middleware sees the session. `/login` forwards any invite/recovery hash here as a fallback (see Auth section).

`(main)/layout.tsx` mounts `NavBar` + `ReprofileBanner` + `UsageWarningBanner` + `BottomNav` around all application pages and wraps `children` in **`LibraryGate`**. The root `app/layout.tsx` `<body>` carries `suppressHydrationWarning` (browser extensions mutate `<body>` pre-hydration — silences benign attribute mismatches only).

## Shared page design

The Ember & Ivory palette now lives at `:root` in `app/globals.css`, including both hex values
and RGB channels. Public entry pages, setup, app pages, and portaled dialogs share it.
`PageHeading` supplies the editorial title, introductory copy, and divider on Discover,
Profile, Settings, Admin, and the active recommendation deck. Settings uses two columns from
1200px and a single column below; Admin tabs scroll within their own strip on narrow screens.
`EntryFrame` gives login and invite acceptance a shared branded layout without authenticated
navigation. Auth token consumption and full-document navigation remain unchanged.

## Components

- **`LibraryGate`** — gates `/`, `/swipe`, `/library` behind having a library. Renders `SetupWizard` inline when `stats.total === 0`, otherwise the page. Decision is **latched** on first stats load so ingesting books mid-wizard doesn't swap it out. `/profile`, `/to-read`, `/settings` are never gated — `/settings` must stay reachable to add the Anthropic key before profiling.
- **`SetupWizard`** — the onboarding flow. Takes optional `onComplete` so it can be used both at `/setup` and inline by the gate. First step is always `ApiKeyStep` (auto-advances if key already configured). CSV path (ingest + enrich) is required two-step — no "skip enrichment". Manual path (`ManualStep`) skips enrich: manual adds already carry catalog metadata. That holds for the paste and quick-rate starts too, because they add through the same manual-add path (`lib/server/addBook.ts`).
- **`TasteHero`** — archetype-first profile card (profile page only, NOT on home page). Render states: (1) loading skeleton, (2) no-profile CTA, (3) no-archetype CTA, (4) full archetype display (code badge + subtitle + name + tagline + trait chips + axis bars). Axis bars: `axis-name | bar | winning-letter + winning-label [why]` — left-aligned. Trait chips expand on click (truncated at 60 chars). Footer: Re-derive (ghost) + Share buttons; stale warning when `is_stale`.
- **`ArchetypeShareModal`** — canvas share image using archetype color.
- **`ArchetypeExplainerModal`** — static inline component in `TasteHero.tsx` (not a separate file). Explains the 4 axes. Opened via "What is this?" link.
- **`BookEditModal`** — re-rate + review; diff-based save; optional `queuePosition`/`onFinishQueue` for step-through review queue; opt-in `allowRemove` shows two-step "Remove" → `DELETE /books/{id}` (passed only by Library row editor).
- **`BookDetailModal`** — read-only detail view for a To-Read book: cover, description, "find it" links via `lib/bookLinks.ts`, shelf actions, and a "Find similar reads" button opening `SimilarBooksModal`. Used by `ToReadTab`. When the book carries no description it asks `GET /books/{id}/description` once per book and shows "Looking for a description…" meanwhile; unrated to-read books are excluded from every background enrichment run, so this is the only thing that ever fills them in. A miss is not an error — it just leaves the empty-state copy. The fetched value is stored with the id it was fetched for so switching books derives a fresh pending state rather than resetting it inside the effect (a synchronous `setState` in an effect is a lint error here).
- **`SimilarBooksModal`** — opened from `BookDetailModal`'s "Find similar reads" button.
  Fetches `POST /books/{id}/similar` on open and renders an **ephemeral** ranked list
  (rationale per result). Results are not persisted; "Add to to-read" routes through the
  existing `POST /books` add path. Does not touch the main recommendations feed / swipe deck.
- **`AddBookModal`** — manual add: debounced `/catalog/search` → pick a real result → optional shelf + star rating + review text → `POST /books`. Used by Library page and setup wizard manual branch. It, `/discover`, and `SimilarBooksModal` must all forward the picked result's `description` to `POST /books` alongside cover/subjects/catalog ids: nothing backfills a description for an unrated to-read book later.
- **Onboarding bulk adds (`components/onboarding/`)** — the faster starts for a reader with no
  export. Both flows match through `POST /books/match` in batches of ten
  (`lib/matchBatches.ts#matchInBatches`: a `pending` line goes back to the front of the queue, a
  batch that settles nothing or a failed request marks its lines unmatched, so the loop always
  ends) and both land on **`BulkReview`**, the one review screen. Each row shows cover, title,
  author and year, an optional half-star `StarRating`, **Not this book** (the match's
  alternatives plus a fresh `CatalogInlineSearch`, which is the add-a-book modal's debounced
  `/catalog/search`) and a remove button; unmatched lines can be searched by hand or dropped.
  A book flagged `in_library`, or the same work as an earlier row (`dedup.sameWork`, imported
  client-side since `dedup.ts` has no dependencies), is badged and never sent. Confirming sends
  the rest to `POST /books/bulk` with the same fields `AddBookModal` sends (`addRequestFor`),
  shelf `read`, and reports the server's `duplicates` and `errors` in a toast.
  - **`PasteImport`** — textarea, parsed in the browser with `lib/server/pasteList.ts` (pure)
    so the title count updates as the reader pastes, then a progress bar while matching. After
    matching, `authorEchoes` drops Kindle's bare author lines ("Weir, Andy" under _Project Hail
    Mary_) that came back unmatched; they are counted with the skipped page noise in a note.
  - **`QuickRate`** — pick two or three genres, then rate a grid of up to 40 titles from the
    static `lib/quickRatePicks.ts` (eight genres of twenty widely read title and author pairs,
    interleaved by `quickRatePicks`). Pairs are resolved in `strict` mode and tiles appear as
    batches land; a pair that does not resolve, or resolves to a book already shelved, is not
    shown. No Claude call is involved. Rated tiles go to `BulkReview`.
  - **`ColdStartMeter`** — two progress bars toward `lib/server/coldStart.ts`'s threshold
    (12 rated, 8 loved at 4 stars or more), counting the ratings it is given. Shown on the grid,
    on the review screen in setup, and in `ManualStep`'s list.
- **`EnrichmentCorrectionModal`** — Wave 3c "fix match" queue: reuses `AddBookModal`'s debounced `/catalog/search` pick pattern (title/author/cover/subjects/description only — no shelf/rating/review) to re-point a mis-resolved book's enrichment via `PATCH /books/{id}/enrichment`. Supports the same `queuePosition`/`onFinishQueue` step-through convention as `BookEditModal`'s review queue. Orchestrated at the `/library` page level (not per-tab) because a LOW-confidence book can be on any shelf.
- **`ReprofileBanner`** — app-wide; shows only when `/profile/status` reports `dirty`, runs `/profile/update`.
- **`UsageWarningBanner`** — app-wide, mounted in `(main)/layout.tsx` above the page content. Reads `GET /settings/usage` (`getUsage` / `USAGE_KEY`); renders nothing until `usage.warn` is true. Shows spend-vs-cap copy + a "Details" link to `/settings` and a **Dismiss** button (local `useState`, no persistence — reappears on next page load while `warn` stays true). Purely informational; never blocks any action.
- **`NavBar`** — a 220px rail at 1024px and wider; below that, logo + Account header. Settings, conditional Admin, Help & feedback, and sign-out live in the rail or Account dialog. Sign-out retains the full document load. Feedback replaces the Account dialog rather than nesting focus traps.
- **`BottomNav`** — opaque fixed mobile/tablet navigation below 1024px, with safe-area padding and five primary destinations. The application content reserves bottom space so the last control can scroll above it.
- **`CurrentReads`** — Home’s first two current reads, with an explicit link to the full shelf. Finish uses the existing shelf API, merges the returned date/rating summary into the review book, and refreshes shelf/stats/profile/goals caches. Review modal lifetime is independent of the list becoming empty.
- **`BookCover`** — shared Home/Library cover with an icon fallback for absent or failed image URLs. Existing logo and reader sprites are reused unchanged.
- **Library toolbar** — search and sticky sort remain scoped to the active shelf. Read includes unrated books in its list; rating-band and favorites filters plus the unrated review queue live under Filters. Match correction remains at page level under Library care. Shelf tabs scroll horizontally within their own strip on phones, with no document overflow; titles wrap and numeric half ratings sit beneath author on phones.
- **Application palette** — `.app-shell` scopes Ember & Ivory’s refined warm colors; the shell/layout follows Ink & Paper. Static color tokens carry matching hex and RGB channel variables, and Tailwind uses channel variables for opacity modifiers. Keep both representations synchronized when editing tokens. Reader accent variables remain local to identity components. See [implementation notes](design-concepts/home-library/implementation.md).
- **`SwipeCard`** — `useReducedMotion()` disables rotation/spring.
- **`CustomInstructions`** (`components/CustomInstructions.tsx`) — the custom-instructions editor mounted on `/profile`. A `Textarea` bound to the directive `nl_text` (source of truth), derived constraint `Badge` chips, Save (`putDirective`) and Clear (`deleteDirective`) actions, all keyed on `DIRECTIVE_KEY`. A "Help me write this" button opens `DirectiveChat`; applying a draft seeds the local textarea + constraint state (nothing is saved until Save). The textarea works standalone with zero chat use.
- **`DirectiveChat`** (`components/DirectiveChat.tsx`) — bounded elicitation drawer (a `Modal`). One stateless turn: the reader types prose, `draftDirective` (`POST /directive/draft`) returns a `{proposed_text, constraints, conflicts, assistant_message}` proposal, conflicts render in a warning box, and "Use this" calls `onApply(proposedText, constraints)` back into `CustomInstructions`. No persisted transcript; the draft is ephemeral until the parent saves.
- **`RevealSequence`** (`components/reveal/`) — the nine-beat "Wrapped" profile reveal (`revealFrame.tsx` full-screen shell + progress dots, `TraitBeats.tsx` reward/aversion cards, `RevealSequence.tsx` orchestrator). Beats are built by the pure `lib/revealBeats.ts#buildBeats` (jest-tested) from `stats` + `traits` + `archetype` + `profile_highlights` + `books` + `directive`; thin libraries (< 8 loved / < 12 rated) compress to cold-open → numbers → up to 2 reward traits → finale → directive → handoff. A terminal `directive` beat surfaces the reader's standing custom instructions (or a CTA to add them) just before the handoff — the directive fetch (`DIRECTIVE_KEY` / `getDirective`) is intentionally NOT in the `ready` gate since a reader may have none. Trait verdicts (confirm/reject/edit) reuse the existing `PATCH /profile/traits/{id}` contract (`setTraitVerdict` / `api.updateTrait`) — no new data model. Entry points: a "Replay my reveal" link on `/profile` (once traits exist) and the `SetupWizard` "done" beat ("Show me what you found") for newly profiled users. `useReducedMotion()` drops the staggered fade.

**Both `BookEditModal` and `AddBookModal`** enforce the review-requires-rating invariant client-side (save/add disabled + amber hint when review text entered with 0 rating). Both use `components/ui/Modal` (focus trap + Escape + `role="dialog"`) and call `useToast()` for feedback.

Re-profiling is **never automatic** in the UI: editing a book marks the profile dirty, the banner appears, and the user chooses when to spend the Claude call.

**Shelf-tab empty states are rendered inline, never as an early return.** Each `/library` tab (`ToReadTab`, `CurrentlyReadingTab`, `DnfTab`) renders its review/detail modals at the bottom of its tree, and its own actions optimistically remove the acted-on book from the list. An `if (books.length === 0) return …` above those modals therefore unmounts them in the same commit that opens one — which broke "Mark finished" → review modal for the last book on a shelf, and only for the last book. Keep the empty state inside the returned tree.

## UI primitives (`components/ui/`)

`Button` (variants + loading), `Card`, `Badge`, `Input`, `Textarea`, `Field` (render-prop: wires `htmlFor`/`aria-describedby`/`aria-invalid` automatically), `Spinner`, `StarRating` (keyboard-accessible radiogroup), `Modal` (focus trap + Escape-to-close + `role="dialog"` + focus restore on unmount), `ToastProvider` + `useToast()` hook (success/error/info; `role="alert"` for errors; auto-dismiss 4.5s; mounted in `(main)/layout.tsx`).

## Design system

CSS variables in `globals.css`: `--bg #161412`, `--accent #FF5C3A` (persimmon), `--user-accent` per-user at runtime. Mirrored into the `@theme inline` block at the top of `globals.css` as token classes (`bg-base`, `text-accent`, etc.). Fonts: Bricolage Grotesque (display), Inter (body), JetBrains Mono (data labels) loaded via `next/font/google`.

## Mobile / tablet

- **`BottomNav`** (`components/BottomNav.tsx`) — fixed bottom nav (`sm:hidden`). `(main)/layout.tsx` bumps bottom padding to `pb-24 sm:pb-16`.
- Stats strip: `grid-cols-2 sm:grid-cols-4`; `divide-x`/`-mx-1` confined to `sm:`.
- Swipe card stack: `h-[440px] sm:h-[560px]`.
- Library search input: `min-w-0` (was `min-w-40`) so it shrinks on narrow screens.
- Library tab bar: five tabs never fit one phone row, so the bar is `flex-wrap` and each tab is
  `grow basis-[calc(33.333%_-_0.25rem)] sm:basis-0`. That basis makes the phone break deterministic
  (exactly three per row, then two) instead of wherever the labels land; `sm:basis-0` restores the
  single row. Labels are `short` below `md` (`Reading`, `DNF`) and full from `md` up, via two spans
  where only one is displayed — so only one name reaches the a11y tree. Do not drop `flex-wrap` or
  the basis: a plain `flex-1` row cannot shrink past min-content and pushed Rejected off-screen,
  scrolling the whole page sideways. Tab height is 44px on touch, 36px (`sm:py-2`) on desktop.
- Read tab star filter row: `flex-wrap` — five star chips are wider than a 320px viewport.
- Genre breakdown labels: `w-24 sm:w-40`; genre filter row: `flex-wrap`.
- SetupWizard: drop zone padding `p-6 sm:p-10`; outer wrapper `py-6 sm:py-12`.

## Installable app (PWA)

ShelfSprite installs from Chrome ("Add to Home screen" / "Install app") as a standalone app.

- **Manifest:** `app/manifest.ts`, served at `/manifest.webmanifest`. Icons live in
  `public/icons/` (192 and 512, `any` and `maskable`) and are regenerated from `app/icon.svg`
  with `node scripts/generate-pwa-icons.mjs`. Theme and background are the `--bg` token.
- **Service worker:** `public/sw.js`, registered by `components/ServiceWorkerRegistrar.tsx` in
  production builds only, as `/sw.js?v=<build id>`. `NEXT_PUBLIC_SW_BUILD_ID` comes from
  `next.config.mjs` (the deploy's commit SHA), so every deploy installs a fresh worker that deletes
  the previous deploy's caches. `next.config.mjs` serves `/sw.js` with `no-store`.
- **What it caches:** only content-hashed `/_next/static/*` output (cache-first) and the
  self-contained `public/offline.html` plus the icons (precached). Page HTML, RSC payloads,
  `/api/*`, `/auth/*`, `/_next/image`, non-GET requests, requests with an `Authorization` header,
  and all cross-origin requests (Supabase included) bypass the worker entirely, so signed-in data
  never reaches Cache Storage. A navigation that fails at the network shows `offline.html`; a
  server error is passed through as-is. Every Cache Storage call is best-effort: if a cache
  can't be opened, read or written (a full disk throws `QuotaExceededError`), the request goes to
  the network as if the worker weren't there, and a failed precache still lets the worker install
  so activation can clear old caches. `lib/__tests__/serviceWorker.test.ts` pins these rules.
- **Proxy:** `proxy.ts` excludes `manifest.webmanifest`, `sw.js` and `offline.html` from the
  page gate. Chrome fetches the manifest without cookies, so gating it would redirect to `/login`
  and silently make the app uninstallable.
- **Kill switch:** the comment at the top of `public/sw.js` has a self-unregistering body to
  deploy if the worker ever misbehaves.

## Accessibility

Modals trap focus + Escape + restore. `useReducedMotion()` in SwipeCard. `motion-safe:animate-pulse/spin` on skeletons/spinners. `aria-live` regions via toast roles. All cover `<img>` have `alt`. Focus-visible rings on all interactive elements. No `window.confirm` anywhere (ToReadTab uses inline two-step confirm).
