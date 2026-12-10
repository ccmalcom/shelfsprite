import { z } from 'zod';
import { withApi, ApiError } from '@/lib/server/http';
import { getDb } from '@/lib/server/db';
import { setReaderHidden } from '@/lib/server/adminReaders';

const PutBody = z.object({ user_id: z.string().min(1).max(200), hidden: z.boolean() });

/**
 * Hide or unhide one reader in the Readers view, such as an admin's own test account. A view
 * filter only: nothing about the account or its data changes.
 */
export const PUT = withApi(
  '/api/admin/readers/hidden',
  async (req) => {
    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      throw new ApiError(422, 'request body must be JSON');
    }
    const parsed = PutBody.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(
        422,
        `validation error: ${parsed.error.issues[0]?.message ?? 'invalid body'}`
      );
    }
    const ids = await setReaderHidden(getDb(), parsed.data.user_id, parsed.data.hidden);
    return Response.json({ hidden_user_ids: ids });
  },
  { requireAdmin: true }
);
