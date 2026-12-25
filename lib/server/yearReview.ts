/**
 * The year page's numbers. Everything except loadYearRows is pure and takes rows, so each rule is
 * testable without a database, in the same shape as goals.ts.
 *
 * "Finished in the year" means what it means for reading goals: on the read shelf with a
 * date_read inside the year. The page and the year card must never disagree on that count.
 *
 * A fact is null whenever the data cannot carry it. Readers arrive with bulk-dated imports,
 * missing dates and unknown page counts, and a confident sentence built on those is worse than
 * no sentence.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { GenreId } from '@/lib/yearGenres';
import { UNDATED_LIMIT, type YearBook, type YearGoal, type YearReviewData } from '@/lib/yearReview';
import { schema, type Db } from './db';
import { stripSeriesSuffix } from './screenAssemble';
import { effectiveRating, round2 } from './serialize';
import { genreOf } from './yearGenre';

export interface YearRow {
  id: number;
  title: string;
  author: string | null;
  shelf: string | null;
  dateRead: string | null;
  dateAdded: string | null;
  pages: number | null;
  yearPublished: number | null;
  rating: number | null;
  isFavorite: boolean;
  review: string | null;
  coverUrl: string | null;
  genre: GenreId;
}

/** This many finishes on one day is a bulk edit or import, not a reading pace. */
const BULK_DAY = 4;
/** Fewer comparison books than this and "more than before" means nothing. */
const MIN_HISTORY = 10;
const MIN_LAST_YEAR = 3;
const MIN_GAP_DAYS = 14;
const MIN_WAIT_DAYS = 60;
const SHIFT_POINTS = 8;
const SHORTLIST = 6;
const LOVED_MIN = 4;
/** Below this nothing is a candidate for book of the year. */
const LIKED_MIN = 3;
const QUOTE_MIN = 25;
const QUOTE_MAX = 240;
const DAY_MS = 86_400_000;

function days(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** "James S.A. Corey" and "James S. A. Corey" are one person to a reader. */
export function authorKey(name: string | null): string {
  return (name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** Days that carry a bulk edit. */
function bulkDates(rows: YearRow[]): string[] {
  const perDay = new Map<string, number>();
  for (const r of rows) perDay.set(r.dateRead!, (perDay.get(r.dateRead!) ?? 0) + 1);
  return [...perDay].filter(([, n]) => n >= BULK_DAY).map(([d]) => d);
}

const usablePages = (p: number | null): p is number => p !== null && p > 0 && p < 20_000;

function mean(xs: number[]): number {
  return xs.reduce((s, x) => s + x, 0) / xs.length;
}

function byRatingThenPages(a: YearRow, b: YearRow): number {
  return (
    (b.rating ?? 0) - (a.rating ?? 0) ||
    Number(b.isFavorite) - Number(a.isFavorite) ||
    Number(!!b.review) - Number(!!a.review) ||
    (b.pages ?? 0) - (a.pages ?? 0) ||
    a.id - b.id
  );
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' };

/** A review as plain text, cut at a word when it is long. */
export function quoteFrom(review: string | null): { text: string; cut: boolean } | null {
  const text = (review ?? '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&(amp|lt|gt|quot|nbsp|apos|#0?39);/g, (_, name: string) => ENTITIES[name] ?? "'")
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length < QUOTE_MIN) return null;
  if (text.length <= QUOTE_MAX) return { text, cut: false };
  const head = text.slice(0, QUOTE_MAX + 1);
  const space = head.lastIndexOf(' ');
  return {
    text: head
      .slice(0, space > QUOTE_MAX / 2 ? space : QUOTE_MAX)
      .replace(/[\s,;:.\u2013\u2014-]+$/, ''),
    cut: true,
  };
}

const LONG_TITLE = 48;
const TITLE_MAX = 80;

/**
 * A title short enough for a sentence or a spine: Goodreads' series suffix always goes, and a
 * subtitle goes when the whole would run long. The cut is at the last colon that fits, so
 * "Star Wars: Thrawn: A Very Long Subtitle" keeps the part that tells it from the others.
 */
export function shortTitle(title: string): string {
  let out = stripSeriesSuffix(title) || title;
  if (out.length > LONG_TITLE) {
    const colon = out.lastIndexOf(': ', LONG_TITLE);
    if (colon > 0) out = out.slice(0, colon);
  }
  if (out.length <= TITLE_MAX) return out;
  const head = out.slice(0, TITLE_MAX);
  const space = head.lastIndexOf(' ');
  return `${head.slice(0, space > 0 ? space : TITLE_MAX).replace(/[\s,;:-]+$/, '')}\u2026`;
}

function toBook(r: YearRow): YearBook {
  return {
    id: r.id,
    title: shortTitle(r.title),
    author: r.author,
    date_read: r.dateRead!,
    date_added: r.dateAdded,
    pages: usablePages(r.pages) ? r.pages : null,
    year_published: r.yearPublished,
    rating: r.rating,
    genre: r.genre,
    cover_url: r.coverUrl,
  };
}

function genreShares(rows: YearRow[]): { counts: Map<GenreId, number>; classified: number } {
  const counts = new Map<GenreId, number>();
  let classified = 0;
  for (const r of rows) {
    if (r.genre === 'unknown') continue;
    classified += 1;
    counts.set(r.genre, (counts.get(r.genre) ?? 0) + 1);
  }
  return { counts, classified };
}

export function buildYearReview(input: {
  rows: YearRow[];
  year: number;
  today: string;
  goals: YearGoal[];
}): YearReviewData {
  const { rows, year, today, goals } = input;
  const read = rows.filter((r) => r.shelf === 'read');
  const mine = read
    .filter((r) => r.dateRead?.slice(0, 4) === String(year))
    .sort((a, b) => a.dateRead!.localeCompare(b.dateRead!) || a.id - b.id);
  const inYear = new Set(mine.map((r) => r.id));
  const others = read.filter((r) => !inYear.has(r.id));

  // Pace. Days that hold a bulk edit still count, but nothing is claimed from them.
  const bulkDays = bulkDates(mine);
  const bulk = new Set(bulkDays);
  const bulkMonths = new Set(bulkDays.map((d) => Number(d.slice(5, 7))));
  // A date still ahead is a typo. It counts, as it does for goals, but starts no sentence.
  const past = mine.filter((r) => r.dateRead! <= today);
  const firstUp = past[0];
  const lastUp = past[past.length - 1];
  const ends =
    firstUp && !bulk.has(firstUp.dateRead!) && !bulk.has(lastUp.dateRead!)
      ? { first_id: firstUp.id, last_id: lastUp.id }
      : null;

  const counts = Array.from({ length: 12 }, () => 0);
  for (const r of mine) counts[Number(r.dateRead!.slice(5, 7)) - 1] += 1;
  const peak = Math.max(...counts);
  const peakMonth = counts.indexOf(peak) + 1;
  const busiest =
    peak >= 2 && counts.lastIndexOf(peak) + 1 === peakMonth && !bulkMonths.has(peakMonth)
      ? peakMonth
      : null;

  let longestGap: YearReviewData['months']['longest_gap'] = null;
  if (bulkDays.length === 0 && past.length > 1) {
    for (let i = 1; i < past.length; i++) {
      const gap = days(past[i - 1].dateRead!, past[i].dateRead!);
      if (gap >= MIN_GAP_DAYS && gap > (longestGap?.days ?? 0)) {
        longestGap = { days: gap, from_id: past[i - 1].id, to_id: past[i].id };
      }
    }
    const lead = days(`${year}-01-01`, firstUp.dateRead!);
    const until = today < `${year}-12-31` ? today : `${year}-12-31`;
    const tail = days(lastUp.dateRead!, until);
    if (longestGap && Math.max(lead, tail) > longestGap.days) longestGap = null;
  }

  // Length.
  const sized = mine.filter((r) => usablePages(r.pages));
  const bySize = [...sized].sort((a, b) => b.pages! - a.pages! || a.id - b.id);

  // Genre, and how it moved against everything read before.
  const now = genreShares(mine);
  const before = genreShares(others);
  const genreCounts = [...now.counts]
    .map(([genre, count]) => ({ genre, count }))
    .sort((a, b) => b.count - a.count);
  let shift: YearReviewData['genres']['shift'] = null;
  if (now.classified >= 5 && before.classified >= MIN_HISTORY) {
    let growth = SHIFT_POINTS / 100;
    for (const { genre, count } of genreCounts) {
      if (count < 2) continue;
      const share = count / now.classified;
      const old = (before.counts.get(genre) ?? 0) / before.classified;
      if (share - old >= growth) {
        growth = share - old;
        shift = { genre, before: Math.round(old * 100), now: Math.round(share * 100) };
      }
    }
  }

  // Authors. Anyone on another read or abandoned book, dated or not, has been met before.
  const byAuthor = new Map<string, YearRow[]>();
  for (const r of mine) {
    const key = authorKey(r.author);
    if (key) byAuthor.set(key, [...(byAuthor.get(key) ?? []), r]);
  }
  const met = new Set(
    rows
      .filter((r) => !inYear.has(r.id) && (r.shelf === 'read' || r.shelf === 'did-not-finish'))
      .filter((r) => r.dateRead === null || r.dateRead < `${year}-01-01`)
      .map((r) => authorKey(r.author))
  );
  const most = Math.max(0, ...[...byAuthor.values()].map((rs) => rs.length));
  const topAuthors = [...byAuthor.values()].filter((rs) => rs.length === most && most >= 2);
  const fresh = [...byAuthor.entries()].filter(([key]) => !met.has(key)).flatMap(([, rs]) => rs);
  const freshBest = fresh.filter((r) => (r.rating ?? 0) >= LOVED_MIN).sort(byRatingThenPages)[0];
  const knowsHistory = others.length >= MIN_HISTORY;

  // Time spent in the library first. Imports can carry an added date later than the read date.
  const waited = mine
    .filter((r) => r.dateAdded !== null && r.dateAdded <= r.dateRead! && !bulk.has(r.dateRead!))
    .map((r) => ({ book_id: r.id, days: days(r.dateAdded!, r.dateRead!) }))
    .sort((a, b) => b.days - a.days || a.book_id - b.book_id)[0];

  // Publication years.
  const dated = mine
    .filter((r) => r.yearPublished !== null && r.yearPublished !== 0 && r.yearPublished <= year)
    .sort((a, b) => a.yearPublished! - b.yearPublished! || a.id - b.id);

  // Ratings.
  const rated = mine.filter((r) => r.rating !== null);
  const otherRatings = others.filter((r) => r.rating !== null).map((r) => r.rating!);
  const lowest = [...rated].sort((a, b) => a.rating! - b.rating! || a.id - b.id);
  const loneLowest =
    lowest.length >= 4 && lowest[0].rating! <= 2.5 && lowest[0].rating! < lowest[1].rating!
      ? lowest[0].id
      : null;

  const ranked = [...rated].sort(byRatingThenPages);
  const loved = ranked.filter((r) => r.rating! >= LOVED_MIN);
  const liked = ranked.filter((r) => r.rating! >= LIKED_MIN);
  const shortlist = (loved.length >= 2 ? loved : liked).slice(0, SHORTLIST);

  let words: YearReviewData['words'] = null;
  for (const r of ranked) {
    const quote = quoteFrom(r.review);
    if (quote) {
      words = { book_id: r.id, ...quote };
      break;
    }
  }

  const previous = read.filter((r) => r.dateRead?.slice(0, 4) === String(year - 1));
  // A bulk-dated day in either year, or more undated books than dated ones last year, and the
  // comparison would be made up.
  const comparable =
    previous.length >= MIN_LAST_YEAR && bulkDays.length === 0 && bulkDates(previous).length === 0;

  const toRead = rows.filter((r) => r.shelf === 'to-read');
  const oldestWaiting = toRead
    .filter((r) => r.dateAdded !== null && r.dateAdded <= today)
    .sort((a, b) => a.dateAdded!.localeCompare(b.dateAdded!) || a.id - b.id)[0];

  const undated = read
    .filter((r) => r.dateRead === null)
    .sort((a, b) => {
      const inA = a.dateAdded?.slice(0, 4) === String(year);
      const inB = b.dateAdded?.slice(0, 4) === String(year);
      return Number(inB) - Number(inA) || b.id - a.id;
    });

  return {
    year,
    today,
    complete: today > `${year}-12-31`,
    books: mine.map(toBook),
    last_year: comparable && undated.length <= previous.length ? previous.length : null,
    goals,
    ends,
    months: { counts, busiest, longest_gap: longestGap },
    pages: {
      total: sized.reduce((s, r) => s + r.pages!, 0),
      known: sized.length,
      longest_id: bySize[0]?.id ?? null,
      shortest_id: bySize.length > 1 ? bySize[bySize.length - 1].id : null,
    },
    genres: { counts: genreCounts, unknown: mine.length - now.classified, shift },
    authors: {
      distinct: byAuthor.size,
      top: topAuthors.map((rs) => ({
        name: rs[0].author!,
        count: rs.length,
        book_ids: rs.map((r) => r.id),
      })),
      new_count: knowsHistory ? new Set(fresh.map((r) => authorKey(r.author))).size : null,
      new_best:
        knowsHistory && freshBest ? { name: freshBest.author!, book_id: freshBest.id } : null,
    },
    wait: waited && waited.days >= MIN_WAIT_DAYS ? waited : null,
    added_before_year: mine.filter((r) => r.dateAdded !== null && r.dateAdded < `${year}-01-01`)
      .length,
    published:
      dated.length >= 2
        ? {
            oldest_id: dated[0].id,
            newest_id: dated[dated.length - 1].id,
            known: dated.length,
          }
        : null,
    ratings: {
      rated: rated.length,
      mean: rated.length ? round2(mean(rated.map((r) => r.rating!))) : null,
      mean_before: otherRatings.length >= MIN_HISTORY ? round2(mean(otherRatings)) : null,
      five_star: rated.filter((r) => r.rating === 5).length,
      lowest_id: loneLowest,
    },
    words,
    shortlist: shortlist.map((r) => r.id),
    to_read: {
      count: toRead.length,
      oldest: oldestWaiting
        ? {
            title: shortTitle(oldestWaiting.title),
            author: oldestWaiting.author,
            date_added: oldestWaiting.dateAdded!,
          }
        : null,
    },
    undated: {
      count: undated.length,
      books: undated.slice(0, UNDATED_LIMIT).map((r) => ({
        id: r.id,
        title: r.title,
        author: r.author,
        cover_url: r.coverUrl,
        date_added: r.dateAdded,
      })),
    },
  };
}

/** Every book of one user. raw_response is left out on purpose: it can be large. */
export async function loadYearRows(db: Db, userId: string): Promise<YearRow[]> {
  const rows = await db
    .select({
      book: schema.books,
      subjects: schema.enrichment.subjects,
      coverUrl: schema.enrichment.coverUrl,
    })
    .from(schema.books)
    .leftJoin(schema.enrichment, eq(schema.enrichment.bookId, schema.books.id))
    .where(eq(schema.books.userId, userId))
    .orderBy(asc(schema.books.id));

  return rows.map(({ book: b, subjects, coverUrl }) => ({
    id: b.id,
    title: b.title,
    author: b.author?.trim() || null,
    shelf: b.exclusiveShelf,
    dateRead: b.dateRead,
    dateAdded: b.dateAdded,
    pages: b.pageCount,
    yearPublished: b.yearPublished,
    rating: effectiveRating(b.appRating, b.goodreadsRating),
    isFavorite: b.isFavorite,
    review: b.appReview,
    coverUrl: coverUrl || null,
    genre: genreOf(subjects as string[] | null),
  }));
}

/** Set finish dates on read-shelf books. Returns the ids that belonged to the user. */
export async function saveFinishDates(
  db: Db,
  userId: string,
  dates: { id: number; date_read: string }[]
): Promise<number[]> {
  return db.transaction(async (tx) => {
    const owned = await tx
      .select({ id: schema.books.id })
      .from(schema.books)
      .where(
        and(
          eq(schema.books.userId, userId),
          eq(schema.books.exclusiveShelf, 'read'),
          inArray(
            schema.books.id,
            dates.map((d) => d.id)
          )
        )
      );
    const ids = new Set(owned.map((b) => b.id));
    for (const d of dates) {
      if (!ids.has(d.id)) continue;
      // feedback_updated_at stays put: a date is not taste, and bumping it would hold
      // recommendations behind a paid profile update.
      await tx
        .update(schema.books)
        .set({ dateRead: d.date_read })
        .where(and(eq(schema.books.id, d.id), eq(schema.books.userId, userId)));
    }
    return [...ids];
  });
}
