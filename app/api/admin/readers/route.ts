import { withApi } from '@/lib/server/http';
import { getDb } from '@/lib/server/db';
import { buildReadersReport, fetchSignIns } from '@/lib/server/adminReaders';

/** Readers view: per-reader setup, counts and last activity, plus an overall summary. */
export const GET = withApi(
  '/api/admin/readers',
  async (_req, ctx) => {
    const signIns = await fetchSignIns();
    ctx.timer.mark('gotrue');
    const report = await buildReadersReport(getDb(), signIns);
    ctx.timer.mark('db');
    return Response.json(report);
  },
  { requireAdmin: true }
);
