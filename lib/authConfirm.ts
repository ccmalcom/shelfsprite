// Decision logic for the /auth/confirm flow, kept pure (no imports) so the page, the verify route
// and the tests can all share it. The client page imports it, so it must stay dependency-free.
//
// Why this flow exists: Supabase's default {{ .ConfirmationURL }} points at
// https://<project>.supabase.co/auth/v1/verify, which does not match the shelfsprite.app sending
// domain, and mail providers flag that mismatch as a spam signal. The invite template instead
// links to https://shelfsprite.app/auth/confirm?token_hash=...&type=invite, and the app verifies
// the token hash itself with supabase.auth.verifyOtp. See docs/hosting.md (Auth email).
//
// Why the page asks for a click instead of verifying on load: the token hash is single-use, and
// mail security scanners (Microsoft Safe Links and similar) open every link in a message before
// the person does. A GET that verified the token would let the scanner spend it, and the invitee
// would then see "expired". So GET /auth/confirm only renders a button, and the token is spent by
// the POST to /auth/confirm/verify that the button submits.

/** Email link types this flow verifies. Both end at the existing set-password step. */
export const CONFIRM_TYPES = ['invite', 'recovery'] as const;
export type ConfirmType = (typeof CONFIRM_TYPES)[number];

export type ConfirmParams = { ok: true; tokenHash: string; type: ConfirmType } | { ok: false };

/** Where a verified link goes: the callback page sees the new session and asks for a password. */
export const CONFIRM_SUCCESS_PATH = '/auth/callback';
/** Where a spent, expired or malformed link goes: the confirm page renders its error state. */
export const CONFIRM_FAILURE_PATH = '/auth/confirm?error=invalid';

// GoTrue token hashes are hex digests, optionally prefixed (e.g. `pkce_`). Anything outside this
// shape is rejected before it reaches Supabase.
const TOKEN_HASH_RE = /^[A-Za-z0-9_-]{16,256}$/;

/**
 * Validate the `token_hash` and `type` from a query string or form body. Values that are not
 * plain strings (a repeated query key arrives as an array, a form field can be a File) are
 * rejected rather than coerced.
 */
export function parseConfirmParams(tokenHash: unknown, type: unknown): ConfirmParams {
  if (typeof tokenHash !== 'string' || typeof type !== 'string') return { ok: false };
  const hash = tokenHash.trim();
  if (!TOKEN_HASH_RE.test(hash)) return { ok: false };
  if (!(CONFIRM_TYPES as readonly string[]).includes(type)) return { ok: false };
  return { ok: true, tokenHash: hash, type: type as ConfirmType };
}

/** The slice of supabase.auth.verifyOtp this flow needs, so tests can stub it. */
export type VerifyOtp = (args: {
  token_hash: string;
  type: ConfirmType;
}) => Promise<{ error: unknown }>;

/**
 * Spend the token hash and return the path to redirect to. Never throws: a network failure or a
 * rejected token both land on the error page, which tells the invitee to ask for a new invite.
 */
export async function confirmTarget(params: ConfirmParams, verify: VerifyOtp): Promise<string> {
  if (!params.ok) return CONFIRM_FAILURE_PATH;
  try {
    const { error } = await verify({ token_hash: params.tokenHash, type: params.type });
    return error ? CONFIRM_FAILURE_PATH : CONFIRM_SUCCESS_PATH;
  } catch {
    return CONFIRM_FAILURE_PATH;
  }
}
