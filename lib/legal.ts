/**
 * Shared facts for the privacy policy (/privacy) and terms of service (/terms).
 *
 * Every value written as `[TO FILL IN: …]` is a decision only the operator can make. They are kept
 * here, in one place, so the pages cannot disagree with each other and so finishing the draft is
 * a one-file change. When every placeholder is filled in, set LEGAL_DRAFT to false; that removes
 * the "draft" notice at the top of both pages.
 *
 * Keep this file dependency-free: the pages are server components today, but the footer links
 * import it too.
 */

/** While true, both pages open with a notice that they are a draft and not yet in effect. */
export const LEGAL_DRAFT = true;

/** The person or business that runs the hosted service and that these documents bind. */
export const OPERATOR = '[TO FILL IN: your legal name, or the name of your business]';

/** Where the privacy policy and terms are sent, and the public inbox for ShelfSprite. */
export const CONTACT_EMAIL = 'hello@shelfsprite.app';

/** The date both documents take effect, written out, for example "January 5, 2027". */
export const EFFECTIVE_DATE = '[TO FILL IN: effective date]';

/** The minimum age for an account. */
export const MINIMUM_AGE = '[TO FILL IN: minimum age, for example 13 or 18]';

/** The state or country whose law governs the terms. */
export const GOVERNING_LAW = '[TO FILL IN: governing law, for example the State of Indiana]';

/** Where the database and hosting are located. */
export const DATA_LOCATION =
  '[TO FILL IN: where your Supabase project and Vercel functions run, for example the United States]';

/** How long a full deletion request takes to complete once received. */
export const DELETION_TIMEFRAME = '[TO FILL IN: how long, for example within 30 days]';

/** How long data lingers in provider backups after it is deleted from the live database. */
export const BACKUP_RETENTION =
  '[TO FILL IN: how long deleted data can remain in database backups]';

/** How long an invite request is kept after it is approved or declined. */
export const INVITE_REQUEST_RETENTION =
  '[TO FILL IN: how long you keep invite requests after you answer them]';

/** Navigation entries shared by every footer that links to the documents. */
export const LEGAL_LINKS = [
  { href: '/privacy', label: 'Privacy' },
  { href: '/terms', label: 'Terms' },
] as const;
