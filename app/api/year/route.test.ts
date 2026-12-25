import { afterEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { loadSeed, makeTestDb } from '@/lib/server/__tests__/helpers/pglite';
import { setupTestEnv } from '@/lib/server/__tests__/helpers/testEnv';
import { _setDbForTests, schema, type Db } from '@/lib/server/db';
import { PATCH as MOVE } from '../books/[id]/shelf/route';
import { GET as GOALS } from '../goals/route';
import { PATCH } from './dates/route';
import { GET } from './route';

setupTestEnv();
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function withDb(fn: (db: Db) => Promise<void>): Promise<void> {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const { db, close } = await makeTestDb();
  try {
    _setDbForTests(db);
    await fn(db);
  } finally {
    _setDbForTests(null);
    await close();
  }
}

/** Freezes the date only, so the database driver's timers keep running. */
const at = (iso: string) => vi.useFakeTimers({ now: new Date(iso), toFake: ['Date'] });
const get = (qs = '') => GET(new Request(`http://test/api/year${qs}`));
const send = (body: unknown) =>
  new Request('http://test/x', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const book = (id: number, over: Record<string, unknown> = {}) => ({
  id,
  user_id: 'local',
  title: `Book ${id}`,
  author: 'Le Guin',
  exclusive_shelf: 'read',
  goodreads_rating: 4,
  source: 'test',
  page_count: 300,
  date_read: '2026-05-05',
  ...over,
});

describe('GET /api/year', () => {
  it('returns only the caller\u2019s books, with goals counted as the goals page counts them', async () => {
    await withDb(async (db) => {
      at('2026-12-24T15:00:00Z');
      await loadSeed(db, {
        books: [
          book(1, { app_rating: 4.5 }),
          book(2, { user_id: 'someone-else' }),
          book(3, { date_read: null }),
          book(4, { exclusive_shelf: 'to-read', date_read: null, date_added: '2024-01-01' }),
        ],
        enrichment: [
          {
            book_id: 1,
            resolution_confidence: 1,
            subjects: ['Fiction', 'Science fiction'],
            cover_url: 'https://covers.openlibrary.org/b/id/1-M.jpg',
          },
        ],
      });
      await db
        .insert(schema.readingGoals)
        .values({ userId: 'local', year: 2026, kind: 'books', target: 10 });

      const res = await get('?today=2026-12-24');
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.year).toBe(2026);
      expect(body.books).toEqual([
        {
          id: 1,
          title: 'Book 1',
          author: 'Le Guin',
          date_read: '2026-05-05',
          date_added: null,
          pages: 300,
          year_published: null,
          rating: 4.5,
          genre: 'scifi',
          cover_url: 'https://covers.openlibrary.org/b/id/1-M.jpg',
        },
      ]);
      expect(body.undated.count).toBe(1);
      expect(body.to_read).toMatchObject({ count: 1, oldest: { title: 'Book 4' } });
      const goals = await (await GOALS(new Request('http://test/api/goals?year=2026'))).json();
      expect(body.goals[0].progress).toBe(goals.goals[0].progress);
      expect(body.books).toHaveLength(goals.stats.books);
    });
  });

  it('stays on the old year through January and rejects a bad year', async () => {
    await withDb(async () => {
      at('2027-01-09T12:00:00Z');
      expect((await (await get('?today=2027-01-09')).json()).year).toBe(2026);
      expect((await (await get()).json()).year).toBe(2026);
      expect((await get('?year=nope')).status).toBe(422);
    });
  });

  it('believes a local date only within a day of UTC', async () => {
    await withDb(async () => {
      // 8 PM on New Year's Eve in New York.
      at('2027-01-01T01:00:00Z');
      expect((await (await get('?today=2026-12-31')).json()).today).toBe('2026-12-31');
      expect((await (await get('?today=2020-01-01')).json()).today).toBe('2027-01-01');
      expect((await (await get('?today=2026-02-30')).json()).today).toBe('2027-01-01');
    });
  });
});

describe('a book finished on New Year\u2019s Eve', () => {
  const move = (body: unknown) => MOVE(send(body), { params: Promise.resolve({ id: '1' }) });

  it('is filed under the reader\u2019s date, not UTC\u2019s', async () => {
    await withDb(async (db) => {
      at('2027-01-01T01:00:00Z');
      await loadSeed(db, {
        books: [book(1, { exclusive_shelf: 'currently-reading', date_read: null })],
      });
      const res = await move({ shelf: 'read', today: '2026-12-31' });
      expect((await res.json()).date_read).toBe('2026-12-31');
      expect((await (await get('?year=2026&today=2026-12-31')).json()).books).toHaveLength(1);
    });
  });

  it('falls back to UTC for an older client or a wrong clock', async () => {
    await withDb(async (db) => {
      at('2027-01-01T01:00:00Z');
      await loadSeed(db, {
        books: [book(1, { exclusive_shelf: 'currently-reading', date_read: null })],
      });
      const res = await move({ shelf: 'read', today: '1999-12-31' });
      expect((await res.json()).date_read).toBe('2027-01-01');
    });
  });
});

describe('PATCH /api/year/dates', () => {
  it('dates only the caller\u2019s read books and leaves the profile clean', async () => {
    await withDb(async (db) => {
      at('2026-12-24T15:00:00Z');
      await loadSeed(db, {
        books: [
          book(1, { date_read: null }),
          book(2, { date_read: null, user_id: 'someone-else' }),
          book(3, { date_read: null, exclusive_shelf: 'to-read' }),
        ],
      });
      const res = await PATCH(
        send({ dates: [1, 2, 3].map((id) => ({ id, date_read: '2026-04-01' })) })
      );
      expect(await res.json()).toEqual({ saved: [1] });
      const rows = await db.select().from(schema.books).orderBy(schema.books.id);
      expect(rows.map((r) => r.dateRead)).toEqual(['2026-04-01', null, null]);
      expect(rows[0].feedbackUpdatedAt).toBeNull();
    });
  });

  it('refuses unreal, future and foreign dates without changing anything', async () => {
    await withDb(async (db) => {
      at('2026-12-24T15:00:00Z');
      await loadSeed(db, { books: [book(1, { date_read: null }), book(2, { user_id: 'other' })] });
      const tryDate = (id: number, date_read: string) =>
        PATCH(send({ dates: [{ id, date_read }] }));
      expect((await tryDate(1, '2026-02-30')).status).toBe(422);
      expect((await tryDate(1, '2026-12-26')).status).toBe(422);
      expect((await tryDate(1, '0202-01-01')).status).toBe(422);
      expect((await tryDate(2, '2026-01-01')).status).toBe(404);
      expect((await PATCH(send({ dates: [] }))).status).toBe(422);
      const [b] = await db.select().from(schema.books).where(eq(schema.books.id, 1));
      expect(b.dateRead).toBeNull();
    });
  });
});
