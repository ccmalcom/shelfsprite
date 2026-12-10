'use client';

import { useEffect, useState } from 'react';

import { Button } from '@/components/ui';
import type { ConfirmParams } from '@/lib/authConfirm';

// Same wording as app/auth/callback, so a spent link reads the same whichever route it took.
const EXPIRED_MSG = 'This invite link is invalid or has expired. Ask your admin to resend it.';

const COPY = {
  invite: {
    eyebrow: 'Your first chapter',
    heading: 'Welcome',
    body: "Accept your invite to continue. Next, you'll choose a password.",
    button: 'Accept your invite',
  },
  recovery: {
    eyebrow: 'Your reading room',
    heading: 'Reset your password',
    body: 'Continue to choose a new password.',
    button: 'Continue',
  },
} as const;

export default function ConfirmPanel({ params }: { params: ConfirmParams }) {
  const [submitting, setSubmitting] = useState(false);

  // A page restored from the back/forward cache keeps its old state; let the button work again.
  useEffect(() => {
    const reset = (e: PageTransitionEvent) => {
      if (e.persisted) setSubmitting(false);
    };
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);

  if (!params.ok) {
    return (
      <div>
        <p className="eyebrow mb-3">Your first chapter</p>
        <h1 className="mb-6 font-display text-3xl font-bold tracking-tight text-text">Welcome</h1>
        <div className="space-y-4">
          <p className="text-sm text-danger">{EXPIRED_MSG}</p>
          <Button className="w-full" onClick={() => window.location.assign('/login')}>
            Back to sign in
          </Button>
        </div>
      </div>
    );
  }

  const copy = COPY[params.type];
  return (
    <div>
      <p className="eyebrow mb-3">{copy.eyebrow}</p>
      <h1 className="mb-6 font-display text-3xl font-bold tracking-tight text-text">
        {copy.heading}
      </h1>
      {/* A plain HTML form post, not fetch: the verify route answers with a redirect that carries
          the session cookies, and a full navigation is the auth-boundary rule (docs/frontend.md). */}
      <form
        method="post"
        action="/auth/confirm/verify"
        className="space-y-4"
        onSubmit={(e) => {
          // The token is single-use. A second submit would spend nothing and its error redirect
          // would replace the first submit's success.
          if (submitting) {
            e.preventDefault();
            return;
          }
          setSubmitting(true);
        }}
      >
        <p className="text-sm text-muted">{copy.body}</p>
        <input type="hidden" name="token_hash" value={params.tokenHash} />
        <input type="hidden" name="type" value={params.type} />
        <Button type="submit" size="lg" loading={submitting} className="w-full">
          {copy.button}
        </Button>
      </form>
    </div>
  );
}
