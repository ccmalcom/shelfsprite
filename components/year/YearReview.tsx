'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import useSWR, { mutate } from 'swr';
import {
  api,
  ARCHETYPE_KEY,
  GOALS_KEY,
  yearReviewKey,
  type ArchetypeOut,
  type UserProfile,
} from '@/lib/api';
import { localIsoDate, reviewYear, yearOpenedKey, type YearReviewData } from '@/lib/yearReview';
import { trapTab } from './trapTab';
import YearDates from './YearDates';
import YearStory from './YearStory';

function Notice({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div
      ref={ref}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
        else trapTab(e);
      }}
      className="fixed inset-0 z-60 flex h-dvh flex-col items-center justify-center gap-4 bg-base px-6 text-center text-text focus:outline-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Your year in books"
    >
      {children}
      <button
        type="button"
        onClick={onClose}
        className="min-h-11 text-sm text-muted underline underline-offset-4 hover:text-text"
      >
        Back to Home
      </button>
    </div>
  );
}

const main = 'min-h-12 rounded-lg bg-text px-8 text-[15px] font-semibold text-(--bg)';

export default function YearReview() {
  const router = useRouter();
  // Fixed when the page opens, so midnight cannot swap the year halfway through.
  const [{ today, year }] = useState(() => {
    const now = localIsoDate();
    return { today: now, year: reviewYear(now) };
  });
  const [dating, setDating] = useState(false);
  // Each opening, and each saved date, asks afresh. An answer from an earlier visit would show
  // first and then change under the reader, moving them to another step.
  const [visit, setVisit] = useState(() => Date.now());
  const {
    data,
    error,
    mutate: refresh,
  } = useSWR<YearReviewData>(yearReviewKey(year, visit), () => api.yearReview(year, today), {
    // Switching to another app and back must not rearrange the story halfway through.
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    keepPreviousData: false,
  });
  const { data: profile, error: profileError } = useSWR<UserProfile>('user-profile', () =>
    api.getProfile()
  );
  const { data: archetype, error: archetypeError } = useSWR<ArchetypeOut | null>(
    ARCHETYPE_KEY,
    () => api.getArchetype()
  );

  // Replaces, so Back on Home leaves the app instead of opening the story again.
  const close = () => router.replace('/');
  // The app's own page is still underneath; keep it from scrolling.
  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = before;
    };
  }, []);
  const opened = data !== undefined && data.books.length > 0;
  useEffect(() => {
    if (!opened) return;
    try {
      window.localStorage.setItem(yearOpenedKey(year), '1');
    } catch {
      // Storage is off; Home keeps showing the full banner.
    }
  }, [opened, year]);

  // A changed date moves the shelf, the goals and the library lists.
  function datesSaved() {
    void mutate(GOALS_KEY, undefined, { revalidate: true });
    void mutate('books-read', undefined, { revalidate: true });
    setVisit(Date.now());
  }

  if (error && !data) {
    return (
      <Notice onClose={close}>
        <h1 className="font-display text-2xl font-bold">Your year did not load.</h1>
        <p className="max-w-sm text-sm text-muted">
          Nothing is lost. Check your connection and try again.
        </p>
        <button type="button" className={main} onClick={() => void refresh()}>
          Try again
        </button>
      </Notice>
    );
  }
  // The name and reader type only decorate the page, so a failure there does not hold it up.
  const settled =
    (profile !== undefined || profileError !== undefined) &&
    (archetype !== undefined || archetypeError !== undefined);
  if (!data || !settled) {
    return (
      <Notice onClose={close}>
        <p role="status" className="text-[15px] text-muted motion-safe:animate-pulse">
          Taking the year&apos;s books off your shelf{'\u2026'}
        </p>
      </Notice>
    );
  }

  if (data.books.length === 0) {
    if (dating) {
      return (
        <YearDates
          data={data}
          onDone={(saved) => {
            setDating(false);
            if (saved) datesSaved();
          }}
        />
      );
    }
    return (
      <Notice onClose={close}>
        <h1 className="font-display text-2xl font-bold">No finished books in {year} yet.</h1>
        <p className="max-w-sm text-sm leading-relaxed text-muted">
          {data.undated.count > 0
            ? `${data.undated.count.toLocaleString('en-US')} ${data.undated.count === 1 ? 'book on your read shelf has' : 'books on your read shelf have'} no finish date. Add the ones you finished this year and come back.`
            : 'Mark a book finished and it will show up here.'}
        </p>
        {data.undated.count > 0 && (
          <button type="button" className={main} onClick={() => setDating(true)}>
            Add finish dates
          </button>
        )}
      </Notice>
    );
  }

  return (
    <YearStory
      data={data}
      name={profile?.display_name ?? null}
      archetype={archetype ?? null}
      onClose={close}
      onDatesSaved={datesSaved}
    />
  );
}
