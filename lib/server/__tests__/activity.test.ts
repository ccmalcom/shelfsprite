import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { makeTestDb } from './helpers/pglite';
import { setupTestEnv } from './helpers/testEnv';
import { _setDbForTests, schema, type Db } from '../db';
import { withApi } from '../http';
import {
  ACTIONS,
  VISIT_ACTION,
  _resetActivityMemoForTests,
  _setActivitySchedulerForTests,
  classifyRequest,
  labelFor,
  writeActivity,
} from '../activity';
import { deleteAccountRows } from '../purge';

setupTestEnv();

let pending: Array<() => Promise<void>> = [];
beforeEach(() => {
  pending = [];
  _resetActivityMemoForTests();
  _setActivitySchedulerForTests((task) => pending.push(task));
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  _setActivitySchedulerForTests(null);
  vi.restoreAllMocks();
});

async function flush(): Promise<void> {
  const tasks = pending;
  pending = [];
  for (const t of tasks) await t();
}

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

const rows = (db: Db) => db.select().from(schema.activityEvents).orderBy(schema.activityEvents.id);

describe('classifyRequest', () => {
  const base = { userId: 'sb-1', status: 200 };

  it('names an allowlisted action', () => {
    expect(classifyRequest({ ...base, method: 'PATCH', route: '/api/books/[id]/feedback' })).toBe(
      'book_rated'
    );
  });

  it('treats any other signed-in request as a visit', () => {
    expect(classifyRequest({ ...base, method: 'GET', route: '/api/library' })).toBe(VISIT_ACTION);
  });

  it('records nothing for failures, anonymous callers, admin routes or account deletion', () => {
    expect(classifyRequest({ ...base, status: 422, method: 'POST', route: '/api/books' })).toBe(
      null
    );
    expect(
      classifyRequest({ userId: 'anonymous', status: 200, method: 'POST', route: '/api/books' })
    ).toBe(null);
    expect(classifyRequest({ userId: undefined, status: 200, method: 'GET', route: '/x' })).toBe(
      null
    );
    expect(classifyRequest({ ...base, method: 'GET', route: '/api/admin/readers' })).toBe(null);
    expect(classifyRequest({ ...base, method: 'DELETE', route: '/api/account' })).toBe(null);
  });

  it('labels stored actions, falling back to the stored name', () => {
    expect(labelFor('csv_imported')).toBe('Imported a CSV');
    expect(labelFor(VISIT_ACTION)).toBe('Opened the app');
    expect(labelFor('retired_action')).toBe('retired_action');
  });
});

describe('ACTIONS allowlist', () => {
  // A key that matches no handler would silently never record. Pin every key to a real
  // withApi(...) call with the same method and route name.
  it.each(Object.keys(ACTIONS))('%s is a real route handler', (key) => {
    const [method, route] = key.split(' ');
    const file = path.resolve(__dirname, '../../../app', route.slice(1), 'route.ts');
    const src = readFileSync(file, 'utf8');
    const pattern = new RegExp(
      `export const ${method} = withApi\\(\\s*'${route.replace(/[[\]/]/g, '\\$&')}'`
    );
    expect(src).toMatch(pattern);
  });
});

describe('withApi activity recording', () => {
  it('writes an action row for a successful allowlisted request', async () => {
    await withDb(async (db) => {
      const handler = withApi('/api/books', async () => Response.json({}, { status: 201 }));
      await handler(new Request('http://x/api/books', { method: 'POST' }));
      await flush();
      const got = await rows(db);
      expect(got.map((r) => [r.userId, r.action])).toEqual([['local', 'book_added']]);
    });
  });

  it('writes nothing for a failed request', async () => {
    await withDb(async (db) => {
      const handler = withApi('/api/books', async () => Response.json({}, { status: 422 }));
      await handler(new Request('http://x/api/books', { method: 'POST' }));
      await flush();
      expect(await rows(db)).toEqual([]);
    });
  });

  it('writes one visit per reader per gap', async () => {
    await withDb(async (db) => {
      const handler = withApi('/api/library', async () => Response.json([]));
      await handler(new Request('http://x/api/library'));
      await handler(new Request('http://x/api/library'));
      await flush();
      expect((await rows(db)).map((r) => r.action)).toEqual([VISIT_ACTION]);
    });
  });

  it('never fails the request when the write fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // No test DB: getDb() throws inside the scheduled task.
    const handler = withApi('/api/books', async () => Response.json({}, { status: 201 }));
    const res = await handler(new Request('http://x/api/books', { method: 'POST' }));
    expect(res.status).toBe(201);
    await flush();
    expect(warn).toHaveBeenCalledOnce();
  });

  it('drops the event quietly when after() is unavailable', async () => {
    _setActivitySchedulerForTests(() => {
      throw new Error('`after` was called outside a request scope');
    });
    const handler = withApi('/api/books', async () => Response.json({}, { status: 201 }));
    const res = await handler(new Request('http://x/api/books', { method: 'POST' }));
    expect(res.status).toBe(201);
  });
});

describe('writeActivity', () => {
  it('skips a visit when the reader already has a recent row, even from another instance', async () => {
    await withDb(async (db) => {
      await writeActivity(db, 'sb-1', 'book_rated');
      await writeActivity(db, 'sb-1', VISIT_ACTION);
      await writeActivity(db, 'sb-2', VISIT_ACTION);
      expect((await rows(db)).map((r) => [r.userId, r.action])).toEqual([
        ['sb-1', 'book_rated'],
        ['sb-2', VISIT_ACTION],
      ]);
    });
  });

  it('writes a visit once the last row is older than the gap', async () => {
    await withDb(async (db) => {
      await db
        .insert(schema.activityEvents)
        .values({ userId: 'sb-1', action: VISIT_ACTION, createdAt: '2026-01-01 09:00:00' });
      await writeActivity(db, 'sb-1', VISIT_ACTION);
      expect(await rows(db)).toHaveLength(2);
    });
  });
});

describe('account deletion', () => {
  it('removes the reader’s activity and nobody else’s', async () => {
    await withDb(async (db) => {
      await writeActivity(db, 'sb-1', 'book_rated');
      await writeActivity(db, 'sb-2', 'book_rated');
      await db.transaction((tx) => deleteAccountRows(tx, 'sb-1'));
      expect((await rows(db)).map((r) => r.userId)).toEqual(['sb-2']);
    });
  });
});
