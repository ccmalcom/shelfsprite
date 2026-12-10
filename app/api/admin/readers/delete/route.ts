import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { withApi, ApiError } from '@/lib/server/http';
import { getDb, schema } from '@/lib/server/db';
import { isAdminEmail } from '@/lib/server/auth';
import { fetchSignIns, setReaderHidden } from '@/lib/server/adminReaders';
import { deleteUninvitedUser, InviteError, revokeUser } from '@/lib/server/invites';
import { SupabaseAdminError } from '@/lib/server/supabaseAdmin';

const Body = z.object({ user_id: z.string().min(1).max(200) });

/**
 * Permanently delete a reader from the Readers view: their Supabase account and every row of
 * their data. An invited reader goes through revokeUser, exactly as the Users tab's Revoke does;
 * an account with no invite row (made in the Supabase dashboard) goes through
 * deleteUninvitedUser. Admin accounts and the caller's own account are refused. The page asks
 * for confirmation first; this route does not, so it must stay admin-only.
 */
export const POST = withApi(
  '/api/admin/readers/delete',
  async (req, ctx) => {
    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      throw new ApiError(422, 'request body must be JSON');
    }
    const parsed = Body.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(
        422,
        `validation error: ${parsed.error.issues[0]?.message ?? 'invalid body'}`
      );
    }
    const userId = parsed.data.user_id;
    if (userId === ctx.user.userId) throw new ApiError(422, 'you cannot delete your own account');
    if (userId === 'local' || userId.startsWith('invite:')) {
      throw new ApiError(422, 'this reader has no account to delete');
    }

    const db = getDb();
    const [invite] = await db
      .select({ email: schema.invites.email, status: schema.invites.status })
      .from(schema.invites)
      .where(eq(schema.invites.supabaseUserId, userId))
      .limit(1);

    try {
      if (invite) {
        if (isAdminEmail(invite.email)) {
          throw new ApiError(422, 'admin accounts cannot be deleted here');
        }
        await revokeUser({ supabaseUserId: userId });
      } else {
        // No invite row means the app has no email for this account; ask Supabase, so an admin's
        // own dashboard-made account is never deleted from here.
        const users = await fetchSignIns();
        if (users === null) throw new ApiError(502, 'could not check the account with Supabase');
        const gotrue = users.find((u) => u.id === userId);
        if (gotrue?.email && isAdminEmail(gotrue.email)) {
          throw new ApiError(422, 'admin accounts cannot be deleted here');
        }
        await deleteUninvitedUser({ supabaseUserId: userId });
      }
    } catch (err) {
      if (err instanceof InviteError) throw new ApiError(404, err.message);
      if (err instanceof SupabaseAdminError) throw new ApiError(502, err.message);
      throw err;
    }
    // A deleted reader no longer needs a hidden entry.
    await setReaderHidden(db, userId, false);
    return Response.json({ user_id: userId, deleted: true });
  },
  { requireAdmin: true }
);
