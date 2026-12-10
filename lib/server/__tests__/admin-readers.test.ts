import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { makeTestDb } from './helpers/pglite';
import { setupTestEnv } from './helpers/testEnv';
import { _setDbForTests, schema, type Db } from '../db';
import {
  _setReaderSignInsForTests,
  buildReadersReport,
  getHiddenReaders,
  listActivity,
  setReaderHidden,
} from '../adminReaders';
import { _setActivitySchedulerForTests } from '../activity';
import { GET as readersRoute } from '../../../app/api/admin/readers/route';
import { GET as activityRoute } from '../../../app/api/admin/activity/route';
import { PUT as hiddenRoute } from '../../../app/api/admin/readers/hidden/route';
import { POST as deleteRoute } from '../../../app/api/admin/readers/delete/route';
import { _setDeleteUserForTests } from '../invites';
import { SupabaseAdminError } from '../supabaseAdmin';

setupTestEnv();
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  // Keep the admin's own requests in these tests out of the log.
  _setActivitySchedulerForTests(() => {});
});
afterEach(() => {
  _setReaderSignInsForTests(null);
  _setDeleteUserForTests(null);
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

describe('hidden readers', () => {
  it('leaves hidden readers out of the summary but keeps them in the list, flagged', async () => {
    await withDb(async (db) => {
      await seed(db);
      expect(await setReaderHidden(db, 'sb-bo', true)).toEqual(['sb-bo']);
      const report = await buildReadersReport(db, null, NOW);
      expect(report.readers.find((r) => r.user_id === 'sb-bo')?.hidden).toBe(true);
      expect(report.readers.find((r) => r.user_id === 'sb-ana')?.hidden).toBe(false);
      expect(report.summary).toMatchObject({ readers: 1, hidden: 1, signed_in: 1 });

      expect(await setReaderHidden(db, 'sb-bo', false)).toEqual([]);
      const after = await buildReadersReport(db, null, NOW);
      expect(after.summary).toMatchObject({ readers: 2, hidden: 0 });
    });
  });

  it('reads a malformed stored value as nothing hidden', async () => {
    await withDb(async (db) => {
      await db.execute(
        `insert into app_config (key, value) values ('admin_hidden_readers', '{"x": 1}'::jsonb)`
      );
      expect([...(await getHiddenReaders(db))]).toEqual([]);
    });
  });

  it('drops hidden readers from the shared feed unless asked, but not from their own', async () => {
    await withDb(async (db) => {
      await seed(db);
      await setReaderHidden(db, 'sb-ana', true);
      expect((await listActivity(db, { limit: 50, offset: 0 })).total).toBe(0);
      expect((await listActivity(db, { includeHidden: true, limit: 50, offset: 0 })).total).toBe(4);
      expect((await listActivity(db, { userId: 'sb-ana', limit: 50, offset: 0 })).total).toBe(4);
    });
  });

  it('names an uninvited account by its Supabase email instead of its id', async () => {
    await withDb(async (db) => {
      await seed(db);
      await db.insert(schema.books).values({
        userId: 'sb-stray',
        source: 'goodreads',
        title: 'S',
        goodreadsRating: 0,
      });
      const report = await buildReadersReport(
        db,
        [{ id: 'sb-stray', email: 'qa@example.com', last_sign_in_at: null }],
        NOW
      );
      const stray = report.readers.find((r) => r.user_id === 'sb-stray');
      expect(stray).toMatchObject({ email: 'qa@example.com', status: null, is_admin: false });
    });
  });

  it('lets the admin hide and unhide through the route', async () => {
    await withDb(async () => {
      const put = (body: unknown) =>
        hiddenRoute(
          new Request('http://test/api/admin/readers/hidden', {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          })
        );
      const res = await put({ user_id: 'sb-x', hidden: true });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ hidden_user_ids: ['sb-x'] });
      expect(await (await put({ user_id: 'sb-x', hidden: false })).json()).toEqual({
        hidden_user_ids: [],
      });
      expect((await put({ user_id: '', hidden: true })).status).toBe(422);
    });
  });
});

describe('deleting a reader', () => {
  const del = (userId: string) =>
    deleteRoute(
      new Request('http://test/api/admin/readers/delete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ user_id: userId }),
      })
    );

  async function seedStray(db: Db): Promise<void> {
    await db.insert(schema.books).values({
      userId: 'sb-stray',
      source: 'goodreads',
      title: 'S',
      goodreadsRating: 0,
    });
    await db.insert(schema.activityEvents).values({
      userId: 'sb-stray',
      action: 'book_rated',
      createdAt: '2026-12-10 09:00:00',
    });
    await setReaderHidden(db, 'sb-stray', true);
  }

  it('deletes an uninvited account from Supabase and the database', async () => {
    await withDb(async (db) => {
      await seed(db);
      await seedStray(db);
      _setReaderSignInsForTests(async () => [
        { id: 'sb-stray', email: 'qa@example.com', last_sign_in_at: null },
      ]);
      const deleted: string[] = [];
      _setDeleteUserForTests(async (id) => {
        deleted.push(id);
      });

      const res = await del('sb-stray');
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ user_id: 'sb-stray', deleted: true });
      expect(deleted).toEqual(['sb-stray']);
      const report = await buildReadersReport(db, null, NOW);
      expect(report.readers.some((r) => r.user_id === 'sb-stray')).toBe(false);
      expect((await listActivity(db, { userId: 'sb-stray', limit: 50, offset: 0 })).total).toBe(0);
      expect([...(await getHiddenReaders(db))]).toEqual([]);
    });
  });

  it('finishes the purge when the Supabase account is already gone', async () => {
    await withDb(async (db) => {
      await seed(db);
      await seedStray(db);
      _setReaderSignInsForTests(async () => []);
      _setDeleteUserForTests(async () => {
        throw new SupabaseAdminError('Supabase admin DELETE /admin/users/sb-stray -> 404', 404);
      });
      expect((await del('sb-stray')).status).toBe(200);
      const report = await buildReadersReport(db, null, NOW);
      expect(report.readers.some((r) => r.user_id === 'sb-stray')).toBe(false);
    });
  });

  it('revokes an invited reader, as the Users tab does', async () => {
    await withDb(async (db) => {
      await seed(db);
      _setDeleteUserForTests(async () => {});
      expect((await del('sb-ana')).status).toBe(200);
      const [row] = await db
        .select({ status: schema.invites.status })
        .from(schema.invites)
        .where(eq(schema.invites.supabaseUserId, 'sb-ana'));
      expect(row?.status).toBe('revoked');
      const report = await buildReadersReport(db, null, NOW);
      expect(report.readers.some((r) => r.user_id === 'sb-ana')).toBe(false);
    });
  });

  it('refuses admins, the caller, and readers with no account', async () => {
    await withDb(async (db) => {
      await seed(db);
      await seedStray(db);
      const deleteUser = vi.fn(async () => {});
      _setDeleteUserForTests(deleteUser);
      _setReaderSignInsForTests(async () => [
        { id: 'sb-stray', email: 'admin@example.com', last_sign_in_at: null },
      ]);
      expect((await del('sb-admin')).status).toBe(422);
      expect((await del('sb-stray')).status).toBe(422);
      expect((await del('local')).status).toBe(422);
      expect((await del('invite:3')).status).toBe(422);
      expect(deleteUser).not.toHaveBeenCalled();
    });
  });

  it('refuses an uninvited account when Supabase cannot be asked who it is', async () => {
    await withDb(async (db) => {
      await seed(db);
      await seedStray(db);
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      _setReaderSignInsForTests(async () => {
        throw new Error('down');
      });
      const deleteUser = vi.fn(async () => {});
      _setDeleteUserForTests(deleteUser);
      expect((await del('sb-stray')).status).toBe(502);
      expect(deleteUser).not.toHaveBeenCalled();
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
