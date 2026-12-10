import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

import { AuthConfigError, resolveAuthMode } from '@/lib/server/authMode';
import { CONFIRM_FAILURE_PATH, confirmTarget, parseConfirmParams } from '@/lib/authConfirm';

type CookieToSet = {
  name: string;
  value: string;
  options?: Parameters<NextResponse['cookies']['set']>[2];
};

/**
 * POST target of the button on /auth/confirm. Spends the single-use token hash with
 * supabase.auth.verifyOtp, writes the resulting session cookies onto the redirect, and sends the
 * browser to /auth/callback, which finds that session and asks for a password.
 *
 * POST only: a GET here answers 405, so a mail scanner that follows links cannot spend the token
 * (see lib/authConfirm.ts). The redirect target is always one of two fixed paths; nothing from
 * the request chooses where the browser goes next.
 *
 * Not under app/api: this is a browser form post with no bearer token, so withApi does not apply.
 * The proxy matcher covers /auth/*, and /auth is in its public prefixes.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  let mode;
  try {
    mode = resolveAuthMode();
  } catch (err) {
    if (!(err instanceof AuthConfigError)) throw err;
    return new NextResponse('Server authentication is not configured.', {
      status: 503,
      headers: { 'cache-control': 'no-store' },
    });
  }

  // 303 so the browser follows with a GET rather than re-posting the form.
  const redirectTo = (path: string) => {
    const response = NextResponse.redirect(new URL(path, request.url), 303);
    response.headers.set('cache-control', 'no-store');
    return response;
  };

  if (mode.kind === 'local') return redirectTo('/');

  let form: FormData | null = null;
  try {
    form = await request.formData();
  } catch {
    form = null;
  }
  const params = parseConfirmParams(form?.get('token_hash'), form?.get('type'));
  if (!params.ok) return redirectTo(CONFIRM_FAILURE_PATH);

  // verifyOtp saves the session through setAll before it resolves (the SSR client applies its
  // cookie storage on SIGNED_IN). Collect the cookies, then copy them onto whichever redirect we
  // return, so the session survives the hop to /auth/callback.
  const pending: CookieToSet[] = [];
  const supabase = createServerClient(mode.projectUrl, mode.publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        pending.push(...cookiesToSet);
      },
    },
  });

  const target = await confirmTarget(params, (args) => supabase.auth.verifyOtp(args));
  const response = redirectTo(target);
  for (const { name, value, options } of pending) response.cookies.set(name, value, options);
  return response;
}
