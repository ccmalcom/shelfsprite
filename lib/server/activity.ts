/**
 * Reader activity log for the admin Readers view (activity_events).
 *
 * withApi calls recordActivity once per request after the handler returns. Only successful
 * requests whose `METHOD route` is in ACTIONS become an action row, and every other signed-in,
 * non-admin request counts toward a `visit` row, written at most once per reader every
 * VISIT_GAP_MINUTES. Nothing about the request beyond its route is stored: no body, query,
 * title or search term.
 *
 * The write runs in Next's after(), so it never delays or fails a response. Outside a request
 * scope (unit tests that call a handler directly) after() throws, and the event is dropped;
 * tests that exercise this module install a scheduler with _setActivitySchedulerForTests.
 */
import { after } from 'next/server';
import { and, eq, gt } from 'drizzle-orm';
import { getDb, schema, type Db } from './db';
import { utcnowTs } from './serialize';

export interface ActivityAction {
  /** Stable snake_case name stored in activity_events.action. */
  action: string;
  /** Short past-tense label for the admin feed. */
  label: string;
}

/** The pseudo-action written for "this reader had the app open". */
export const VISIT_ACTION = 'visit';
export const VISIT_LABEL = 'Opened the app';
export const VISIT_GAP_MINUTES = 30;

/**
 * Allowlist of recorded actions, keyed by `METHOD route` exactly as each route passes its name
 * to withApi. Anything not listed is not an action. Left out on purpose: admin routes, the
 * enrichment cron tick, webhooks, the public waitlist form, lookups that change nothing
 * (import preview, book match, catalog search), and account deletion, whose purge would
 * otherwise be followed by a fresh row for a reader who just asked to be forgotten.
 */
export const ACTIONS: Readonly<Record<string, ActivityAction>> = {
  'POST /api/books': { action: 'book_added', label: 'Added a book' },
  'POST /api/books/bulk': { action: 'books_added_list', label: 'Added books from a list' },
  'DELETE /api/books/[id]': { action: 'book_removed', label: 'Removed a book' },
  'PATCH /api/books/[id]/feedback': { action: 'book_rated', label: 'Rated or reviewed a book' },
  'PATCH /api/books/[id]/shelf': { action: 'book_shelved', label: 'Moved a book to a shelf' },
  'PATCH /api/books/[id]/enrichment': {
    action: 'book_corrected',
    label: "Corrected a book's details",
  },
  'POST /api/books/[id]/similar': { action: 'similar_requested', label: 'Asked for similar books' },
  'POST /api/import': { action: 'csv_imported', label: 'Imported a CSV' },
  'GET /api/export': { action: 'library_exported', label: 'Exported their library' },
  'POST /api/enrich': { action: 'enrichment_started', label: 'Started book matching' },
  'POST /api/enrich/start': { action: 'enrichment_started', label: 'Started book matching' },
  'DELETE /api/library': { action: 'library_cleared', label: 'Cleared their library' },
  'POST /api/profile': { action: 'profile_built', label: 'Built their taste profile' },
  'POST /api/profile/update': { action: 'profile_updated', label: 'Updated their taste profile' },
  'DELETE /api/profile': { action: 'profile_reset', label: 'Reset their taste profile' },
  'PATCH /api/profile/traits/[id]': { action: 'trait_edited', label: 'Edited a taste trait' },
  'POST /api/profile/archetype': { action: 'archetype_derived', label: 'Got their reader type' },
  'POST /api/recommend': { action: 'recommendations_run', label: 'Asked for recommendations' },
  'PATCH /api/recommendations/[id]/feedback': {
    action: 'recommendation_answered',
    label: 'Kept or passed on a pick',
  },
  'POST /api/discover': { action: 'discover_searched', label: 'Searched in Discover' },
  'POST /api/next-read': { action: 'next_read_picked', label: 'Picked a next read' },
  'POST /api/taste-signal': { action: 'taste_signal', label: 'Said more or less like this' },
  'PATCH /api/year/dates': { action: 'finish_dates_added', label: 'Added finish dates' },
  'POST /api/goals': { action: 'goal_set', label: 'Set a reading goal' },
  'PATCH /api/goals/[id]': { action: 'goal_changed', label: 'Changed a reading goal' },
  'DELETE /api/goals/[id]': { action: 'goal_removed', label: 'Removed a reading goal' },
  'POST /api/directive/draft': {
    action: 'preferences_drafted',
    label: 'Drafted custom instructions',
  },
  'PUT /api/directive': { action: 'preferences_saved', label: 'Saved custom instructions' },
  'DELETE /api/directive': { action: 'preferences_cleared', label: 'Cleared custom instructions' },
  'POST /api/feedback': { action: 'feedback_sent', label: 'Sent feedback' },
  'POST /api/feedback/dismiss': {
    action: 'feedback_prompt_dismissed',
    label: 'Dismissed a feedback prompt',
  },
  'PUT /api/settings/api-key': { action: 'api_key_saved', label: 'Saved an API key' },
  'DELETE /api/settings/api-key': { action: 'api_key_removed', label: 'Removed their API key' },
  'PUT /api/settings/profile': { action: 'settings_changed', label: 'Changed settings' },
  'PUT /api/settings/next-read': { action: 'settings_changed', label: 'Changed settings' },
  'PUT /api/settings/screen': {
    action: 'screensprite_toggled',
    label: 'Turned ScreenSprite on or off',
  },
  'POST /api/screen/import': { action: 'letterboxd_imported', label: 'Imported from Letterboxd' },
  'POST /api/screen/enrich/start': {
    action: 'screen_matching_started',
    label: 'Started title matching',
  },
  'POST /api/screen/titles': { action: 'title_added', label: 'Added a movie or show' },
  'PATCH /api/screen/titles/[id]': { action: 'title_rated', label: 'Rated or updated a title' },
  'DELETE /api/screen/titles/[id]': { action: 'title_removed', label: 'Removed a title' },
  'POST /api/screen/titles/[id]/correct': {
    action: 'title_corrected',
    label: "Corrected a title's details",
  },
  'DELETE /api/screen/library': {
    action: 'screen_library_cleared',
    label: 'Cleared their watch library',
  },
  'POST /api/screen/recommend': {
    action: 'screen_recommendations_run',
    label: 'Asked for watch picks',
  },
  'POST /api/screen/recommendations/[id]/feedback': {
    action: 'screen_recommendation_answered',
    label: 'Kept or passed on a watch pick',
  },
};

const LABELS: ReadonlyMap<string, string> = new Map([
  [VISIT_ACTION, VISIT_LABEL],
  ...Object.values(ACTIONS).map((a) => [a.action, a.label] as const),
]);

/** Feed label for a stored action name; unknown names (renamed later) show as stored. */
export function labelFor(action: string): string {
  return LABELS.get(action) ?? action;
}

/** The users withApi substitutes when nobody is signed in. */
const NOT_A_READER = new Set(['anonymous']);

export interface ActivityRequest {
  route: string;
  method: string;
  status: number;
  userId: string | undefined;
}

/** Which row, if any, this request should produce. Pure, so the rules are testable. */
export function classifyRequest(req: ActivityRequest): string | null {
  if (!req.userId || NOT_A_READER.has(req.userId)) return null;
  if (req.status >= 400) return null;
  if (req.route.startsWith('/api/admin')) return null;
  const hit = ACTIONS[`${req.method.toUpperCase()} ${req.route}`];
  if (hit) return hit.action;
  // Account deletion purges this table; never write a visit for it afterwards.
  if (req.route === '/api/account') return null;
  return VISIT_ACTION;
}

type Schedule = (task: () => Promise<void>) => void;
let scheduleOverride: Schedule | null = null;

/** Test seam: run the write with this scheduler instead of after(). Null restores after(). */
export function _setActivitySchedulerForTests(schedule: Schedule | null): void {
  scheduleOverride = schedule;
}

/**
 * Per-instance memo of each reader's last visit write. It only saves round trips: the insert
 * itself re-checks the table, so separate serverless instances still write one visit per gap.
 */
const lastVisitWrite = new Map<string, number>();

/** Test seam: forget every remembered visit. */
export function _resetActivityMemoForTests(): void {
  lastVisitWrite.clear();
}

export async function writeActivity(db: Db, userId: string, action: string): Promise<void> {
  const now = utcnowTs();
  if (action !== VISIT_ACTION) {
    await db.insert(schema.activityEvents).values({ userId, action, createdAt: now });
    return;
  }
  // Skip when this reader already has any row inside the gap: an action is proof enough that
  // they had the app open, so a visit right after one adds nothing to the feed.
  const since = new Date(Date.now() - VISIT_GAP_MINUTES * 60_000)
    .toISOString()
    .replace('T', ' ')
    .replace('Z', '');
  const recent = await db
    .select({ id: schema.activityEvents.id })
    .from(schema.activityEvents)
    .where(
      and(eq(schema.activityEvents.userId, userId), gt(schema.activityEvents.createdAt, since))
    )
    .limit(1);
  if (recent.length > 0) return;
  await db.insert(schema.activityEvents).values({ userId, action, createdAt: now });
}

/** Called by withApi for every request. Never throws and never delays the response. */
export function recordActivity(req: ActivityRequest): void {
  const action = classifyRequest(req);
  if (!action || !req.userId) return;
  const userId = req.userId;

  if (action === VISIT_ACTION) {
    const last = lastVisitWrite.get(userId);
    if (last !== undefined && Date.now() - last < VISIT_GAP_MINUTES * 60_000) return;
    lastVisitWrite.set(userId, Date.now());
  } else {
    // An action covers the visit too; see writeActivity.
    lastVisitWrite.set(userId, Date.now());
  }

  const task = async () => {
    try {
      await writeActivity(getDb(), userId, action);
    } catch (err) {
      // Activity is best-effort: a lost row must never surface as a failed request.
      console.warn(
        `activity: could not record ${action}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  try {
    (scheduleOverride ?? after)(task);
  } catch {
    // after() outside a request scope (direct handler calls in unit tests): drop the event.
  }
}
