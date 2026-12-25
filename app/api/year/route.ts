import { after } from 'next/server';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { withApi, ApiError } from '@/lib/server/http';
import { getDb, schema } from '@/lib/server/db';
import { countForGoal, loadReadRows, type GoalKind } from '@/lib/server/goals';
import { localDateOrToday } from '@/lib/server/localDate';
import { findMissingPages, missingPageIds } from '@/lib/server/yearPages';
import { buildYearReview, loadYearRows } from '@/lib/server/yearReview';
import { reviewYear } from '@/lib/yearReview';

const Query = z.object({
  year: z.coerce.number().int().min(1900).max(2200).optional(),
  today: z.string().optional(),
});

/** One reader's year. No Claude call, and nothing is written. */
export const GET = withApi('/api/year', async (req, ctx) => {
  const parsed = Query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) {
    throw new ApiError(
      422,
      `validation error: ${parsed.error.issues[0]?.message ?? 'invalid year'}`
    );
  }
  const today = localDateOrToday(parsed.data.today);
  const year = parsed.data.year ?? reviewYear(today);

  const db = getDb();
  const userId = ctx.user.userId;
  const rows = await loadYearRows(db, userId);
  const goalRows = await db
    .select()
    .from(schema.readingGoals)
    .where(and(eq(schema.readingGoals.userId, userId), eq(schema.readingGoals.year, year)))
    .orderBy(asc(schema.readingGoals.kind), asc(schema.readingGoals.id));
  const readRows = goalRows.length ? await loadReadRows(db, userId) : [];
  ctx.timer.mark('db');

  const lengths = await findMissingPages(db, missingPageIds(rows, year), {
    keepAlive: (rest) => {
      try {
        after(() => rest);
      } catch {
        // Outside a request scope (a unit test calling the handler): nothing to keep alive.
      }
    },
  });
  ctx.timer.mark('pages');

  return Response.json(
    buildYearReview({
      rows: rows.map((r) => (lengths.has(r.id) ? { ...r, pages: lengths.get(r.id)! } : r)),
      year,
      today,
      goals: goalRows.map((g) => {
        const { progress } = countForGoal(readRows, {
          year: g.year,
          kind: g.kind as GoalKind,
          subject: g.subject,
          target: g.target,
        });
        return {
          kind: g.kind as GoalKind,
          subject: g.subject,
          target: g.target,
          progress,
          done: progress >= g.target,
        };
      }),
    })
  );
});
