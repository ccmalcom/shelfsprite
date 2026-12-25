/**
 * Page counts for the year's books that were stored without one.
 *
 * Only a Goodreads import carries page counts; a book added in the app never gets one, so a
 * reader who moved here mid-year would see half a year of pages. The matched catalog record
 * usually knows. Order: the match saved with the book (no network), then Open Library or Google
 * Books by the id already stored, through the same cached fetch as every other catalog call.
 *
 * Best effort under one deadline: whatever has not answered by then stays unknown, and the page
 * says how many books its total covers. Nothing is written to `books`.
 */
import { inArray } from 'drizzle-orm';
import { getJson } from './catalog';
import { cacheKeyFor } from './catalogCache';
import { schema, type Db } from './db';
import type { YearRow } from './yearReview';

export const PAGE_LOOKUP_BUDGET_MS = 3_500;
/** At the catalog client's 8 requests a second this is about what the budget allows. */
const MAX_LOOKUPS = 24;
/** Outside this range a count is a sample chapter, a box set or a typo. */
const MIN_PAGES = 20;
const MAX_PAGES = 3_000;

function plausible(n: unknown): number | null {
  const pages = typeof n === 'string' ? Number(n) : n;
  return typeof pages === 'number' &&
    Number.isInteger(pages) &&
    pages >= MIN_PAGES &&
    pages <= MAX_PAGES
    ? pages
    : null;
}

/** The page count inside a saved catalog match (enrichment.raw_response), if it has one. */
export function pagesFromRaw(raw: unknown): number | null {
  const r = raw as {
    volumeInfo?: { pageCount?: unknown };
    record?: { number_of_pages?: unknown };
    number_of_pages_median?: unknown;
  } | null;
  if (!r || typeof r !== 'object') return null;
  return (
    plausible(r.volumeInfo?.pageCount) ??
    plausible(r.record?.number_of_pages) ??
    plausible(r.number_of_pages_median)
  );
}

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

/** Where a stored match's page count lives, and how to read it there. */
function pageSource(
  source: string,
  id: string
): { url: string; source: string; read: (data: unknown) => number | null } | null {
  if (source === 'openlibrary') {
    const key = id.replace(/^\/+/, '');
    if (key.startsWith('works/')) {
      return {
        url: `https://openlibrary.org/${key}/editions.json?limit=20`,
        source,
        read: (data) => {
          const entries = (data as { entries?: { number_of_pages?: unknown }[] } | null)?.entries;
          return median(
            (Array.isArray(entries) ? entries : [])
              .map((e) => plausible(e?.number_of_pages))
              .filter((n): n is number => n !== null)
          );
        },
      };
    }
    if (key.startsWith('books/')) {
      return {
        url: `https://openlibrary.org/${key}.json`,
        source,
        read: (data) => plausible((data as { number_of_pages?: unknown } | null)?.number_of_pages),
      };
    }
    return null;
  }
  if (source === 'googlebooks') {
    const key = process.env.GOOGLE_BOOKS_API_KEY;
    return {
      url: `https://www.googleapis.com/books/v1/volumes/${encodeURIComponent(id)}${key ? `?key=${key}` : ''}`,
      source,
      read: (data) =>
        plausible((data as { volumeInfo?: { pageCount?: unknown } } | null)?.volumeInfo?.pageCount),
    };
  }
  return null;
}

/**
 * Book id -> pages, for whichever of `missing` could be answered in time. Never throws.
 * `keepAlive` is handed the unfinished lookups, so the route can let them reach the cache after
 * it has answered and the next visit has them.
 */
export async function findMissingPages(
  db: Db,
  missing: number[],
  opts: { budgetMs?: number; keepAlive?: (rest: Promise<unknown>) => void } = {}
): Promise<Map<number, number>> {
  const found = new Map<number, number>();
  if (missing.length === 0) return found;
  try {
    const saved = await db
      .select({
        bookId: schema.enrichment.bookId,
        source: schema.enrichment.resolvedSource,
        id: schema.enrichment.resolvedId,
        raw: schema.enrichment.rawResponse,
        label: schema.enrichment.confidenceLabel,
      })
      .from(schema.enrichment)
      .where(inArray(schema.enrichment.bookId, missing));

    const ask: ({ bookId: number } & NonNullable<ReturnType<typeof pageSource>>)[] = [];
    for (const row of saved) {
      // A LOW match may be another book altogether.
      if (row.label === 'LOW' || row.label === 'NONE') continue;
      const pages = pagesFromRaw(row.raw);
      if (pages !== null) found.set(row.bookId, pages);
      else if (row.source && row.id) {
        const at = pageSource(row.source, row.id);
        if (at) ask.push({ bookId: row.bookId, ...at });
      }
    }
    if (ask.length === 0) return found;

    // Answers from earlier visits first, so each visit's lookups go to books nobody has asked about.
    const known = new Map(
      (
        await db
          .select({ key: schema.catalogCache.cacheKey, payload: schema.catalogCache.payload })
          .from(schema.catalogCache)
          .where(
            inArray(
              schema.catalogCache.cacheKey,
              ask.map((a) => cacheKeyFor(a.url))
            )
          )
      ).map((c) => [c.key, c.payload])
    );
    const answer = (a: (typeof ask)[number], data: unknown) => {
      const pages = a.read(data);
      if (pages !== null) found.set(a.bookId, pages);
    };
    const unasked = ask.filter((a) => {
      const key = cacheKeyFor(a.url);
      if (!known.has(key)) return true;
      answer(a, known.get(key));
      return false;
    });

    const lookups = unasked.slice(0, MAX_LOOKUPS).map(async (a) => {
      try {
        answer(a, await getJson(db, a.url, a.source));
      } catch {
        // One catalog miss leaves one book without a length.
      }
    });
    if (lookups.length > 0) {
      const all = Promise.all(lookups);
      opts.keepAlive?.(all);
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        all,
        new Promise((resolve) => {
          timer = setTimeout(resolve, opts.budgetMs ?? PAGE_LOOKUP_BUDGET_MS);
        }),
      ]);
      clearTimeout(timer);
    }
  } catch (err) {
    console.warn(`year: page lookup failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  // A copy, so a lookup that lands after the deadline cannot change it mid-response.
  return new Map(found);
}

/** The year's finished books that need a length. */
export function missingPageIds(rows: YearRow[], year: number): number[] {
  return rows
    .filter(
      (r) =>
        r.shelf === 'read' && r.dateRead?.slice(0, 4) === String(year) && !(r.pages && r.pages > 0)
    )
    .map((r) => r.id);
}
