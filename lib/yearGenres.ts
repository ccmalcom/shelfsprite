/**
 * The genre families the year page sorts a shelf into, and the one color each family owns.
 *
 * Shared by the server (which assigns a family from catalog subjects) and the client (which
 * paints spines with it), so it stays dependency-free. Catalog subjects are too noisy to show as
 * they are ("Ciencia-ficción", "New York Times bestseller", "Domestics"), hence a short fixed
 * list a reader would recognize.
 */
export const GENRE_IDS = [
  'scifi',
  'fantasy',
  'horror',
  'mystery',
  'romance',
  'historical',
  'fiction',
  'memoir',
  'nonfiction',
  'comics',
  'poetry',
  'unknown',
] as const;

export type GenreId = (typeof GENRE_IDS)[number];

interface GenreMeta {
  /** Sentence-case label, e.g. at the start of a line. */
  label: string;
  /** Lowercase form for the middle of a sentence. */
  inline: string;
  /** Cloth color. Every one clears 4.5:1 against SPINE_INK, pinned by yearGenres.test.ts. */
  color: string;
}

/** Ink for titles printed on a spine. */
export const SPINE_INK = '#1b1714';

export const GENRES: Record<GenreId, GenreMeta> = {
  scifi: { label: 'Science fiction', inline: 'science fiction', color: '#74aacb' },
  fantasy: { label: 'Fantasy and myth', inline: 'fantasy and myth', color: '#ab95d6' },
  horror: { label: 'Horror', inline: 'horror', color: '#df705b' },
  mystery: { label: 'Mystery and thrillers', inline: 'mysteries and thrillers', color: '#dba643' },
  romance: { label: 'Romance', inline: 'romance', color: '#eba3ae' },
  historical: { label: 'Historical fiction', inline: 'historical fiction', color: '#c79363' },
  fiction: { label: 'General fiction', inline: 'general fiction', color: '#e8dcc3' },
  memoir: { label: 'Memoir and biography', inline: 'memoir and biography', color: '#93bb90' },
  nonfiction: { label: 'Nonfiction', inline: 'nonfiction', color: '#55aca2' },
  comics: { label: 'Comics', inline: 'comics', color: '#f3946a' },
  poetry: { label: 'Poetry and plays', inline: 'poetry and plays', color: '#cbd280' },
  unknown: { label: 'No genre found', inline: 'no genre found', color: '#a1968b' },
};
