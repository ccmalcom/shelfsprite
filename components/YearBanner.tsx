'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { api, GOALS_KEY, type GoalsResponse } from '@/lib/api';
import { inReviewSeason, localIsoDate, reviewYear, yearOpenedKey } from '@/lib/yearReview';

const noChange = () => () => {};

/**
 * Home's way into the year page, shown in December and January. Renders nothing on the server
 * (its date is not the reader's) and nothing for a reader with no read books at all.
 */
export default function YearBanner() {
  const today = useSyncExternalStore(noChange, localIsoDate, () => null);
  const inSeason = today !== null && inReviewSeason(today);
  const year = today === null ? null : reviewYear(today);
  const opened = useSyncExternalStore(
    noChange,
    () => {
      try {
        return year !== null && window.localStorage.getItem(yearOpenedKey(year)) !== null;
      } catch {
        return false;
      }
    },
    () => false
  );

  // Always by year. Without one the server answers for its own, which on New Year's Eve in the
  // evening is already the empty next one.
  const { data } = useSWR<GoalsResponse>(inSeason ? [GOALS_KEY, year] : null, () =>
    api.listGoals(year!)
  );
  if (!inSeason || !data || data.stats.books + data.stats.undated === 0) return null;

  if (opened) {
    return (
      <p className="mt-4 text-sm text-muted">
        <Link href="/year" className="inline-flex min-h-6 underline underline-offset-4">
          Open your {year} in books again
        </Link>
      </p>
    );
  }
  return (
    <Link
      href="/year"
      className="mt-6 flex items-center justify-between gap-4 rounded-xl bg-text px-5 py-4 text-(--bg)"
    >
      <span className="font-display text-xl font-bold leading-tight">
        Your {year} in books is ready.
      </span>
      <span className="shrink-0 text-sm font-semibold underline underline-offset-4">Open it</span>
    </Link>
  );
}
