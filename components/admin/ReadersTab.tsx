'use client';

import { useState } from 'react';
import useSWR from 'swr';
import { Check, Circle } from 'lucide-react';
import {
  getAdminReaders,
  listAdminActivity,
  type AdminActivityEvent,
  type AdminReader,
  type AdminReaderSetup,
} from '@/lib/api';
import { Badge, Card, Field, Spinner } from '@/components/ui';
import { Pagination } from './Pagination';

const PAGE_SIZE = 25;

const STATUS_VARIANT: Record<string, 'default' | 'success' | 'danger' | 'warning'> = {
  invited: 'warning',
  active: 'success',
};

const SETUP_STEPS: Array<{ key: keyof AdminReaderSetup; label: string }> = [
  { key: 'signed_in', label: 'Signed in' },
  { key: 'api_key', label: 'API key' },
  { key: 'books', label: 'Books' },
  { key: 'profile_built', label: 'Profile' },
  { key: 'recommendations', label: 'Recommendations' },
];

/** Server timestamps are naive UTC ('2026-12-10T18:00:00'); read them as UTC, not local time. */
export function parseUtc(ts: string): Date {
  return new Date(/[zZ]|[+-]\d\d:\d\d$/.test(ts) ? ts : `${ts}Z`);
}

export function timeAgo(ts: string | null, now: Date = new Date()): string {
  if (!ts) return 'never';
  const minutes = Math.floor((now.getTime() - parseUtc(ts).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return parseUtc(ts).toLocaleDateString();
}

function fullTime(ts: string | null): string | undefined {
  return ts ? parseUtc(ts).toLocaleString() : undefined;
}

function readerName(r: { email: string | null; user_id: string }): string {
  return r.email ?? r.user_id;
}

export function ReadersTab() {
  const [includeAdmins, setIncludeAdmins] = useState(false);
  const [feedUser, setFeedUser] = useState('');
  const [offset, setOffset] = useState(0);

  const { data, isLoading } = useSWR('admin-readers', getAdminReaders);
  const { data: feed, isLoading: feedLoading } = useSWR(
    ['admin-activity', offset, feedUser, includeAdmins] as const,
    () =>
      listAdminActivity({
        limit: PAGE_SIZE,
        offset,
        userId: feedUser || undefined,
        includeAdmins,
      })
  );

  function showFeedFor(userId: string) {
    setFeedUser(userId);
    setOffset(0);
  }

  if (isLoading || !data) {
    return (
      <Card className="flex justify-center p-8">
        <Spinner label="Loading readers" />
      </Card>
    );
  }

  const { summary } = data;
  const readers = data.readers.filter((r) => includeAdmins || !r.is_admin);

  return (
    <div className="space-y-6">
      <Card>
        <h2 className="font-display text-lg font-semibold text-text">Readers</h2>
        <dl className="mt-4 grid grid-cols-3 gap-3">
          <Stat label="Readers" value={summary.readers} />
          <Stat label="Signed in" value={summary.signed_in} />
          <Stat label="Active this week" value={summary.active_7d} />
        </dl>

        <h3 className="mt-6 text-sm font-medium text-text">How far they got</h3>
        <ul className="mt-2 flex flex-wrap gap-2">
          {SETUP_STEPS.map((step) => (
            <li key={step.key}>
              <Badge variant="default">
                {step.label}: {summary.funnel[step.key]} of {summary.readers}
              </Badge>
            </li>
          ))}
        </ul>

        <h3 className="mt-6 text-sm font-medium text-text">Actions this week</h3>
        {summary.actions_7d.length === 0 ? (
          <p className="mt-2 text-sm text-faint">No logged actions in the last 7 days.</p>
        ) : (
          <ul className="mt-2 space-y-1">
            {summary.actions_7d.map((a) => (
              <li key={a.action} className="flex justify-between gap-3 text-sm text-text">
                <span>{a.label}</span>
                <span className="font-mono text-muted">{a.count}</span>
              </li>
            ))}
          </ul>
        )}

        <p className="mt-4 text-xs text-faint">
          {summary.logging_since
            ? `Actions are logged from ${parseUtc(summary.logging_since).toLocaleDateString()}. Counts and setup come from each reader's saved data.`
            : 'No actions logged yet. Counts and setup come from each reader\u2019s saved data.'}
          {summary.sign_ins_available ? '' : ' Sign-in times could not be read from Supabase.'} No
          titles, reviews or searches are shown here.
        </p>
      </Card>

      <Card className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
          <h2 className="font-display text-lg font-semibold text-text">Each reader</h2>
          <label className="flex items-center gap-2 text-xs text-muted">
            <input
              type="checkbox"
              checked={includeAdmins}
              onChange={(e) => {
                setIncludeAdmins(e.target.checked);
                setOffset(0);
              }}
            />
            Include admins
          </label>
        </div>
        {readers.length === 0 ? (
          <p className="p-5 text-sm text-faint">No readers yet.</p>
        ) : (
          <div className="mt-4 divide-y divide-border">
            {readers.map((r) => (
              <ReaderRow key={r.user_id} reader={r} onShowActivity={showFeedFor} />
            ))}
          </div>
        )}
      </Card>

      <Card className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
          <h2 className="font-display text-lg font-semibold text-text">Recent activity</h2>
          <Field label="Reader">
            {(p) => (
              <select
                {...p}
                value={feedUser}
                onChange={(e) => showFeedFor(e.target.value)}
                className="rounded-lg border border-border-strong bg-base px-2 py-1 text-xs text-text focus:border-accent focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-base"
              >
                <option value="">All readers</option>
                {readers
                  .filter((r) => !r.user_id.startsWith('invite:'))
                  .map((r) => (
                    <option key={r.user_id} value={r.user_id}>
                      {readerName(r)}
                    </option>
                  ))}
              </select>
            )}
          </Field>
        </div>
        {feedLoading ? (
          <div className="flex justify-center p-8">
            <Spinner label="Loading activity" />
          </div>
        ) : !feed || feed.events.length === 0 ? (
          <p className="p-5 text-sm text-faint">No activity logged yet.</p>
        ) : (
          <div className="mt-4 divide-y divide-border">
            {feed.events.map((e) => (
              <ActivityRow key={e.id} event={e} />
            ))}
          </div>
        )}
        {feed ? (
          <Pagination
            offset={offset}
            limit={PAGE_SIZE}
            total={feed.total}
            onPrev={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
            onNext={() => setOffset(offset + PAGE_SIZE)}
          />
        ) : null}
      </Card>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-xs text-faint">{label}</dt>
      <dd className="font-display text-2xl font-semibold text-text">{value}</dd>
    </div>
  );
}

function ReaderRow({
  reader,
  onShowActivity,
}: {
  reader: AdminReader;
  onShowActivity: (userId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const c = reader.counts;
  const canFilter = !reader.user_id.startsWith('invite:');

  return (
    <div className="px-5 py-4">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full flex-wrap items-start justify-between gap-3 text-left"
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-text">{readerName(reader)}</p>
          <p className="text-xs text-faint">
            <span title={fullTime(reader.last_active_at)}>
              Active {timeAgo(reader.last_active_at)}
            </span>
            {' \u00b7 '}
            <span title={fullTime(reader.last_sign_in_at)}>
              Signed in {timeAgo(reader.last_sign_in_at)}
            </span>
            {reader.active_days_7d > 0
              ? ` \u00b7 ${reader.active_days_7d} day${reader.active_days_7d !== 1 ? 's' : ''} this week`
              : ''}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {reader.is_admin ? <Badge variant="accent">admin</Badge> : null}
          {reader.status ? (
            <Badge variant={STATUS_VARIANT[reader.status] ?? 'default'}>{reader.status}</Badge>
          ) : null}
        </div>
      </button>

      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1" aria-label="Setup progress">
        {SETUP_STEPS.map((step) => {
          const done = reader.setup[step.key];
          return (
            <li
              key={step.key}
              className={[
                'flex items-center gap-1 text-xs',
                done ? 'text-success' : 'text-faint',
              ].join(' ')}
            >
              {done ? (
                <Check className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Circle className="h-3 w-3" aria-hidden="true" />
              )}
              {step.label}
              <span className="sr-only">{done ? ' done' : ' not yet'}</span>
            </li>
          );
        })}
      </ul>

      {open ? (
        <div className="mt-4 space-y-4">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
            <Count label="Books" value={c.books} />
            <Count label="To read" value={c.to_read} />
            <Count label="Rated" value={c.rated} />
            <Count label="Reviews" value={c.reviews} />
            <Count label="Recommendation runs" value={c.recommendation_runs} />
            <Count label="Picks kept" value={c.picks_kept} />
            <Count label="Picks passed" value={c.picks_passed} />
            <Count label="Already read" value={c.picks_already_read} />
            <Count label="Reading goals" value={c.goals} />
            <Count label="Movies and shows" value={c.titles} />
            <Count label="Feedback sent" value={c.feedback} />
            <Count label="AI calls" value={c.ai_calls} />
            <Count label="AI cost" value={`$${c.ai_cost_usd.toFixed(2)}`} />
          </dl>
          <p className="text-xs text-faint">
            Joined {reader.joined_at ? parseUtc(reader.joined_at).toLocaleDateString() : 'not yet'}
            {reader.invited_at
              ? ` \u00b7 invited ${parseUtc(reader.invited_at).toLocaleDateString()}`
              : ''}
          </p>
          {reader.actions_30d.length > 0 ? (
            <div>
              <h4 className="text-xs font-medium text-text">Logged actions, last 30 days</h4>
              <ul className="mt-1 space-y-0.5">
                {reader.actions_30d.map((a) => (
                  <li key={a.action} className="flex justify-between gap-3 text-xs text-muted">
                    <span>{a.label}</span>
                    <span className="font-mono">{a.count}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {canFilter ? (
            <button
              type="button"
              onClick={() => onShowActivity(reader.user_id)}
              className="text-xs font-medium text-accent hover:underline"
            >
              Show their activity
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Count({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-faint">{label}</dt>
      <dd className="font-mono text-text">{value}</dd>
    </div>
  );
}

function ActivityRow({ event }: { event: AdminActivityEvent }) {
  return (
    <div className="flex items-center justify-between gap-3 px-5 py-3">
      <div className="min-w-0">
        <p className="truncate text-sm text-text">{event.label}</p>
        <p className="truncate text-xs text-faint">{readerName(event)}</p>
      </div>
      <span className="shrink-0 text-xs text-muted" title={fullTime(event.created_at)}>
        {timeAgo(event.created_at)}
      </span>
    </div>
  );
}
