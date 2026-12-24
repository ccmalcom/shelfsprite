import { afterEach, describe, expect, it, vi } from 'vitest';
import { findMissingPages, pagesFromRaw } from '../yearPages';
import { setRate } from '../catalog';
import { loadSeed, makeTestDb } from './helpers/pglite';
import { installHttpReplay } from './helpers/httpReplay';
import { setupTestEnv } from './helpers/testEnv';

setupTestEnv();
setRate(0);
afterEach(() => vi.restoreAllMocks());

const book = (id: number) => ({
  id,
  user_id: 'local',
  title: `Book ${id}`,
  exclusive_shelf: 'read',
  goodreads_rating: 0,
  source: 'test',
});
const match = (bookId: number, over: Record<string, unknown>) => ({
  book_id: bookId,
  resolution_confidence: 1,
  confidence_label: 'MANUAL',
  ...over,
});

describe('pagesFromRaw', () => {
  it('reads each catalog shape and refuses implausible counts', () => {
    expect(pagesFromRaw({ volumeInfo: { pageCount: 312 } })).toBe(312);
    expect(pagesFromRaw({ record: { number_of_pages: 208 } })).toBe(208);
    expect(pagesFromRaw({ number_of_pages_median: 400 })).toBe(400);
    expect(pagesFromRaw({ volumeInfo: { pageCount: 0 } })).toBeNull();
    expect(pagesFromRaw({ volumeInfo: { pageCount: 9000 } })).toBeNull();
    expect(pagesFromRaw(null)).toBeNull();
  });
});

describe('findMissingPages', () => {
  it('uses the saved match, then the catalog, and skips doubtful matches', async () => {
    const { db, close } = await makeTestDb();
    const restore = installHttpReplay({
      'https://openlibrary.org/works/OL1W/editions.json?limit=20': {
        status: 200,
        body: {
          entries: [
            { number_of_pages: 300 },
            { number_of_pages: 4 },
            {},
            { number_of_pages: 320 },
            { number_of_pages: 900 },
          ],
        },
      },
      'https://www.googleapis.com/books/v1/volumes/abc': {
        status: 200,
        body: { volumeInfo: { pageCount: 251 } },
      },
      'https://openlibrary.org/books/OL9M.json': { status: 404 },
    });
    try {
      await loadSeed(db, {
        books: [1, 2, 3, 4, 5, 6].map(book),
        enrichment: [
          match(1, { raw_response: { volumeInfo: { pageCount: 500 } } }),
          match(2, { resolved_source: 'openlibrary', resolved_id: '/works/OL1W' }),
          match(3, { resolved_source: 'googlebooks', resolved_id: 'abc' }),
          match(4, { resolved_source: 'openlibrary', resolved_id: '/books/OL9M' }),
          match(5, {
            confidence_label: 'LOW',
            raw_response: { volumeInfo: { pageCount: 700 } },
          }),
        ],
      });
      const found = await findMissingPages(db, [1, 2, 3, 4, 5, 6]);
      expect([...found].sort()).toEqual([
        [1, 500],
        [2, 320],
        [3, 251],
      ]);
    } finally {
      restore();
      await close();
    }
  });

  it('spends each visit\u2019s lookups on books nobody has asked about', async () => {
    const { db, close } = await makeTestDb();
    const ids = Array.from({ length: 30 }, (_, i) => i + 1);
    const restore = installHttpReplay(
      Object.fromEntries(
        ids.map((id) => [
          `https://www.googleapis.com/books/v1/volumes/v${id}`,
          // The first ones have no count, and must not use up the limit again next time.
          { status: 200, body: { volumeInfo: id <= 10 ? {} : { pageCount: 100 + id } } },
        ])
      )
    );
    try {
      await loadSeed(db, {
        books: ids.map(book),
        enrichment: ids.map((id) =>
          match(id, { resolved_source: 'googlebooks', resolved_id: `v${id}` })
        ),
      });
      expect((await findMissingPages(db, ids)).size).toBe(14);
      expect((await findMissingPages(db, ids)).size).toBe(20);
    } finally {
      restore();
      await close();
    }
  });

  it('answers at the deadline and hands the rest over to finish', async () => {
    const { db, close } = await makeTestDb();
    const original = globalThis.fetch;
    let release: () => void = () => {};
    globalThis.fetch = (() =>
      new Promise((resolve) => {
        release = () => resolve(new Response('{}'));
      })) as typeof fetch;
    try {
      await loadSeed(db, {
        books: [book(1)],
        enrichment: [match(1, { resolved_source: 'googlebooks', resolved_id: 'slow' })],
      });
      let rest: Promise<unknown> | null = null;
      const found = await findMissingPages(db, [1], {
        budgetMs: 40,
        keepAlive: (p) => {
          rest = p;
        },
      });
      expect(found.size).toBe(0);
      expect(rest).not.toBeNull();
      release();
      await rest;
    } finally {
      globalThis.fetch = original;
      await close();
    }
  });
});
