import type { Metadata } from 'next';

import EntryFrame from '@/components/EntryFrame';
import { parseConfirmParams } from '@/lib/authConfirm';
import ConfirmPanel from './ConfirmPanel';

// The URL carries a one-time token hash: keep it out of Referer headers and search indexes.
export const metadata: Metadata = {
  title: 'Accept your invite · ShelfSprite',
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
};

/**
 * Landing page for Supabase email links built from {{ .TokenHash }} (see
 * docs/email-templates/invite.html). It verifies nothing on load: it renders a button that posts
 * the token hash to /auth/confirm/verify, so a mail scanner that opens the link cannot spend the
 * single-use token. Links sent before this route existed still go through Supabase's /verify and
 * land on /auth/callback with tokens in the hash, which keeps working unchanged.
 */
export default async function AuthConfirmPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const params = query.error
    ? ({ ok: false } as const)
    : parseConfirmParams(query.token_hash, query.type);
  return (
    <EntryFrame>
      <ConfirmPanel params={params} />
    </EntryFrame>
  );
}
