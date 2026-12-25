/**
 * Wire types for GET /api/year, shared by the route, the page and their tests.
 * Types and constants only: client code imports this, so nothing server-side belongs here.
 */
import type { GenreId } from './yearGenres';

/** One finished book, in the order it was finished. */
export interface YearBook {
  id: number;
  title: string;
  author: string | null;
  /** YYYY-MM-DD, always inside the year. */
  date_read: string;
  date_added: string | null;
  pages: number | null;
  year_published: number | null;
  rating: number | null;
  genre: GenreId;
  cover_url: string | null;
}

export interface YearGenreCount {
  genre: GenreId;
  count: number;
}

export interface YearGoal {
  kind: 'books' | 'genre' | 'new_authors' | 'pages';
  subject: string | null;
  target: number;
  progress: number;
  done: boolean;
}

export interface UndatedBook {
  id: number;
  title: string;
  author: string | null;
  cover_url: string | null;
  date_added: string | null;
}

export interface YearReviewData {
  year: number;
  /** The reader's local date the page was built for. */
  today: string;
  /** False while the year is still running. */
  complete: boolean;
  books: YearBook[];
  /** Books finished the year before; null when there are too few dated ones to compare with. */
  last_year: number | null;
  goals: YearGoal[];
  /** First and last finish; null when a bulk-dated day makes either of them arbitrary. */
  ends: { first_id: number; last_id: number } | null;
  months: {
    /** Twelve counts, January first. */
    counts: number[];
    /** 1 to 12, or null when months tie or a bulk-dated day decides it. */
    busiest: number | null;
    /** Null when the start or end of the year was a longer stretch than any between two books. */
    longest_gap: { days: number; from_id: number; to_id: number } | null;
  };
  pages: {
    total: number;
    /** Books whose length is known; `total` covers only these. */
    known: number;
    longest_id: number | null;
    shortest_id: number | null;
  };
  genres: {
    /** Largest first, `unknown` left out. */
    counts: YearGenreCount[];
    unknown: number;
    /** The genre that grew most against the rest of the read shelf, as whole percentages. */
    shift: { genre: GenreId; before: number; now: number } | null;
  };
  authors: {
    distinct: number;
    /** Whoever was read most, everyone tied for it included. Empty when nobody was read twice. */
    top: { name: string; count: number; book_ids: number[] }[];
    /** Null when the library holds too little history to call anyone new. */
    new_count: number | null;
    /** The new author whose book was rated highest. */
    new_best: { name: string; book_id: number } | null;
  };
  /** The finished book that had been in the library longest. */
  wait: { book_id: number; days: number } | null;
  /** Books already in the library before January 1. */
  added_before_year: number;
  published: { oldest_id: number; newest_id: number; known: number } | null;
  ratings: {
    rated: number;
    mean: number | null;
    /** Mean over every other rated read book; null when there are too few to compare with. */
    mean_before: number | null;
    five_star: number;
    lowest_id: number | null;
  };
  /** The reader's own words about one of the year's best books. */
  words: { book_id: number; text: string; cut: boolean } | null;
  /** Candidates for book of the year, best first. */
  shortlist: number[];
  to_read: {
    count: number;
    oldest: { title: string; author: string | null; date_added: string } | null;
  };
  /** Read books with no finish date, likeliest to belong to this year first. */
  undated: { count: number; books: UndatedBook[] };
}

/** Most undated books sent for the date fixer. */
export const UNDATED_LIMIT = 100;

/**
 * Which year the page is about: the one ending in December, and still that one through January,
 * when people look back. Takes the reader's local date, never UTC.
 */
export function reviewYear(localDate: string): number {
  const year = Number(localDate.slice(0, 4));
  return localDate.slice(5, 7) === '01' ? year - 1 : year;
}

/** December and January, when Home points at the page. */
export function inReviewSeason(localDate: string): boolean {
  const month = localDate.slice(5, 7);
  return month === '12' || month === '01';
}

/** The browser's calendar date. toISOString would give UTC, which is tomorrow in the evening. */
export function localIsoDate(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** localStorage flag: Home's banner shrinks to a link once the page has been opened. */
export const yearOpenedKey = (year: number) => `shelfsprite:year-opened:${year}`;
