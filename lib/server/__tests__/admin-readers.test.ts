import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { makeTestDb } from './helpers/pglite';
import { setupTestEnv } from './helpers/testEnv';
import { _setDbForTests, schema, type Db } from '../db';
import { _setReaderSignInsForTests, buildReadersReport, listActivity } from '../adminReaders';
import { _setActivitySchedulerForTests } from '../activity';
import { GET as readersRoute } from '../../../app/api/admin/readers/route';
import { GET as activityRoute } from '../../../app/api/admin/activity/route';

setupTestEnv();
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  // Keep the admin's own requests in these tests out of the log.
  _setActivitySchedulerForTests(() => {});
});
afterEach(() => {
  _setReaderSignInsForTests(null);
  _setActivitySchedulerForTests(null);
  vi.restoreAllMocks();
});

async function withDb(fn: (db: Db) => Promise<void>): Promise<void> {
  const { db, close } = await makeTestDb();
  try {
    _setDbForTests(db);
    await fn(db);
  } finally {
    _setDbForTests(null);
    await close();
  }
}

const NOW = new Date('2026-12-10T18:00:00Z');

async function seed(db: Db): Promise<void> {
  process.env.ADMIN_EMAILS = 'admin@example.com';
  await db.insert(schema.invites).values([
    {
      email: 'ana@example.com',
      invitedBy: 'admin',
      supabaseUserId: 'sb-ana',
      status: 'active',
      createdAt: '2026-12-01 10:00:00',
      acceptedAt: '2026-12-01 11:00:00',
    },
    {
      email: 'bo@example.com',
      invitedBy: 'admin',
      supabaseUserId: 'sb-bo',
      status: 'invited',
      createdAt: '2026-12-09 10:00:00',
    },
    {
      email: 'gone@example.com',
      invitedBy: 'admin',
      supabaseUserId: 'sb-gone',
      status: 'revoked',
      createdAt: '2026-11-01 10:00:00',
    },
    {
      email: 'admin@example.com',
      invitedBy: 'admin',
      supabaseUserId: 'sb-admin',
      status: 'active',
      createdAt: '2026-10-01 10:00:00',
    },
  ]);
  const book = { userId: 'sb-ana', source: 'goodreads', goodreadsRating: 0 };
  await db.insert(schema.books).values([
    { ...book, title: 'A', goodreadsRating: 4, exclusiveShelf: 'read' },
    { ...book, title: 'B', appRating: 3.5, appReview: 'Loved the middle', exclusiveShelf: 'read' },
    { ...book, title: 'C', exclusiveShelf: 'to-read', appReview: '   ' },
  ]);
  await db.insert(schema.userSettings).values({
    userId: 'sb-ana',
    anthropicApiKeyEncrypted: 'cipher',
    createdAt: '2026-12-01 11:05:00',
  });
  await db
    .insert(schema.profileMeta)
    .values({ userId: 'sb-ana', lastProfiledAt: '2026-12-02 09:00:00' });
  const rec = { userId: 'sb-ana', rank: 1, title: 'R', score: 1 };
  await db.insert(schema.recommendations).values([
    { ...rec, runId: 'run-1', status: 'accepted', createdAt: '2026-12-02 10:00:00' },
    { ...rec, runId: 'run-1', status: 'rejected', createdAt: '2026-12-02 10:00:00' },
    { ...rec, runId: 'run-2', status: 'served', createdAt: '2026-12-08 10:00:00' },
  ]);
  await db.insert(schema.activityEvents).values([
    { userId: 'sb-ana', action: 'visit', createdAt: '2026-12-09 08:00:00' },
    { userId: 'sb-ana', action: 'book_rated', createdAt: '2026-12-09 08:01:00' },
    { userId: 'sb-ana', action: 'book_rated', createdAt: '2026-12-10 12:00:00' },
    { userId: 'sb-ana', action: 'csv_imported', createdAt: '2026-11-01 12:00:00' },
    { userId: 'sb-admin', action: 'book_rated', createdAt: '2026-12-10 13:00:00' },
  ]);
}

describe('buildReadersReport', () => {
  it('reports each reader from existing rows and the activity log', async () => {
    await withDb(async (db) => {
      await seed(db);
      const report = await buildReadersReport(
        db,
        [{ id: 'sb-ana', email: 'ana@example.com', last_sign_in_at: '2026-12-10T12:30:00Z' }],
        NOW
      );

      // Most recently active first; the never-active invite last.
      expect(report.readers.map((r) => r.email)).toEqual([
        'admin@example.com',
        'ana@example.com',
        'bo@example.com',
      ]);
      const ana = report.readers[1];
      expect(ana).toMatchObject({
        user_id: 'sb-ana',
        status: 'active',
        is_admin: false,
        joined_at: '2026-12-01T11:00:00',
        last_sign_in_at: '2026-12-10T12:30:00',
        last_active_at: '2026-12-10T12:30:00',
        active_days_7d: 2,
        setup: {
          signed_in: true,
          api_key: true,
          books: true,
          profile_built: true,
          recommendations: true,
        },
        counts: {
          books: 3,
          to_read: 1,
          rated: 2,
          reviews: 1,
          recommendation_runs: 2,
          picks_kept: 1,
          picks_passed: 1,
          picks_already_read: 0,
        },
        // Last 30 days only, and visits are not actions.
        actions_30d: [{ action: 'book_rated', label: 'Rated or reviewed a book', count: 2 }],
      });

      const bo = report.readers[2];
      expect(bo.setup.signed_in).toBe(false);
      expect(bo.last_active_at).toBe(null);
      expect(report.readers[0].is_admin).toBe(true);
    });
  });

  it('summarises readers without the admin and without revoked readers', async () => {
    await withDb(async (db) => {
      await seed(db);
      const { summary } = await buildReadersReport(db, null, NOW);
      expect(summary).toMatchObject({
        readers: 2,
        signed_in: 1,
        active_7d: 1,
        funnel: { signed_in: 1, api_key: 1, books: 1, profile_built: 1, recommendations: 1 },
        actions_7d: [{ action: 'book_rated', label: 'Rated or reviewed a book', count: 2 }],
        logging_since: '2026-11-01T12:00:00',
        sign_ins_available: false,
      });
    });
  });
});

describe('listActivity', () => {
  it('leaves admins out of the shared feed and labels each row', async () => {
    await withDb(async (db) => {
      await seed(db);
      const feed = await listActivity(db, { limit: 2, offset: 0 });
      expect(feed.total).toBe(4);
      expect(feed.events.map((e) => [e.email, e.label, e.created_at])).toEqual([
        ['ana@example.com', 'Rated or reviewed a book', '2026-12-10T12:00:00'],
        ['ana@example.com', 'Rated or reviewed a book', '2026-12-09T08:01:00'],
      ]);
      const withAdmins = await listActivity(db, { includeAdmins: true, limit: 50, offset: 0 });
      expect(withAdmins.total).toBe(5);
      const adminOnly = await listActivity(db, { userId: 'sb-admin', limit: 50, offset: 0 });
      expect(adminOnly.total).toBe(1);
    });
  });
});

describe('admin reader routes', () => {
  it('serve the report and the feed to the (local) admin', async () => {
    await withDb(async (db) => {
      await seed(db);
      _setReaderSignInsForTests(async () => {
        throw new Error('no Supabase in local mode');
      });
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const res = await readersRoute(new Request('http://test/api/admin/readers'));
      expect(res.status).toBe(200);
      const body = (await res.json()) as { summary: { sign_ins_available: boolean } };
      expect(body.summary.sign_ins_available).toBe(false);

      const feed = await activityRoute(new Request('http://test/api/admin/activity?limit=1'));
      expect(feed.status).toBe(200);
      expect(await feed.json()).toMatchObject({ total: 4, limit: 1, offset: 0 });

      const bad = await activityRoute(new Request('http://test/api/admin/activity?limit=0'));
      expect(bad.status).toBe(422);
    });
  });
});
