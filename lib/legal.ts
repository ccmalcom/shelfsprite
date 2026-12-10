/**
 * Shared facts for the privacy policy (/privacy) and terms of service (/terms).
 *
 * They are kept here, in one place, so the pages cannot disagree with each other. A value written
 * as `[TO FILL IN: …]` renders highlighted as unfinished; while any remain, set LEGAL_DRAFT to true
 * so both pages carry the "draft" notice.
 *
 * Keep this file dependency-free: the pages are server components today, but the footer links
 * import it too.
 */

/** While true, both pages open with a notice that they are a draft and not yet in effect. */
export const LEGAL_DRAFT = false;

/** The person or business that runs the hosted service and that these documents bind. */
export const OPERATOR = 'Chase Malcom';

/** Where the privacy policy and terms are sent, and the public inbox for ShelfSprite. */
export const CONTACT_EMAIL = 'hello@shelfsprite.app';

/** The date both documents take effect, written out, for example "January 5, 2027". */
export const EFFECTIVE_DATE = 'December 10, 2026';

/** The minimum age for an account. */
export const MINIMUM_AGE = '13';

/** The state or country whose law governs the terms. */
export const GOVERNING_LAW = 'the State of Indiana and applicable United States federal law';

/** Where the database and hosting are located. */
export const DATA_LOCATION = 'the United States';

/** How long a full deletion request takes to complete once received. */
export const DELETION_TIMEFRAME = 'within 30 days';

/** Navigation entries shared by every footer that links to the documents. */
export const LEGAL_LINKS = [
  { href: '/privacy', label: 'Privacy' },
  { href: '/terms', label: 'Terms' },
] as const;
