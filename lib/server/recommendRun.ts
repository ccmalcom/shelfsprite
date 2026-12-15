/**
 * Port of recommend.recommend() — the two-stage recommender orchestrator.
 *
 * Locked decision: the LLM is NOT the recommender. Final picks are always real
 * catalog books that survived retrieval; Claude only reranks and explains them, and
 * every id it cites is validated before persisting.
 *
 * Structure differs from Python in one way, deliberately: Python holds a single
 * session across the whole flow, but db.ts opens the pool with max: 1, so touching
 * the outer `db` while a transaction is open deadlocks. Both Claude calls and every
 * catalog fetch therefore run OUTSIDE any transaction, and the recommendation rows
 * are written in one transaction afterwards. Python writes nothing before its calls
 * either, so the observable behavior matches.
 */
import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray, max } from 'drizzle-orm';
import { trackedToolCall } from './anthropic';
import type { Candidate } from './catalog';
import { toolInput, type ClaudeClient } from './claude';
import {
  NO_LOVED_BOOKS_MESSAGE,
  NO_PROFILE_MESSAGE,
  RECOMMEND_NO_KEY_MESSAGE,
} from './claudeErrors';
import { schema, type Db } from './db';
import { ApiError } from './errors';
import { dropSuppressedGenreEntries } from './genreSuppression';
import { logDebug } from './log';
import { preferredAuthorSurnames, readPreferences } from './preferences';
import { asIdList } from './profileBuild';
import { ensureProfileMeta } from './profileMeta';
import { booksChangedSince } from './profileUpdate';
import {
  assemble,
  dropUnstartedLaterSeries,
  fillOlDescriptions,
  metadataPool,
  seedPool,
  titleSeedPool,
  MAX_CANDIDATES,
  PER_QUERY,
  SEED_QUERIES,
  type AssembledCandidate,
  type PoolEntry,
  type TitleSeed,
} from './recAssemble';
import {
  applyDirectiveConstraints,
  capDeckLibraryAuthors,
  dedupKey,
  deprioritizeRecentAuthors,
  isNonNovelCompanion,
  onlySeriesStarts,
} from './recFilters';
import { surname } from './dedup';
import { authorVarietyKnobs, readRecMix, RECENT_DECKS, type AuthorVarietyKnobs } from './recMix';
import {
  buildRerankPrompt,
  buildSeedPrompt,
  buildTitleSeedPrompt,
  rankModel,
  MIN_DECK,
  RANK_MAX_TOKENS,
  RANK_TOOL,
  RANK_SYSTEM,
  SEED_MAX_TOKENS,
  SEED_SYSTEM,
  SEED_TOOL,
  TITLE_SEED_COUNT,
  TITLE_SEED_MAX_TOKENS,
  TITLE_SEED_SYSTEM,
  TITLE_SEED_TOOL,
} from './recPrompts';
import { buildSignal, isColdStart, type RecSignal } from './recSignal';
import { round2, utcnowTs } from './serialize';
import { modelFor } from './models';

export interface RecommendOptions {
  n: number;
  useMetadata: boolean;
  useClaudeSeeds: boolean;
  /** Replace the current deck: its unswiped picks are kept out of the new run (#135). */
  reroll?: boolean;
}

/**
 * A reroll replaces the deck, so the picks the reader skipped past must not come straight
 * back. They join the library exclusion sets for this run only: unlike a rejection they
 * leave no trace in the taste signal, and a later ordinary run may surface them again.
 * MUTATES the signal's sets in place.
 */
async function excludeUnswipedPicks(db: Db, userId: string, signal: RecSignal): Promise<void> {
  const last = await db
    .select({ runId: schema.recommendations.runId })
    .from(schema.recommendations)
    .where(eq(schema.recommendations.userId, userId))
    .orderBy(desc(schema.recommendations.createdAt), desc(schema.recommendations.id))
    .limit(1);
  if (last.length === 0) return;
  const unswiped = await db
    .select()
    .from(schema.recommendations)
    .where(
      and(
        eq(schema.recommendations.userId, userId),
        eq(schema.recommendations.runId, last[0].runId),
        eq(schema.recommendations.status, 'served')
      )
    );
  for (const r of unswiped) {
    signal.library_keys.add(dedupKey(r.title, r.author));
    signal.library_titles.push(r.title);
    if (r.isbn13) signal.library_isbns.add(r.isbn13);
  }
}

/**
 * Author surnames from the reader's last `decks` runs, for "Mostly new authors" (#192).
 * Every served pick counts, whatever the reader did with it: the point is a deck of
 * names they have not just seen.
 */
async function recentDeckAuthors(db: Db, userId: string, decks: number): Promise<Set<string>> {
  const lastServed = max(schema.recommendations.createdAt);
  const runs = await db
    .select({ runId: schema.recommendations.runId, last: lastServed })
    .from(schema.recommendations)
    .where(eq(schema.recommendations.userId, userId))
    .groupBy(schema.recommendations.runId)
    .orderBy(desc(lastServed))
    .limit(decks);
  const latest = runs.map((r) => r.runId);
  const out = new Set<string>();
  if (!latest.length) return out;
  const rows = await db
    .select({ author: schema.recommendations.author })
    .from(schema.recommendations)
    .where(
      and(eq(schema.recommendations.userId, userId), inArray(schema.recommendations.runId, latest))
    );
  for (const r of rows) {
    const a = surname(r.author ?? null);
    if (a) out.add(a);
  }
  return out;
}

interface RankedCandidate extends AssembledCandidate {
  score: number;
  rationale: string;
  grounded_trait_ids: number[];
  grounded_book_ids: number[];
  /** The reranker flagged it, or its rationale doubts the book itself (lowConfidence). */
  low_confidence: boolean;
}

/**
 * In a mostly-fiction library, drop nonfiction companions to fiction (study guides,
 * encyclopedias, criticism, art and film books) from a raw pool. Subject searches for a
 * fiction reader's genres return these in bulk ("Miyazaki and the Hero's Journey" for a
 * Ghibli-adjacent fantasy shelf), and they are never what that reader asked for. Mixed and
 * nonfiction libraries keep them.
 *
 * Judged on the book's OWN subjects: an Open Library subjects-API hit carries only the
 * subject that was searched (catalog.ts echoes it), so every hit for "Cozy fantasy" would
 * claim to be fantasy. Its raw work record lists the real ones.
 */
export function dropCompanionsForFiction(
  pool: PoolEntry[],
  signal: Pick<RecSignal, 'mostly_fiction'>
): PoolEntry[] {
  if (!signal.mostly_fiction) return pool;
  return pool.filter(([c]) => !isNonNovelCompanion({ title: c.title, subjects: ownSubjects(c) }));
}

/** A candidate's own catalog subjects: an Open Library record's list, else its categories. */
function ownSubjects(c: Candidate): string[] {
  const raw = (c.raw as { subject?: unknown } | null | undefined)?.subject;
  return Array.isArray(raw) ? raw.filter((s): s is string => typeof s === 'string') : c.subjects;
}

export async function runRecommend(
  db: Db,
  client: ClaudeClient | null,
  userId: string,
  opts: RecommendOptions
): Promise<Record<string, unknown>> {
  const { n, useMetadata, useClaudeSeeds } = opts;

  // Python's _client() checks the key at point of USE, so a caller that never reaches
  // a Claude stage (use_claude_seeds=false and an empty candidate pool) still succeeds.
  const requireClient = (): ClaudeClient => {
    if (!client) throw new ApiError(400, RECOMMEND_NO_KEY_MESSAGE);
    return client;
  };

  let signal = await buildSignal(db, userId);
  if (signal.loved.length === 0) throw new ApiError(400, NO_LOVED_BOOKS_MESSAGE);
  if (opts.reroll) await excludeUnswipedPicks(db, userId, signal);

  // Block recommendations when the taste profile is missing or stale. Python computes
  // `changed` BEFORE testing last_profiled_at, then raises the missing-profile error
  // first; the order matters only for which message a brand-new user sees.
  const meta = await ensureProfileMeta(db, userId);
  const changed = await booksChangedSince(db, meta.lastProfiledAt, userId);
  if (meta.lastProfiledAt === null) throw new ApiError(400, NO_PROFILE_MESSAGE);
  if (changed.length > 0) {
    throw new ApiError(
      400,
      `${changed.length} book(s) have been rated/reviewed since the last profile ` +
        'build. Re-profile first (POST /profile/update) so recommendations ' +
        'reflect your current taste.'
    );
  }

  const directiveConstraints = signal.directive_constraints ?? {};
  const statedLanguages = directiveConstraints.languages as string[] | undefined;
  if (statedLanguages && statedLanguages.length) {
    // A stated language constraint overrides the reader's library languages for this
    // run (same semantics as discover): assemble() reads library_languages via
    // allowedLanguages, so overriding it here is enough.
    signal = { ...signal, library_languages: new Set(statedLanguages) } as RecSignal;
  }

  // Read once: the pool needs the raw lists (subjects are queried verbatim) and the
  // author caps need the surname()-keyed set.
  const preferences = readPreferences(directiveConstraints);
  const preferredSurnames = preferredAuthorSurnames(preferences.prefer_authors);
  // The reader's recommendation mix (#192). Balanced + continue series is today's behavior.
  const mix = readRecMix(directiveConstraints);
  const knobs = authorVarietyKnobs(mix.author_variety);

  const coldStart = isColdStart(signal);
  // "Mostly new authors" leaves the reader's most-read authors out of the searches; a
  // favorite author is still searched (metadataPool merges favorites in first).
  const poolSignal = knobs.searchLibraryAuthors
    ? signal
    : { top_subjects: signal.top_subjects, top_authors: [] };
  const metaPool = dropCompanionsForFiction(
    useMetadata ? await metadataPool(db, poolSignal, PER_QUERY, coldStart, preferences) : [],
    signal
  );

  let seedQueries: string[] = [];
  let seedEntries: PoolEntry[] = [];
  let titleSeeds: TitleSeed[] = [];
  let titleEntries: PoolEntry[] = [];
  if (useClaudeSeeds) {
    seedQueries = await claudeSeedQueries(db, requireClient(), signal, userId, SEED_QUERIES);
    seedEntries = await seedPool(db, seedQueries, PER_QUERY);
    // Cold start only: a thin library's subject searches return keyword-titled filler, so one
    // small extra call names the established books next to it, resolved against the catalog.
    if (coldStart) {
      titleSeeds = await claudeTitleSeeds(db, requireClient(), signal, userId);
      titleEntries = await titleSeedPool(db, titleSeeds);
    }
  }
  // Resolved titles first, so a book both seed paths found keeps its title-seed reason.
  seedEntries = dropCompanionsForFiction([...titleEntries, ...seedEntries], signal);

  // Recent "wrong genre" skips take their genre out of retrieval, before the cap.
  const [metaKept, seedKept] = dropSuppressedGenreEntries(
    [metaPool, seedEntries],
    signal.genre_suppression.suppressed
  );
  let candidates = assemble(
    metaKept,
    seedKept,
    signal,
    MAX_CANDIDATES,
    preferredSurnames,
    new Set(),
    knobs
  );
  candidates = applyDirectiveConstraints(candidates, directiveConstraints);
  await fillOlDescriptions(db, candidates);
  candidates = dropUnstartedLaterSeries(candidates, signal.library_authors);
  if (!mix.continue_series) candidates = onlySeriesStarts(candidates);
  if (knobs.skipRecentAuthors) {
    // Twice the deck, so the reranker still has a real choice when few fresh names exist.
    candidates = deprioritizeRecentAuthors(
      candidates,
      await recentDeckAuthors(db, userId, RECENT_DECKS),
      n * 2,
      preferredSurnames
    );
  }

  if (candidates.length === 0) {
    return {
      run_id: null,
      served: 0,
      candidates: 0,
      cold_start: coldStart,
      note: 'Retrieval surfaced no new candidates (catalog empty/offline?).',
      recommendations: [],
    };
  }

  const { picks: ranked, heldBack } = await claudeRerank(
    db,
    requireClient(),
    candidates,
    signal,
    userId,
    n,
    preferredSurnames,
    knobs
  );

  // A rerank that survives none of its own citations must not mint a run. An empty
  // run writes no rows, so /recommendations falls back to the PREVIOUS run and the
  // swipe deck tells the reader they have already seen everything (issue #64).
  if (ranked.length === 0) {
    return {
      run_id: null,
      served: 0,
      candidates: candidates.length,
      cold_start: coldStart,
      note: `The reranker returned no usable picks from ${candidates.length} candidates.`,
      recommendations: [],
    };
  }

  const runId = randomUUID().replace(/-/g, '').slice(0, 12); // uuid4().hex[:12]
  const createdAt = utcnowTs();
  const recsOut: Record<string, unknown>[] = [];

  await db.transaction(async (tx) => {
    for (let i = 0; i < ranked.length; i++) {
      const c = ranked[i];
      const rank = i + 1;
      await tx.insert(schema.recommendations).values({
        userId,
        runId,
        rank,
        title: c.title,
        author: c.author,
        year: c.year,
        isbn13: c.isbn13,
        coverUrl: c.cover_url,
        subjects: c.subjects ?? [],
        description: c.description,
        catalogSource: c.catalog_source,
        catalogId: c.catalog_id,
        retrievalPool: c.retrieval_pool,
        seedReason: c.seed_reason,
        score: c.score,
        rationale: c.rationale,
        groundedTraitIds: c.grounded_trait_ids ?? [],
        groundedBookIds: c.grounded_book_ids ?? [],
        status: 'served',
        createdAt,
      });
      recsOut.push({
        rank,
        title: c.title,
        author: c.author,
        year: c.year,
        score: round2(c.score),
        rationale: c.rationale,
        retrieval_pool: c.retrieval_pool,
        seed_reason: c.seed_reason,
        grounded_trait_ids: c.grounded_trait_ids ?? [],
        grounded_book_ids: c.grounded_book_ids ?? [],
      });
    }
  });

  return {
    run_id: runId,
    served: recsOut.length,
    candidates: candidates.length,
    cold_start: coldStart,
    pool_metadata: metaPool.length,
    pool_seed: seedEntries.length,
    seed_queries: seedQueries,
    pool_title_seed: titleEntries.length,
    title_seeds: titleSeeds.map((t) => `${t.title} by ${t.author}`),
    held_back: heldBack,
    model: rankModel(),
    recommendations: recsOut,
  };
}

/** recommend._claude_seed_queries: stage 1b. Returns query strings only. */
async function claudeSeedQueries(
  db: Db,
  client: ClaudeClient,
  signal: RecSignal,
  userId: string,
  nQueries: number
): Promise<string[]> {
  const message = await trackedToolCall(
    client,
    db,
    { userId, operation: 'recommend_seed' },
    {
      model: modelFor('seed'),
      max_tokens: SEED_MAX_TOKENS,
      system: SEED_SYSTEM,
      tools: [SEED_TOOL],
      tool_choice: { type: 'tool', name: 'propose_search_queries' },
      messages: [{ role: 'user', content: buildSeedPrompt(signal, nQueries) }],
    }
  );
  // Python matches the FIRST tool_use block without checking its name.
  const input = toolInput(message as any, '');
  if (!input) return [];
  const items = (input.queries as Array<{ query?: string }> | undefined) ?? [];
  return items.filter((q) => (q?.query ?? '').trim() !== '').map((q) => String(q.query).trim());
}

/**
 * The title-seed tool's answer, cleaned: a title and an author both present, no duplicate,
 * at most TITLE_SEED_COUNT. Exported for tests.
 */
export function parseTitleSeeds(input: Record<string, unknown> | null): TitleSeed[] {
  const raw = Array.isArray(input?.books) ? (input.books as unknown[]) : [];
  const seen = new Set<string>();
  const out: TitleSeed[] = [];
  for (const entry of raw) {
    if (out.length >= TITLE_SEED_COUNT) break;
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    const author = typeof item.author === 'string' ? item.author.trim() : '';
    if (!title || !author) continue;
    const key = dedupKey(title, author);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title, author, reason: typeof item.reason === 'string' ? item.reason.trim() : '' });
  }
  return out;
}

/** Stage 1c, cold start only: real titles adjacent to a thin library, as catalog lookups. */
async function claudeTitleSeeds(
  db: Db,
  client: ClaudeClient,
  signal: RecSignal,
  userId: string
): Promise<TitleSeed[]> {
  const message = await trackedToolCall(
    client,
    db,
    { userId, operation: 'recommend_title_seed' },
    {
      model: modelFor('seed'),
      max_tokens: TITLE_SEED_MAX_TOKENS,
      system: TITLE_SEED_SYSTEM,
      tools: [TITLE_SEED_TOOL],
      tool_choice: { type: 'tool', name: TITLE_SEED_TOOL.name },
      messages: [{ role: 'user', content: buildTitleSeedPrompt(signal, TITLE_SEED_COUNT) }],
    }
  );
  return parseTitleSeeds(toolInput(message as any, TITLE_SEED_TOOL.name));
}

// Rationale phrases that doubt the BOOK rather than the fit, for when the reranker says so in
// prose without setting low_confidence ("metadata is thin", "authorship looks questionable").
// A taste stretch is deliberately not here: RANK_SYSTEM asks for honest stretch picks.
const DOUBT_RE =
  /\b(?:metadata (?:is|looks|seems) (?:thin|sparse)|thin metadata|(?:authorship|attribution) (?:is|looks|seems) (?:questionable|doubtful|unclear)|questionable authorship|cannot verify|can't verify)\b/i;

/** A ranked pick the reranker doubted, by its flag or in its own rationale. */
export function lowConfidence(r: Record<string, unknown>): boolean {
  return r.low_confidence === true || DOUBT_RE.test(String(r.rationale ?? ''));
}

/**
 * The deck from the reranker's picks, given best first: the confident ones, unless there are
 * fewer than the floor (MIN_DECK, or n if smaller), when the best low-confidence picks fill it
 * up to that floor. Never more than the reranker returned, so a pool with three good books
 * serves three. Keeps the given order. Exported for tests.
 */
export function confidentDeck<T extends { low_confidence: boolean }>(
  byScore: T[],
  n: number
): { picks: T[]; heldBack: number } {
  const floor = Math.min(MIN_DECK, n);
  const keep = new Set(byScore.filter((c) => !c.low_confidence));
  for (const c of byScore) {
    if (keep.size >= floor) break;
    keep.add(c);
  }
  return { picks: byScore.filter((c) => keep.has(c)), heldBack: byScore.length - keep.size };
}

/** recommend._claude_rerank: stage 2. */
async function claudeRerank(
  db: Db,
  client: ClaudeClient,
  candidates: AssembledCandidate[],
  signal: RecSignal,
  userId: string,
  n: number,
  preferredSurnames: Set<string>,
  knobs: AuthorVarietyKnobs
): Promise<{ picks: RankedCandidate[]; heldBack: number }> {
  const validTraitIds = new Set(signal.traits.map((t) => t.id));
  const validBookIds = new Set(signal.loved.map((b) => b.id));

  const message = await trackedToolCall(
    client,
    db,
    { userId, operation: 'recommend_rerank' },
    {
      model: rankModel(),
      max_tokens: RANK_MAX_TOKENS,
      system: RANK_SYSTEM,
      tools: [RANK_TOOL],
      tool_choice: { type: 'tool', name: 'rank_recommendations' },
      messages: [{ role: 'user', content: buildRerankPrompt(candidates, signal, n) }],
    }
  );

  const input = toolInput(message as any, '');
  const rankedRaw = (input?.recommendations as Array<Record<string, unknown>> | undefined) ?? [];

  const out: RankedCandidate[] = [];
  const seenIdx = new Set<number>();
  for (const r of rankedRaw) {
    const idx = r.candidate_index;
    // Drop hallucinated / duplicate indices.
    //
    // Not byte-faithful to Python's `isinstance(idx, int)`, and cannot be: JSON.parse
    // erases the int/float distinction, so a wire value of `3.0` -- which Python
    // rejects as a float -- is indistinguishable from `3` here. Python also ACCEPTS
    // `true` as index 1, since bool subclasses int. Both need a tool response that
    // violates the schema's `"type": "integer"`, and in each case this is the safer
    // reading, so the divergence is left alone rather than emulated.
    if (
      typeof idx !== 'number' ||
      !Number.isInteger(idx) ||
      idx < 0 ||
      idx >= candidates.length ||
      seenIdx.has(idx)
    ) {
      continue;
    }
    seenIdx.add(idx);
    out.push({
      ...candidates[idx],
      score: Number(r.score ?? 0),
      rationale: String(r.rationale ?? '').trim(),
      // asIdList is profileBuild's existing twin of Python's
      // `[i for i in ... if i in valid_ids]` — reused rather than duplicated.
      grounded_trait_ids: asIdList(r.grounded_trait_ids, validTraitIds),
      grounded_book_ids: asIdList(r.grounded_book_ids, validBookIds),
      low_confidence: lowConfidence(r),
    });
  }

  if (rankedRaw.length > 0 && out.length === 0) {
    // Every citation was dropped, so a response we paid for yields nothing. Production
    // hit this on 2026-08-30 and left no evidence behind; log the shape of what came
    // back so the next occurrence is diagnosable.
    logDebug('recommend', 'rerank returned no usable candidate indices', {
      userId,
      returned: rankedRaw.length,
      candidates: candidates.length,
      sampleKeys: Object.keys(rankedRaw[0] ?? {}),
      sampleIndex: JSON.stringify(rankedRaw[0]?.candidate_index ?? null),
    });
  }

  out.sort((a, b) => b.score - a.score);
  // Doubted picks leave the deck unless it would fall under MIN_DECK.
  const { picks, heldBack } = confidentDeck(out, n);
  // Prefer candidates with descriptions (better UX), but never drop below n if
  // description-having candidates are scarce.
  const withDesc = picks.filter((c) => c.description);
  const withoutDesc = picks.filter((c) => !c.description);
  // The pool's 40% library-author cap does not bind the deck the reranker picks from it.
  const deck = capDeckLibraryAuthors(
    [...withDesc, ...withoutDesc],
    n,
    signal.library_authors,
    preferredSurnames,
    knobs.libraryShare
  );
  return { picks: deck, heldBack };
}
