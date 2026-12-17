/**
 * The reader's recommendation mix (#192): how far their book picks lean toward authors
 * already on their shelf, and whether a later book in a series they have started may
 * be suggested.
 *
 * Stored on user_directive.constraints next to the favorites, so it needs no column of
 * its own and travels with the record the Custom instructions card saves wholesale.
 * cleanDirectiveConstraints (directive.ts) stores only NON-DEFAULT values, so a missing
 * key means "balanced" / "continue series" and every existing record reads as today's
 * behavior. This module is the only reader of the stored shape.
 *
 * Book recommendations only: /discover answers a specific request and /similar a
 * specific book, so neither reads the mix.
 */
import { MAX_LIBRARY_AUTHOR_SHARE, MAX_PER_AUTHOR } from './recFilters';

export type AuthorVariety = 'familiar' | 'balanced' | 'new';

export interface RecMix {
  author_variety: AuthorVariety;
  continue_series: boolean;
}

export const DEFAULT_REC_MIX: RecMix = { author_variety: 'balanced', continue_series: true };

export function readRecMix(constraints: Record<string, unknown> | null | undefined): RecMix {
  const v = constraints?.author_variety;
  return {
    author_variety: v === 'familiar' || v === 'new' ? v : 'balanced',
    continue_series: constraints?.continue_series !== false,
  };
}

/** What each author-variety level changes in retrieval and the deck. */
export interface AuthorVarietyKnobs {
  /** Books per author allowed in the candidate pool (and so in the deck). */
  maxPerAuthor: number;
  /** Largest share of the pool and of the deck from authors already in the library. */
  libraryShare: number;
  /** Search the reader's most-read authors directly (metadataPool's author expansion). */
  searchLibraryAuthors: boolean;
  /** Push authors from the reader's last few decks behind everyone else. */
  skipRecentAuthors: boolean;
}

/** How many earlier decks count as "recent" for skipRecentAuthors. */
export const RECENT_DECKS = 3;

export function authorVarietyKnobs(variety: AuthorVariety): AuthorVarietyKnobs {
  switch (variety) {
    case 'new':
      // 0.1 of a ten-card deck is one card (capDeckLibraryAuthors floors at one).
      return {
        maxPerAuthor: 1,
        libraryShare: 0.1,
        searchLibraryAuthors: false,
        skipRecentAuthors: true,
      };
    case 'familiar':
      return {
        maxPerAuthor: MAX_PER_AUTHOR,
        libraryShare: 0.7,
        searchLibraryAuthors: true,
        skipRecentAuthors: false,
      };
    default:
      // Balanced is exactly the behavior before #192.
      return {
        maxPerAuthor: MAX_PER_AUTHOR,
        libraryShare: MAX_LIBRARY_AUTHOR_SHARE,
        searchLibraryAuthors: true,
        skipRecentAuthors: false,
      };
  }
}
