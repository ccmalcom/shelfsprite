import { z } from 'zod';
import { withApi, ApiError } from '@/lib/server/http';
import { getDb } from '@/lib/server/db';
import { localDateOrToday } from '@/lib/server/localDate';
import { isCalendarDate } from '@/lib/server/titles';
import { saveFinishDates } from '@/lib/server/yearReview';

const Body = z.object({
  today: z.string().nullish(),
  dates: z
    .array(z.object({ id: z.number().int().positive(), date_read: z.string() }))
    .min(1)
    .max(100),
});

/**
 * Set the finish date on read books. The page offers it for books without one, and a second pick
 * corrects the first, so an existing date is replaced.
 */
export const PATCH = withApi('/api/year/dates', async (req, ctx) => {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    throw new ApiError(
      422,
      `validation error: ${parsed.error.issues[0]?.message ?? 'invalid body'}`
    );
  }
  const today = localDateOrToday(parsed.data.today);
  for (const d of parsed.data.dates) {
    if (!isCalendarDate(d.date_read) || d.date_read < '1900-01-01') {
      throw new ApiError(422, 'date_read must be a real date.');
    }
    if (d.date_read > today) throw new ApiError(422, 'A finish date cannot be in the future.');
  }
  const saved = await saveFinishDates(getDb(), ctx.user.userId, parsed.data.dates);
  ctx.timer.mark('db');
  if (saved.length === 0) throw new ApiError(404, 'No such books on your read shelf.');
  return Response.json({ saved });
});
