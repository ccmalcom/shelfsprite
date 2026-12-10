import { withApi, ApiError } from '@/lib/server/http';
import { getDb } from '@/lib/server/db';
import { listActivity } from '@/lib/server/adminReaders';

function intParam(raw: string | null, fallback: number, min: number, max: number): number {
  if (raw === null) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new ApiError(422, 'validation error: query parameter out of range');
  }
  return n;
}

/**
 * Reader activity feed, newest first. `include_admins=1` adds the admins' own rows and
 * `include_hidden=1` adds readers hidden from the Readers view.
 */
export const GET = withApi(
  '/api/admin/activity',
  async (req, ctx) => {
    const url = new URL(req.url);
    const limit = intParam(url.searchParams.get('limit'), 50, 1, 200);
    const offset = intParam(url.searchParams.get('offset'), 0, 0, Number.MAX_SAFE_INTEGER);
    const userId = url.searchParams.get('user_id') || null;
    const includeAdmins = url.searchParams.get('include_admins') === '1';
    const includeHidden = url.searchParams.get('include_hidden') === '1';

    const { events, total } = await listActivity(getDb(), {
      userId,
      includeAdmins,
      includeHidden,
      limit,
      offset,
    });
    ctx.timer.mark('db');
    return Response.json({ events, total, limit, offset });
  },
  { requireAdmin: true }
);
