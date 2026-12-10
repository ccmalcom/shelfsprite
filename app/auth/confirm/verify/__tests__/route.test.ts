import { NextRequest } from 'next/server';

const verifyOtp = jest.fn();
let capturedSetAll: ((cookies: unknown[]) => void) | null = null;

jest.mock('@supabase/ssr', () => ({
  createServerClient: jest.fn(
    (_url: string, _key: string, opts: { cookies: { setAll: (c: unknown[]) => void } }) => {
      capturedSetAll = opts.cookies.setAll;
      return { auth: { verifyOtp } };
    }
  ),
}));

import { POST } from '../route';

const HASH = 'a'.repeat(56);
const ENV_KEYS = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_URL',
  'ALLOW_LOCAL_AUTH',
] as const;
const saved: Record<string, string | undefined> = {};

function post(fields: Record<string, string>): NextRequest {
  const body = new URLSearchParams(fields);
  return new NextRequest('https://shelfsprite.app/auth/confirm/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  });
}

beforeEach(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://project.supabase.co';
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
  delete process.env.SUPABASE_URL;
  verifyOtp.mockReset();
  capturedSetAll = null;
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe('POST /auth/confirm/verify', () => {
  it('spends the token, sets the session cookies and goes to /auth/callback', async () => {
    verifyOtp.mockImplementation(async () => {
      capturedSetAll?.([
        { name: 'sb-project-auth-token', value: 'base64-session', options: { path: '/' } },
      ]);
      return { error: null };
    });

    const res = await POST(post({ token_hash: HASH, type: 'invite' }));

    expect(verifyOtp).toHaveBeenCalledWith({ token_hash: HASH, type: 'invite' });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('https://shelfsprite.app/auth/callback');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.cookies.get('sb-project-auth-token')?.value).toBe('base64-session');
  });

  it('sends a spent or expired token to the error page', async () => {
    verifyOtp.mockResolvedValue({ error: { message: 'Email link is invalid or has expired' } });

    const res = await POST(post({ token_hash: HASH, type: 'invite' }));

    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('https://shelfsprite.app/auth/confirm?error=invalid');
  });

  it('rejects a malformed body without calling Supabase', async () => {
    const res = await POST(post({ token_hash: 'nope', type: 'magiclink' }));

    expect(verifyOtp).not.toHaveBeenCalled();
    expect(res.headers.get('location')).toBe('https://shelfsprite.app/auth/confirm?error=invalid');
  });

  it('answers 503 on a partial Supabase configuration instead of guessing', async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

    const res = await POST(post({ token_hash: HASH, type: 'invite' }));

    expect(res.status).toBe(503);
    expect(verifyOtp).not.toHaveBeenCalled();
  });
});
