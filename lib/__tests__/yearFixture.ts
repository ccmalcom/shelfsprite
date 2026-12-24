import type { YearBook, YearReviewData } from '@/lib/yearReview';

export function yearBook(id: number, over: Partial<YearBook> = {}): YearBook {
  return {
    id,
    title: `Book ${id}`,
    author: `Author ${id}`,
    date_read: `2026-${String(((id - 1) % 12) + 1).padStart(2, '0')}-10`,
    date_added: null,
    pages: 300,
    year_published: 2001,
    rating: 4,
    genre: 'fiction',
    cover_url: null,
    ...over,
  };
}

/** A year of `books`, with every optional fact missing unless given. */
export function yearData(books: YearBook[], over: Partial<YearReviewData> = {}): YearReviewData {
  const counts = Array.from(
    { length: 12 },
    (_, m) => books.filter((b) => Number(b.date_read.slice(5, 7)) === m + 1).length
  );
  return {
    year: 2026,
    today: '2026-12-24',
    complete: false,
    books,
    last_year: null,
    goals: [],
    ends: books.length ? { first_id: books[0].id, last_id: books[books.length - 1].id } : null,
    months: { counts, busiest: null, longest_gap: null },
    pages: { total: 0, known: 0, longest_id: null, shortest_id: null },
    genres: { counts: [], unknown: books.length, shift: null },
    authors: { distinct: books.length, top: [], new_count: null, new_best: null },
    added_before_year: 0,
    wait: null,
    published: null,
    ratings: { rated: 0, mean: null, mean_before: null, five_star: 0, lowest_id: null },
    words: null,
    shortlist: [],
    to_read: { count: 0, oldest: null },
    undated: { count: 0, books: [] },
    ...over,
  };
}
