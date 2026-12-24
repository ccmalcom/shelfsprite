# Architecture — ShelfSprite

## Runtime shape

ShelfSprite is one TypeScript/Next.js application rooted at the repository root, deployed on Vercel. Browser code
uses the typed client in `lib/api.ts`, which sends same-origin requests to `/api` route
handlers under `app/api/`. Those handlers call the application modules in
`lib/server/`; there is no separate backend service or worker process.

Supabase supplies authentication and the Postgres database. `lib/server/auth.ts` verifies
Supabase bearer tokens and derives the tenant key from the JWT subject. `lib/server/http.ts` wraps
API handlers with authentication, admin checks, error mapping, request logging, and optional
timing headers. Page session middleware lives in `proxy.ts` and excludes `/api`, because
API routes enforce their own authentication. It rewrites an unauthenticated `/` to the public
marketing page at `/welcome` and redirects every other unauthenticated page to `/login`; see
`docs/frontend.md` for why that one is a rewrite rather than a redirect.

`lib/server/db.ts#getDb` creates the drizzle/postgres-js client, and
`lib/server/schema.ts` declares the checked-in database shape. Connections use
`prepare: false` for the Supabase transaction-mode pooler. Schema changes are generated and
applied with drizzle-kit from `drizzle/`.

## Server module map

### API, identity, and persistence

- `db.ts` / `schema.ts` — database client and drizzle tables, indexes, constraints, and inferred
  row types.
- `authMode.ts` — the single, fail-closed decision on whether auth is on (`resolveAuthMode`,
  `AuthConfigError`). Dependency-free because page middleware imports it.
- `auth.ts` — Supabase ES256 JWT verification, local single-user mode, and admin-email
  classification (`verifyRequestUser`, `isAdminEmail`).
- `http.ts`, `errors.ts`, `log.ts` — the `withApi` route wrapper, stable API errors, request IDs,
  structured request logs, and `Server-Timing` support.
- `ratelimit.ts` — Postgres fixed-window limits used by catalog, enrichment, recommendation,
  discovery, and other protected routes (`checkRateLimit`, `RATE_LIMITS`).
- `config.ts`, `settings.ts`, `crypto.ts` — application configuration, per-user settings, and
  AES-256-GCM encryption/decryption of stored user secrets under `ENCRYPTION_KEY`.
- `rotateEncryptionKey.ts` — re-encrypts every stored Anthropic key from an old `ENCRYPTION_KEY`
  to a new one (`rotateEncryptionKey`); a dry run unless applied, safe to rerun, and it reports
  counts and row ids only. Driven by `scripts/rotate-encryption-key.ts`; runbook in
  `docs/hosting.md`.
- `claude.ts`, `anthropic.ts`, `claudeErrors.ts` — per-user Anthropic key resolution, injectable
  Claude clients/tool-input extraction, usage-cost recording through `trackedCreate`, and shared
  user-facing failures. Every call that must end in one named tool goes through
  `trackedToolCall`: it sends the call site's forced `tool_choice` unchanged to models that
  accept one, and rewrites the request for models that reject it (Sonnet 5.5, Opus 5.5,
  Fable 5.1) to `tool_choice: auto` plus a system line naming the tool (and
  `thinking: between_tools` on Sonnet 5.5), retrying once and then answering 502 if the tool is
  still skipped. Call sites keep writing the forced choice; do not call `trackedCreate` directly
  for a tool call, or switching a model to Sonnet 5.5 turns that call into a 400.
- `models.ts` — per-operation Claude model selection (`modelFor`). Each operation reads its own
  `MYLIBRARY_MODEL_<OP>` override at call time and otherwise keeps its historical model; the
  global `MYLIBRARY_MODEL` reaches only profile and rerank. `acceptsForcedToolChoice` is an
  allowlist: a model id missing from it takes the `auto` path, which works on every model.
- `serialize.ts` and `rating.ts` — stable response/prompt serialization and the dependency-free
  half-star domain rules. These are behavior modules, not generic formatting conveniences.
- `feedbackStatus.ts` — dependency-free feedback triage vocabulary shared by route handlers and
  client components.
- `github.ts` — outbound GitHub issue calls, webhook-signature verification, and all `GITHUB_*`
  environment reads.
- `adminFeedback.ts` — the admin feedback wire shape and email lookup shared by all three admin
  feedback routes.

### Import, library, and export

- `import-csv.ts` — CSV parsing, format detection, field normalization, canonical output, and
  preview construction (`parseImport`, `buildImportPreview`, `stringifyCanonical`).
- `import-upload.ts` — in-memory upload validation, strict decoding, and the 10 MiB upload bound
  (`readCsvUpload`, `MAX_IMPORT_BYTES`).
- `import-books.ts#importRows` — user-scoped insert/update matching by external ID, ISBN, or
  normalized title/author. Its update allowlist excludes `appRating`, `appReview`, and
  `feedbackUpdatedAt`, so an import does not clobber in-app feedback.
- `books.ts` — book and enrichment response shaping (`bookOut`, `bookSummary`) plus the canonical
  shelf vocabulary. Book mutations themselves live in the corresponding `app/api/books/**`
  route handlers and are scoped by `userId`.
- `addBook.ts` — the one manual-add path: `AddBookSchema`, `validateAddBook` (the 422 messages
  and their order), `libraryWorks` + `hasSameWork` (the same-work duplicate walk, scoped to the
  user) and `insertManualBook` (the book row plus the `MANUAL` / `manual_add` enrichment row
  when catalog fields are present). `POST /api/books` and `POST /api/books/bulk` both use it;
  do not write a second insert. `addBooks` runs the bulk form: the library is read once, each
  entry is validated and inserted exactly as a single add (one transaction per book), a
  duplicate of the library or of an earlier entry is reported in `duplicates` rather than
  raised, and a bad entry is reported in `errors` against its index.
- `pasteList.ts` — dependency-free parsing of a pasted list of titles (`parsePastedList`, capped
  at `PASTE_MAX_ITEMS` = 200): bullets, numbering and checkboxes stripped; "Title by Author",
  "Title - Author" and an Audible-style "By: Author" line understood; Kindle, Audible and Libby
  page noise (buttons, dates, prices, durations, progress, ratings, formats) skipped; exact
  repeats dropped. `authorEchoes` finds unmatched bare-name lines that repeat the author of the
  title above them. The browser imports it, so keep it free of imports.
- `bulkMatch.ts` — onboarding's bulk catalog matching (`matchItems`). Every item goes through
  `catalog.searchBooks` and its ranking. `best` mode (a pasted list) takes the hit that is
  strongly the named book (`recAssemble.titleSeedMatch`) or else the first hit at or above
  `MATCH_FLOOR` on `searchScore`, plus the other hits as alternatives. `strict` mode (the
  quick-rate picks) accepts only `titleSeedMatch`. Each returned hit carries `in_library`
  against the caller's library. At most `MATCH_CONCURRENCY` (3) lookups run at once, and none
  starts after `MATCH_BUDGET_MS` (20 s); an item not started is returned `pending` for the client
  to resend. A lookup that throws is `unmatched`, never retried in a loop. `catalogHitOut` is the
  hit shape shared with `GET /api/catalog/search`.
- `export.ts` — user-scoped CSV and JSON backup generation (`buildExport`, `exportJsonText`).
- `goals.ts` — reading-goal vocabulary, counting rules and the year card's statistics
  (`countForGoal`, `yearStats`, `loadReadRows`). Progress is always recounted from persisted rows;
  there is no stored counter.
- `yearReview.ts`, `yearGenre.ts`, `yearPages.ts` — the year page's facts, one genre per book from its
  catalog subjects, and page counts looked up for books stored without one (never written back)
- `localDate.ts` — accepts the browser's calendar date when it is within a day of UTC
- `purge.ts` — transactional row-deletion primitives for profile, library, and account resets.
  It deletes enrichments before books for foreign-key safety.
- `recs.ts` — recommendation response shaping, the rejection-reason vocabulary, and creation or
  matching of library books from accepted recommendations.

Onboarding routes: `POST /api/books/match` takes up to `MATCH_BATCH_MAX` (25) `{title, author}`
items and a `mode`, answers one `matched` / `unmatched` / `pending` result per item in order, and
writes nothing. It has its own per-user `RATE_LIMITS.bookMatch` bucket (40 a minute, the normal
`{"detail": …}` 429 shape) and exports the literal `maxDuration = 60`, which leaves 40 s of
headroom over the 20 s lookup budget. `POST /api/books/bulk` takes up to 200 books and answers
`{added, duplicates, errors}` from `addBooks`. Neither is a Goodreads path: titles come from the
reader and records from the catalog search, and the quick-rate titles are the static list in
`lib/quickRatePicks.ts`, never generated.

### ScreenSprite (movies & TV)

User-facing name ScreenSprite; code, routes and tables say `screen`. Opt-in per user
(`user_settings.screen_enabled`); its design spec is in the private toolbox repo
(`docs/superpowers/specs/2026-09-22-screen-media-design.md`).

- `screenSettings.ts` — the opt-in flag (`isScreenEnabled`, `requireScreenEnabled`,
  `setScreenEnabled`). Toggling stamps `screen_toggled_at` and sets a profile rebuild reason.
- `screenOptOut.ts` — turning ScreenSprite off (`previewScreenOptOut`, `disableScreen`): in one
  transaction it deletes every trait citing a title, clears the archetype, sets a rebuild reason
  and stamps `screen_toggled_at`. Titles are kept, so turning it back on restores the library.
- `screenProfile.ts` — unified-profile plumbing: whether the screen prompt variant runs
  (`screenVariantActive`), `titlesChangedSince`, and `assertScreenToggleUnchanged`, which makes an
  opt-in or opt-out supersede an in-flight profile, archetype or reveal run.
- `screenTiers.ts` — SCREEN DATA for the unified profile, the twin of `profileTiers.ts` with
  separate tiers per medium (`buildScreenTiers`, `SCREEN_TITLE_CAP`).
- `screenProfilePrompts.ts` — the screen variant of the profile build and revise prompts. These
  are deliberate copies; the book prompts are pinned byte-for-byte by a golden test and must not
  be edited to serve screen.
- `titles.ts` — title row types, effective rating/review (`app_* ?? letterboxd_*`; null means
  unrated, there is no 0 sentinel in storage), profile eligibility, `titleOut`, and
  `normalizeTitleKey` (Unicode-safe; not `dedup.normalizeTitle`).
- `letterboxd.ts` — the Letterboxd ZIP reader: declared sizes checked before inflating, allowlisted
  root entries only, diary/review rows joined to films by exact (Name, Year) because their URIs
  point at entries, and only the `Favorite Films` column of `profile.csv`.
- `importTitles.ts` — ownership-allowlisted upsert (`LETTERBOXD_OWNED_FIELDS`); a first import
  enables screen in the same transaction.
- `screenPurge.ts` — screen row deletion used by the profile, account and screen-library purges.
- `screenCatalog.ts` — screen catalog transport: per-host throttles (Wikidata Action API, WDQS,
  Wikipedia REST 250 ms; TVmaze 550 ms), `catalog_cache` under `screen:*` sources, `Retry-After`
  capped at 10 s, a `Deadline` threaded into every request, and a three-way `CatalogResult`
  (`ok` / `empty` / `retryable`). Also the endpoint clients, Wikidata entity helpers, and
  `pruneScreenCache` (90 days, newest 50,000 rows), which the janitor runs.
- `screenMatch.ts` — screen-only title normalization (NFKC, non-Latin kept) and variants. The
  book helpers in `dedup.ts` are not used for screen titles.
- `screenClasses.ts` + `screenClasses.json` — the film, TV-program and TV-series subclass sets,
  generated by `scripts/screen-classes.ts`.
- `screenEnrichment.ts` — scoring (`scoreTitle`), `ScreenCandidate` and its schema, metadata,
  movie resolution (Stage A exact title, Stage B search), TV refresh via TVmaze plus the Wikidata
  crosswalk, catalog search, and `persistTitleResolution` (identity, clash, conversion).
- `screenJobs.ts` — `queueScreenEnrichment` (import: create or reuse the job, dispatch a tick
  after the response) and `startScreenEnrichment` (claim and run one chunk inline).
- `enrichmentJobs.ts` jobs carry a `kind` (`books` | `screen`); one active job per user per kind.
  The screen chunk runs batches of up to 50 titles under the same time budget, recount and stall
  rules as the book chunk.
- `screenSignal.ts` — the screen recommender's signal: unified traits, loved books and titles,
  favorites, owned identity sets, rejected screen recs, title more/less-like, and the directive.
- `screenSparql.ts` — pure SPARQL builders and row readers for the Stage 1 pools. Every user
  string goes through `sparqlString`; every label read uses `en` then `mul`.
- `screenAssemble.ts` — `ScreenCatalogPort` (the only code touching wave 5's clients), the
  metadata, adaptation and seed pools, then merge (popularity floor, owned exclusion), cap,
  hydrate, directive filter and a two-per-person cap on the first-listed director or creator.
  `capDeckPeople` is the served deck's own cap: at most two picks per person across every listed
  director or creator (case and accents folded), strict, filling from the next ranked pick.
- `screenRecPrompts.ts` — the seed (`propose_screen_comparables`) and rerank
  (`rank_screen_recommendations`) tools and prompts.
- `screenRecommendRun.ts` — `runScreenRecommend`: gate, the §6.4 time budget (seeds aborted at
  45 s, retrieval until 180 s, rerank gets the rest minus a 20 s persistence reserve), citation
  validation, and one-transaction persistence. A rerank with no surviving picks mints no run. The
  rerank is asked for `n + SCREEN_RANK_SPARE` picks so `capDeckPeople` can drop a third film by
  one director and still serve `n`.
- `screenRecs.ts` — `titleRecOut`, `SCREEN_REJECT_REASONS`, and `ensureScreenTitle`. The screen
  reasons are the book list minus its book-only codes, then the screen-only `already_known`.

Routes: `POST /api/screen/import`, `GET|PUT /api/settings/screen`, `GET /api/screen/titles`,
`GET|PATCH|DELETE /api/screen/titles/{id}`, `DELETE /api/screen/library`, `POST /api/screen/enrich/start`,
`GET /api/screen/enrich/active`, `GET /api/screen/search`, `POST /api/screen/titles`,
`POST /api/screen/titles/{id}/correct`, `POST /api/screen/recommend`,
`GET /api/screen/recommendations`, `POST /api/screen/recommendations/{id}/feedback`.

### Catalog and enrichment

- `catalogCache.ts` — Postgres-backed catalog response cache keyed by request URL.
- `catalog.ts` — Open Library and Google Books HTTP clients, throttling/statistics, normalization,
  manual search/ranking, ISBN lookup, subject/author/query expansion, and description lookup for an
  already-resolved match (`openlibraryWorkDescription`, `googleBooksVolumeDescription`, and the
  `catalogDescription` dispatcher over the two). Its exported `Candidate` is the common catalog
  record used downstream. The throttle is a promise chain, so concurrent callers (the bulk
  matcher) are spaced like serial ones instead of all reading the same `lastCallAt` and firing
  together; only the spacing is serialized, and the requests themselves overlap.
- `dedup.ts` and `similarity.ts` — shared title/author normalization, same-work checks, and
  deterministic title similarity (`normalizeTitle`, `sameWork`, `titleSim`, `STRONG_SIM`).
- `enrichment.ts` — selects eligible books, resolves ISBN before title/author search, scores
  candidates, persists a result per book, and reports `HIGH`/`MEDIUM`/`LOW` or unresolved
  outcomes (`resolveOne`, `scoreCandidates`, `persistResolution`, `enrichLibrary`).
- `enrichmentJobs.ts` — durable background-job records, one-active-job handling, conditional lease
  claims, stale-job repair, time-bounded chunks, persisted-progress recounts, and continuation
  decisions (`createOrGetActiveJob`, `claimJob`, `runClaimedChunk`, `repairActiveJobs`).
- `enrichmentDispatch.ts` — `CRON_SECRET` validation and post-response dispatch of only a job ID
  to `/api/enrich/tick` through Next's `after()`.

Synchronous enrichment is exposed at `POST /api/enrich`. The serverless background flow uses
`POST /api/enrich/start`, `GET /api/enrich/status/{job_id}`, internal
`POST /api/enrich/tick`, and the janitor route. It does not rely on a resident queue worker.

Background enrichment only ever considers books with an effective rating (`candidateRows` in
`enrichmentJobs.ts`), so unrated books — the whole to-read shelf — are outside every run, forced
or not. Two paths compensate, and both are load-bearing for descriptions on that shelf:
`POST /api/books` persists the `description` the caller already holds from the catalog, and
`GET /api/books/[id]/description` lazily fills a still-empty one from the resolved match when the
detail view asks. The lazy route is never an error path: no catalog match, or a match with no
blurb, answers 200 with a null description, and its write is scoped to a still-null row so a
concurrent enrichment or user correction wins.

### Taste profile and reveal

- `profileTiers.ts` — groups effective ratings into ordered tier payloads enriched with catalog
  metadata (`buildTiers`, `tierFor`, `bookPayload`).
- `profileFeedback.ts` — gathers confirmed, edited, rejected, and downweighted traits plus
  more/less-like signals, favorites, and the user directive; it turns them into profile prompt
  guidance and prevents rejected claims from returning as close paraphrases.
- `profileBuild.ts` — builds the full metadata-driven profile prompt, calls Claude with a
  structured trait tool, validates cited IDs, and transactionally replaces the proposed trait set
  (`extractTasteProfile`, `persistProposedTraits`).
- `profileUpdate.ts` — detects changed books and feedback, assembles a bounded incremental prompt,
  performs a minimal trait revision, or falls back to a full rebuild when correction/exclusion
  semantics require one (`booksChangedSince`, `collectUpdateInputs`, `updateTasteProfile`).
- `profileMeta.ts` and `traits.ts` — profile dirty-state row creation and trait response shaping.
- `traitText.ts` — dependency-free reader-facing trait text: strips book-id citations Claude
  sometimes repeats inside a claim (`stripIdCitations`, `readerClaim`).
- `profileDiff.ts` — diff of proposed trait claims across a refresh for the post-refresh summary
  (`diffProposedClaims`, `matchRevisedClaims`, the calibrated `REWORD_THRESHOLD`).
- `libraryShape.ts` — reader-facing facts about a library's shape (`libraryShape`, `genreLabel`,
  `mostlyFiction`) shared by highlights, the subject breakdown, archetype copy and the
  recommender's fiction check, so the reveal never contradicts itself.
- `archetype.ts` / `archetypeDerive.ts` — the four-axis, 16-code reader-archetype definition and
  Claude-assisted derivation persisted per user (`scoresToCode`, `deriveArchetype`).
- `revealLines.ts` — idempotent generation and persistence of short reveal lines only for traits
  that do not already have one (`generateRevealLines`). Profile highlights are computed directly
  by `app/api/profile/highlights/route.ts` from the user's rated, enriched books, using
  `libraryShape.ts`.

### Recommendation and discovery

- `recSignal.ts` — the single assembled recommendation signal: loved/rated books, subjects,
  authors, languages, existing-library dedup sets, traits, feedback, rejection history, and the
  user directive (`buildSignal`, `isColdStart`). `buildBookSignal` creates the book-anchored form
  used by “more like this.” `LOVED_MIN` and the cold-start thresholds are defined in the
  dependency-free `coldStart.ts` (with `coldStartProgress`, which the onboarding meter uses) and
  re-exported here; change them there.
- `recAssemble.ts` — deterministic Stage 1 retrieval. `metadataPool`, `seedPool`, and
  `discoveryPool` query real catalog sources; `assemble` removes owned/duplicate/ineligible and
  unreleased editions, applies language/series/author rules, tracks provenance, and caps the pool
  before any rerank. `titleSeedPool` resolves cold-start title seeds and
  `resolveReferenceBooks`/`referencePool` resolve a book a discovery request names ("like
  Gilead") through `searchBooks`, keeping only hits whose own title and author match.
- `recFilters.ts` — reusable language, series (title and description position),
  fuzzy-duplicate, learner-edition, collection/box-set, unreleased, nonfiction-companion,
  translated-edition-of-an-owned-book, author-cap (pool and served deck), directive, and discovery
  constraints.
- `recDisplay.ts` — dependency-free card-facing cleanup of stored catalog fields (`cardChips`,
  `plainDescription`, `cardYear`), applied by `recOut` at serialization so every card path agrees.
- `publisherAuthor.ts` — the conservative publisher/imprint/brand-as-author test
  (`isPublisherLikeAuthor`, `hasPublisherAuthor`). `assemble` drops a candidate whose author is
  one, and enrichment keeps a match resting on one at `LOW`. A trailing word that can be a
  surname (Press, House, Story) needs corroboration, so real authors with those names survive.
- `genreSuppression.ts` — "Wrong genre" feedback. The primary subjects (books) or genres (screen)
  of the most recent `wrong_genre` rejections are suppressed: `runRecommend` drops pool entries
  sharing one before `assemble`, `assembleScreenPool` drops hydrated candidates, and both
  rerank and seed prompts name them. A genre on two or more loved items, or a favorite subject,
  stays a soft reranker hint instead.
- `recPrompts.ts` / `recommendRun.ts` — query-seed, cold-start title-seed and rerank prompt
  construction plus the main two-stage orchestration. Under the cold-start threshold one extra
  Haiku call names well-known real books adjacent to the library; each is a catalog lookup, and
  only resolved catalog books join the pool (pinned past the cap). In a mostly-fiction library
  (`libraryShape.mostlyFiction`) nonfiction companions are dropped from the raw pools. The rerank
  may return fewer than `n` and flag `low_confidence` picks; the deck serves confident picks only,
  backfilled to `MIN_DECK` (5) when fewer are confident. `runRecommend` persists only validated
  catalog candidates returned by the rerank tool.
- `recSimilarPrompts.ts` / `recSimilarRun.ts` — ephemeral, book-anchored retrieval and reranking
  for `POST /api/books/{id}/similar`.
- `recDiscoverPrompts.ts` / `recDiscoverRun.ts` — interprets a natural-language request into
  catalog queries and supported constraints, retrieves from both catalog sources, then returns an
  ephemeral reranked result for `POST /api/discover`.

- `nextReadPrompts.ts` / `nextReadRun.ts` — "Pick my next read" for `POST /api/next-read`:
  one Claude call ranks the reader's own to-read shelf (newest-saved
  `NEXT_READ_MAX_CANDIDATES`, 150, at most) against `tasteAndLoved` plus the reader's
  more/less-like books and custom instructions, and explains the top `n` (default 3, at most
  10). There is no Stage 1: every candidate is a shelf book, indices are validated, nothing is
  persisted and no catalog call is made. It skips the profile-staleness gate but refuses an
  empty shelf and a reader with no loved book or trait. Its own `RATE_LIMITS.nextRead` bucket
  answers `ApiError(429)`.
- `nextReadSettings.ts` — the home page's to-read prompt: when "Find my next books" is pressed
  with `NEXT_READ_PROMPT_MIN` (10, in `lib/api.ts`) or more books on the to-read shelf, the
  client offers the shelf first. "Don't ask again" stores `user_settings.next_read_prompt_off`;
  `GET|PUT /api/settings/next-read` reads and sets it as `{prompt}`, and Settings turns it back
  on.

Claude may propose search queries and rank the bounded candidate pool, but it cannot introduce a
book that Stage 1 did not retrieve. Candidate IDs cited by tool output are validated before results
are returned or stored.

### Directives, feedback, and administration

- `directive.ts` / `directiveDistill.ts` — normalization of persisted directive constraints and
  an ephemeral Claude-assisted authoring flow. The persisted directive steers profile prompts and
  supported recommendation filters.
- `preferences.ts` — the only reader of the reader's explicit favorites (`readPreferences`,
  `preferredAuthorSurnames`); `cleanDirectiveConstraints` in `directive.ts` is the only writer.
- `recMix.ts` — the reader's recommendation mix (#192), stored on the directive's constraints
  beside the favorites and only when not the default: `author_variety` (`familiar`, absent for
  balanced, `new`) sets the per-author and library-author caps, whether the most-read authors
  are searched, and whether authors from the last few decks are held back; `continue_series:
false` keeps standalones and first books only. Read by `/recommend` alone; balanced with series
  on is the behavior from before the setting existed, and its prompts are unchanged.
- `preferenceSuggest.ts` — deterministic "suggest from your library" for the favorites editor,
  counted over loved books only. No Claude or catalog call.
- `exclusions.ts` — the single definition of what a hard exclusion matches and therefore what a
  favorite conflicts with (`authorExcluded`, `subjectExcluded`). The recommender filter, the
  directive conflict check and the editor warning all use it; do not write a fourth copy.
- `feedbackPrompts.ts` — eligibility and state for one-time and repeatable in-product feedback
  prompts. Feedback and taste-signal writes are implemented in their `app/api/**` handlers and
  update profile dirty-state timestamps.
- Admin feedback triage uses `GET /api/admin/feedback`, `PATCH /api/admin/feedback/[id]`, and
  `POST /api/admin/feedback/[id]/github-issue`. `POST /api/github/webhook` is public by necessity
  and self-authenticates every request with an HMAC signature before updating linked feedback.
- `invites.ts` — invite creation, Supabase-user backfill, revocation/purge sequencing, and roster
  reads (`createInvite`, `backfillFromSupabase`, `revokeUser`, `listRoster`). Its transaction
  boundaries intentionally differ by operation.
- `inviteRequests.ts` — the public waitlist: normalization, submission, listing, and review
  stamping (`submitInviteRequest`, `listInviteRequests`, `markReviewed`). Emails are lowercased and
  trimmed here on every insert _and_ every lookup, because the unique index is on the raw column
  rather than a functional index. `submitInviteRequest` is idempotent on the normalized email and
  keeps `.onConflictDoNothing()` on the insert: the preceding select is only an optimization for
  the non-racing path, and the conflict clause is what actually holds under concurrency by turning
  a second writer's unique violation into a no-op instead of a distinguishable 500.
- `supabaseAdmin.ts` — server-only GoTrue admin transport for inviting, listing, and deleting
  users. It uses the Supabase `apikey` header and exposes an injectable fetch seam for tests.
- `activity.ts` — the content-free reader activity log. `withApi` calls `recordActivity` after
  every response; it maps a successful signed-in request to an action name through the `ACTIONS`
  allowlist (keyed `'METHOD /api/route'`) or, failing that, a `visit` written at most once per
  30 minutes. Rows hold only user id, action name and time, never titles, reviews or search text.
  The write is scheduled with `after()` and only warns on failure, so logging can never fail a
  request. Errors, admin routes and account deletion are not logged. `activity_events` rows are
  removed by the account purge.
- `adminReaders.ts` — the admin Readers report (`GET /api/admin/readers`): per-reader setup
  progress, counts and last activity built from invites, the user-owned tables, the activity log
  and GoTrue sign-in times, plus the paged activity feed (`GET /api/admin/activity`). Admin
  accounts are left out of the summary and, unless asked for, the feed. An account with no invite
  row (made in the Supabase dashboard) takes its email from GoTrue, since the app's own tables
  only hold invited readers' emails. Admins can hide readers such as test accounts
  (`PUT /api/admin/readers/hidden`): a view filter stored as a JSON array of reader ids under the
  `admin_hidden_readers` key in `app_config`, so it needed no migration. Hidden readers are left
  out of the summary and the shared feed, and stay in the list behind "Show hidden".
  `POST /api/admin/readers/delete` permanently deletes a reader: an invited one through
  `revokeUser`, an uninvited one through `deleteUninvitedUser` (GoTrue delete, then the account
  purge; a GoTrue 404 on retry is treated as already deleted). It refuses admin accounts, the
  caller's own account and unaccepted invites; the page confirms before calling it.

`POST /api/invite-requests` is public (`requireAuth: false`) because its entire audience is signed
out. Every accepted outcome — new email, duplicate email, honeypot — returns the same
`200 {"ok": true}`; only 422 (Zod rejected the address) and 429 differ. A distinguishable response
would make the endpoint an oracle for "is this email already known to ShelfSprite", which on an
invite-only product leaks the user list. Its rate limit is the one entry in `RATE_LIMITS` keyed by
client IP rather than by authenticated user, and it deliberately does not use
`rateLimitExceededResponse` — that helper's `{"error": ...}` shape exists only for byte-parity with
the retired Python SlowAPI handler, and this route has no Python ancestor.

The three admin routes are `GET /api/admin/invite-requests` and
`POST /api/admin/invite-requests/{id}/approve|decline`. Approve is deliberately **not**
transactional, for the same reason `createInvite` is not: the GoTrue write cannot be rolled back,
so the irreversible remote call goes first and the local stamp follows. A failure after the invite
leaves a sent invite beside a still-pending row, which is visible, harmless, and cleared by
approving again.

## Locked product decisions

1. **Books come only from what the reader provides, and CSV import is import-once.** The ingest
   paths are a CSV export (Goodreads, The StoryGraph, a ShelfSprite backup, or a column-mapped
   CSV), a pasted list, the quick-rate grid, and manual add; screen titles come from a Letterboxd
   export. Never scrape Goodreads or any other reading site, or call its API. Import seeds the
   library and must never overwrite in-app `app_rating` or `app_review` values.
2. **The recommender is two-stage.** Deterministic retrieval produces real catalog candidates;
   Claude then reranks and explains that bounded set. The LLM is never the recommender itself and
   cannot invent titles into the result.
3. **Enrichment is the foundation.** Every book receives a `resolution_confidence` of
   `HIGH`, `MEDIUM`, or `LOW`; ambiguous matches deliberately remain `LOW` for later correction.
4. **Taste profiles are metadata-driven.** Cold-start signal comes from ratings plus enriched
   metadata grouped by tier; written in-app reviews become higher-weight direct evidence.
5. **Evals are a later-phase differentiator.** Evaluation work is product strategy, not a reason
   to weaken deterministic retrieval or enrichment guarantees now.
