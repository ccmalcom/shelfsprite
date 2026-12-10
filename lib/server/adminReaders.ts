/**
 * Admin Readers view: who is using ShelfSprite, how far each reader got, and what they do.
 *
 * Built from rows the app already keeps plus the activity log (activity.ts). Everything here is
 * a count, a flag or a time: no titles, reviews, search terms or taste details, because the
 * readers are people the admin knows and this view must not become a window into what they
 * read. Admin-only; callers go through withApi({ requireAdmin: true }).
 */
import {
  and,
  count,
  countDistinct,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  max,
  sql,
  type SQL,
} from 'drizzle-orm';
import { schema, type Db } from './db';
import { isAdminEmail } from './auth';
import { labelFor, VISIT_ACTION } from './activity';
import { getConfigValue, setConfigValue } from './config';
import { round4, tsToIso } from './serialize';
import { listUsers, type GoTrueUserSummary } from './supabaseAdmin';

/**
 * app_config key holding the reader ids an admin has hidden from the Readers view (a JSON array
 * of strings). Hiding is a view filter only: the account, its data and its activity rows are
 * untouched, and unhiding brings the reader back exactly as before. It lives in app_config, an
 * existing key/value table, so it needs no migration.
 */
export const HIDDEN_READERS_KEY = 'admin_hidden_readers';

/** Reader ids hidden from the Readers view. Anything that is not an array of strings reads as none. */
export async function getHiddenReaders(db: Db): Promise<Set<string>> {
  const value = await getConfigValue(db, HIDDEN_READERS_KEY);
  if (!Array.isArray(value)) return new Set();
  return new Set(value.filter((v): v is string => typeof v === 'string' && v !== ''));
}

/**
 * Hide or unhide one reader; returns the hidden ids afterwards, sorted. A read-then-write, which
 * is fine for the one or two admins who use this page; the last of two simultaneous clicks wins.
 */
export async function setReaderHidden(db: Db, userId: string, hidden: boolean): Promise<string[]> {
  const ids = await getHiddenReaders(db);
  if (hidden) ids.add(userId);
  else ids.delete(userId);
  const sorted = [...ids].sort();
  await setConfigValue(db, HIDDEN_READERS_KEY, sorted);
  return sorted;
}

export interface ReaderSetup {
  signed_in: boolean;
  api_key: boolean;
  books: boolean;
  profile_built: boolean;
  recommendations: boolean;
}

export interface ReaderCounts {
  books: number;
  to_read: number;
  rated: number;
  reviews: number;
  recommendation_runs: number;
  picks_kept: number;
  picks_passed: number;
  picks_already_read: number;
  goals: number;
  titles: number;
  feedback: number;
  ai_calls: number;
  ai_cost_usd: number;
}

export interface AdminReader {
  user_id: string;
  email: string | null;
  status: string | null;
  is_admin: boolean;
  /** Hidden from the Readers view by an admin, such as a test account; left out of the summary. */
  hidden: boolean;
  invited_at: string | null;
  joined_at: string | null;
  last_sign_in_at: string | null;
  last_active_at: string | null;
  active_days_7d: number;
  setup: ReaderSetup;
  counts: ReaderCounts;
  /** Logged actions in the last 30 days, most frequent first; visits are not counted here. */
  actions_30d: Array<{ action: string; label: string; count: number }>;
}

export interface ReadersSummary {
  readers: number;
  /** Non-admin readers hidden by an admin; not counted in any other summary figure. */
  hidden: number;
  signed_in: number;
  active_7d: number;
  funnel: Record<keyof ReaderSetup, number>;
  actions_7d: Array<{ action: string; label: string; count: number }>;
  /** Earliest activity_events row: actions before it were not logged. Null when none yet. */
  logging_since: string | null;
  /** False when Supabase could not be asked for sign-in times; last_sign_in_at is then null. */
  sign_ins_available: boolean;
}

export interface ReadersReport {
  summary: ReadersSummary;
  readers: AdminReader[];
}

/** Naive-UTC 'YYYY-MM-DD HH:MM:SS' for N days before now, matching stored timestamps. */
function daysAgoTs(days: number, now: Date): string {
  return new Date(now.getTime() - days * 86_400_000)
    .toISOString()
    .replace('T', ' ')
    .replace('Z', '');
}

/** GoTrue sends ISO strings with a zone; stored timestamps are naive UTC. Normalise to the latter. */
function isoToNaiveUtc(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d
    .toISOString()
    .replace('T', ' ')
    .replace('Z', '')
    .replace(/\.000$/, '');
}

/** Latest of several naive-UTC timestamps. Same format throughout, so string order is time order. */
function latest(...values: Array<string | null | undefined>): string | null {
  let best: string | null = null;
  for (const v of values) if (v && (best === null || v > best)) best = v;
  return best;
}

type MaxRow = { userId: string; at: string | null };

function byUser<T extends { userId: string }>(rows: T[]): Map<string, T> {
  return new Map(rows.map((r) => [r.userId, r]));
}

function countMap(rows: Array<{ userId: string; n: number | string }>): Map<string, number> {
  return new Map(rows.map((r) => [r.userId, Number(r.n)]));
}

/**
 * Build the Readers report. `signIns` is GoTrue's user list (or null when it could not be
 * fetched); it supplies last sign-in times, which the app's own tables never record.
 */
export async function buildReadersReport(
  db: Db,
  signIns: GoTrueUserSummary[] | null,
  now: Date = new Date()
): Promise<ReadersReport> {
  const ts7 = daysAgoTs(7, now);
  const ts30 = daysAgoTs(30, now);
  const hiddenIds = await getHiddenReaders(db);

  const invites = await db
    .select()
    .from(schema.invites)
    .orderBy(desc(schema.invites.createdAt), desc(schema.invites.id));

  const b = schema.books;
  const bookCounts = await db
    .select({
      userId: b.userId,
      books: count(b.id),
      toRead: sql<number>`count(*) filter (where ${b.exclusiveShelf} = 'to-read')`,
      rated: sql<number>`count(*) filter (where ${b.appRating} is not null or ${b.goodreadsRating} > 0)`,
      reviews: sql<number>`count(*) filter (where coalesce(trim(${b.appReview}), '') <> '')`,
      at: max(b.feedbackUpdatedAt),
    })
    .from(b)
    .groupBy(b.userId);

  const r = schema.recommendations;
  const recCounts = await db
    .select({
      userId: r.userId,
      runs: countDistinct(r.runId),
      kept: sql<number>`count(*) filter (where ${r.status} = 'accepted')`,
      passed: sql<number>`count(*) filter (where ${r.status} = 'rejected')`,
      alreadyRead: sql<number>`count(*) filter (where ${r.status} = 'already_read')`,
      at: max(r.createdAt),
    })
    .from(r)
    .groupBy(r.userId);

  const u = schema.usageEvents;
  const usage = await db
    .select({
      userId: u.userId,
      calls: count(u.id),
      cost: sql<number>`coalesce(sum(${u.costUsd}), 0)`,
      at: max(u.createdAt),
    })
    .from(u)
    .groupBy(u.userId);

  const s = schema.userSettings;
  const settings = await db
    .select({
      userId: s.userId,
      hasKey: isNotNull(s.anthropicApiKeyEncrypted),
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    })
    .from(s);

  const pm = schema.profileMeta;
  const profiles: MaxRow[] = await db
    .select({ userId: pm.userId, at: pm.lastProfiledAt })
    .from(pm)
    .where(isNotNull(pm.lastProfiledAt));

  const g = schema.readingGoals;
  const goals = await db
    .select({ userId: g.userId, n: count(g.id), at: max(g.createdAt) })
    .from(g)
    .groupBy(g.userId);

  const t = schema.titles;
  const titles = await db
    .select({
      userId: t.userId,
      n: count(t.id),
      created: max(t.createdAt),
      updated: max(t.updatedAt),
    })
    .from(t)
    .groupBy(t.userId);

  const f = schema.feedback;
  const feedback = await db
    .select({ userId: f.userId, n: count(f.id), at: max(f.createdAt) })
    .from(f)
    .groupBy(f.userId);

  const ts = schema.tasteSignal;
  const signals: MaxRow[] = await db
    .select({ userId: ts.userId, at: max(ts.createdAt) })
    .from(ts)
    .groupBy(ts.userId);

  const j = schema.enrichJobs;
  const jobs: MaxRow[] = await db
    .select({ userId: j.userId, at: max(j.createdAt) })
    .from(j)
    .groupBy(j.userId);

  const a = schema.activityEvents;
  const activityLast: MaxRow[] = await db
    .select({ userId: a.userId, at: max(a.createdAt) })
    .from(a)
    .groupBy(a.userId);
  const activeDays = await db
    .select({ userId: a.userId, n: sql<number>`count(distinct date(${a.createdAt}))` })
    .from(a)
    .where(gte(a.createdAt, ts7))
    .groupBy(a.userId);
  const actions30 = await db
    .select({ userId: a.userId, action: a.action, n: count(a.id) })
    .from(a)
    .where(and(gte(a.createdAt, ts30), sql`${a.action} <> ${VISIT_ACTION}`))
    .groupBy(a.userId, a.action);
  const [first] = await db.select({ at: sql<string | null>`min(${a.createdAt})::text` }).from(a);

  const bookBy = byUser(bookCounts);
  const recBy = byUser(recCounts);
  const usageBy = byUser(usage);
  const settingsBy = byUser(settings);
  const profileBy = byUser(profiles);
  const goalsBy = byUser(goals);
  const titlesBy = byUser(titles);
  const feedbackBy = byUser(feedback);
  const signalsBy = byUser(signals);
  const jobsBy = byUser(jobs);
  const activityBy = byUser(activityLast);
  const activeDaysBy = countMap(activeDays);
  const signInBy = new Map(
    (signIns ?? [])
      .filter((x) => x.id)
      .map((x) => [x.id as string, isoToNaiveUtc(x.last_sign_in_at)])
  );
  // Accounts with no invite row (made in the Supabase dashboard rather than invited) have no
  // email in the app's own tables; GoTrue knows it, so use that rather than showing the bare id.
  const gotrueEmailBy = new Map(
    (signIns ?? []).filter((x) => x.id && x.email).map((x) => [x.id as string, x.email as string])
  );
  const actionsBy = new Map<string, Array<{ action: string; label: string; count: number }>>();
  for (const row of actions30) {
    const list = actionsBy.get(row.userId) ?? [];
    list.push({ action: row.action, label: labelFor(row.action), count: Number(row.n) });
    actionsBy.set(row.userId, list);
  }
  for (const list of actionsBy.values()) {
    list.sort((x, y) => y.count - x.count || x.label.localeCompare(y.label));
  }

  // Readers are the invite roster (revoked readers' data is purged, so they are left out),
  // plus anyone with data but no invite row, such as an account made in the Supabase dashboard
  // before a backfill, or the local user in development.
  const roster = invites.filter((i) => i.status !== 'revoked');
  const rosterIds = new Set(roster.map((i) => i.supabaseUserId).filter((x): x is string => !!x));
  const revokedIds = new Set(
    invites.filter((i) => i.status === 'revoked').map((i) => i.supabaseUserId)
  );
  const strays = new Set<string>();
  for (const m of [bookBy, settingsBy, activityBy, usageBy]) {
    for (const id of m.keys()) if (!rosterIds.has(id) && !revokedIds.has(id)) strays.add(id);
  }

  const entries: Array<{ userId: string; invite: (typeof invites)[number] | null }> = [
    ...roster.map((i) => ({ userId: i.supabaseUserId ?? `invite:${i.id}`, invite: i })),
    ...[...strays].map((id) => ({ userId: id, invite: null })),
  ];

  const readers: AdminReader[] = entries.map(({ userId, invite }) => {
    const bk = bookBy.get(userId);
    const rc = recBy.get(userId);
    const us = usageBy.get(userId);
    const st = settingsBy.get(userId);
    const signIn = signInBy.get(userId) ?? null;
    const lastActive = latest(
      activityBy.get(userId)?.at,
      bk?.at,
      rc?.at,
      us?.at,
      st?.updatedAt,
      profileBy.get(userId)?.at,
      goalsBy.get(userId)?.at,
      titlesBy.get(userId)?.created,
      titlesBy.get(userId)?.updated,
      feedbackBy.get(userId)?.at,
      signalsBy.get(userId)?.at,
      jobsBy.get(userId)?.at,
      signIn
    );
    const email = invite?.email ?? gotrueEmailBy.get(userId) ?? null;
    const counts: ReaderCounts = {
      books: Number(bk?.books ?? 0),
      to_read: Number(bk?.toRead ?? 0),
      rated: Number(bk?.rated ?? 0),
      reviews: Number(bk?.reviews ?? 0),
      recommendation_runs: Number(rc?.runs ?? 0),
      picks_kept: Number(rc?.kept ?? 0),
      picks_passed: Number(rc?.passed ?? 0),
      picks_already_read: Number(rc?.alreadyRead ?? 0),
      goals: Number(goalsBy.get(userId)?.n ?? 0),
      titles: Number(titlesBy.get(userId)?.n ?? 0),
      feedback: Number(feedbackBy.get(userId)?.n ?? 0),
      ai_calls: Number(us?.calls ?? 0),
      ai_cost_usd: round4(Number(us?.cost ?? 0)),
    };
    const signedIn =
      !!signIn || invite?.status === 'active' || (!invite && (counts.books > 0 || !!st));
    return {
      user_id: userId,
      email,
      status: invite?.status ?? null,
      is_admin: userId === 'local' || isAdminEmail(email),
      hidden: hiddenIds.has(userId),
      invited_at: tsToIso(invite?.createdAt ?? null),
      joined_at: tsToIso(invite?.acceptedAt ?? st?.createdAt ?? null),
      last_sign_in_at: tsToIso(signIn),
      last_active_at: tsToIso(lastActive),
      active_days_7d: activeDaysBy.get(userId) ?? 0,
      setup: {
        signed_in: signedIn,
        api_key: !!st?.hasKey,
        books: counts.books > 0,
        profile_built: profileBy.has(userId),
        recommendations: counts.recommendation_runs > 0,
      },
      counts,
      actions_30d: actionsBy.get(userId) ?? [],
    };
  });

  // Most recently active first; never-active readers last, newest invite first among them.
  readers.sort((x, y) => {
    if (x.last_active_at && y.last_active_at) return x.last_active_at < y.last_active_at ? 1 : -1;
    if (x.last_active_at) return -1;
    if (y.last_active_at) return 1;
    return (y.invited_at ?? '') < (x.invited_at ?? '') ? -1 : 1;
  });

  const counted = readers.filter((rd) => !rd.is_admin && !rd.hidden);
  const hiddenCount = readers.filter((rd) => !rd.is_admin && rd.hidden).length;
  const countedIds = counted.map((rd) => rd.user_id).filter((id) => !id.startsWith('invite:'));
  const iso7 = tsToIso(ts7) as string;

  const actions7 = countedIds.length
    ? await db
        .select({ action: a.action, n: count(a.id) })
        .from(a)
        .where(
          and(
            gte(a.createdAt, ts7),
            sql`${a.action} <> ${VISIT_ACTION}`,
            inArray(a.userId, countedIds)
          )
        )
        .groupBy(a.action)
    : [];

  const funnel = { signed_in: 0, api_key: 0, books: 0, profile_built: 0, recommendations: 0 };
  for (const rd of counted) {
    for (const k of Object.keys(funnel) as Array<keyof typeof funnel>)
      if (rd.setup[k]) funnel[k] += 1;
  }

  return {
    summary: {
      readers: counted.length,
      hidden: hiddenCount,
      signed_in: funnel.signed_in,
      active_7d: counted.filter((rd) => rd.last_active_at !== null && rd.last_active_at >= iso7)
        .length,
      funnel,
      actions_7d: actions7
        .map((row) => ({ action: row.action, label: labelFor(row.action), count: Number(row.n) }))
        .sort((x, y) => y.count - x.count || x.label.localeCompare(y.label)),
      logging_since: first?.at ? tsToIso(first.at.slice(0, 19)) : null,
      sign_ins_available: signIns !== null,
    },
    readers,
  };
}

let listUsersImpl: typeof listUsers = listUsers;
/** Test seam, mirroring invites.ts. Production always asks GoTrue. */
export function _setReaderSignInsForTests(fn: typeof listUsers | null): void {
  listUsersImpl = fn ?? listUsers;
}

/**
 * Last sign-in times from Supabase. Null when they cannot be read (local mode has no Supabase,
 * or GoTrue is down): the report still renders from the app's own tables.
 */
export async function fetchSignIns(): Promise<GoTrueUserSummary[] | null> {
  try {
    return await listUsersImpl();
  } catch (err) {
    console.warn(
      `admin readers: sign-in times unavailable: ${err instanceof Error ? err.message : String(err)}`
    );
    return null;
  }
}

export interface ActivityFeedItem {
  id: number;
  user_id: string;
  email: string | null;
  action: string;
  label: string;
  created_at: string | null;
}

/**
 * Newest-first activity feed, optionally for one reader. Admins and hidden readers are left out
 * of the shared feed unless asked; asking for one reader by id always shows that reader.
 */
export async function listActivity(
  db: Db,
  opts: {
    userId?: string | null;
    includeAdmins?: boolean;
    includeHidden?: boolean;
    limit: number;
    offset: number;
  }
): Promise<{ events: ActivityFeedItem[]; total: number }> {
  const a = schema.activityEvents;
  const invites = await db
    .select({ sid: schema.invites.supabaseUserId, email: schema.invites.email })
    .from(schema.invites);
  const emails = new Map<string, string>();
  for (const i of invites) if (i.sid) emails.set(i.sid, i.email);

  const filters: SQL[] = [];
  if (opts.userId) filters.push(eq(a.userId, opts.userId));
  if (!opts.userId) {
    const excluded: string[] = [];
    if (!opts.includeAdmins) {
      excluded.push(
        ...[...emails].filter(([, email]) => isAdminEmail(email)).map(([sid]) => sid),
        'local'
      );
    }
    if (!opts.includeHidden) excluded.push(...(await getHiddenReaders(db)));
    if (excluded.length) {
      filters.push(
        sql`${a.userId} not in (${sql.join(
          excluded.map((id) => sql`${id}`),
          sql`, `
        )})`
      );
    }
  }
  const where = filters.length ? and(...filters) : undefined;

  const [agg] = await db
    .select({ n: count(a.id) })
    .from(a)
    .where(where);
  const rows = await db
    .select()
    .from(a)
    .where(where)
    .orderBy(desc(a.createdAt), desc(a.id))
    .limit(opts.limit)
    .offset(opts.offset);

  return {
    events: rows.map((row) => ({
      id: row.id,
      user_id: row.userId,
      email: emails.get(row.userId) ?? null,
      action: row.action,
      label: labelFor(row.action),
      created_at: tsToIso(row.createdAt),
    })),
    total: Number(agg?.n ?? 0),
  };
}
