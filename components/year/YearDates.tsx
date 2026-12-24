'use client';

import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { api } from '@/lib/api';
import BookCover from '@/components/BookCover';
import { Button } from '@/components/ui';
import { localIsoDate, type YearReviewData } from '@/lib/yearReview';
import { trapTab } from './trapTab';

type RowState = 'saving' | 'saved' | 'failed' | 'future';

/**
 * Finish dates for read books that never got one: pasted lists, quick ratings, and Goodreads
 * rows exported without a date. Each date saves as it is picked.
 */
export default function YearDates({
  data,
  onDone,
}: {
  data: YearReviewData;
  /** `saved` is true when at least one date changed. */
  onDone: (saved: boolean) => void;
}) {
  const [rows, setRows] = useState<Record<number, RowState>>({});
  const [changed, setChanged] = useState(false);
  const today = localIsoDate();
  const { books, count } = data.undated;
  const saving = Object.values(rows).includes('saving');
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), []);

  async function save(id: number, value: string) {
    // Typing a year by hand passes through 0002, 0020 and 0202 on the way to 2026.
    const waiting = value < '1900-01-01';
    if (waiting || value > today) {
      setRows(({ [id]: _, ...rest }) => (waiting ? rest : { ...rest, [id]: 'future' }));
      return;
    }
    setRows((r) => ({ ...r, [id]: 'saving' }));
    try {
      await api.saveFinishDates([{ id, date_read: value }]);
      setRows((r) => ({ ...r, [id]: 'saved' }));
      setChanged(true);
    } catch {
      setRows((r) => ({ ...r, [id]: 'failed' }));
    }
  }

  return (
    <div
      className="fixed inset-0 z-60 flex h-dvh flex-col bg-base text-text"
      role="dialog"
      aria-modal="true"
      aria-labelledby="year-dates-title"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') trapTab(e);
        else if (!saving) onDone(changed);
      }}
    >
      <div className="mx-auto w-full max-w-2xl px-5 pb-4 pt-[max(24px,env(safe-area-inset-top))]">
        <h1
          id="year-dates-title"
          ref={headingRef}
          tabIndex={-1}
          className="font-display text-2xl font-bold focus:outline-hidden"
        >
          When did you finish these?
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          A rough date is fine. Books you finished in {data.year} join this year, and the rest can
          stay as they are.
          {count > books.length &&
            ` Showing the ${books.length} added most recently, out of ${count.toLocaleString('en-US')}.`}
        </p>
      </div>
      <ul className="mx-auto min-h-0 w-full max-w-2xl flex-1 divide-y divide-border overflow-y-auto border-y border-border px-5">
        {books.map((b) => (
          <li key={b.id} className="flex items-center gap-4 py-3">
            <BookCover book={b} className="h-16 w-11" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold leading-snug">{b.title}</p>
              <p className="truncate text-xs text-muted">{b.author ?? 'Unknown author'}</p>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <input
                  type="date"
                  aria-label={`Finish date for ${b.title}`}
                  max={today}
                  readOnly={rows[b.id] === 'saving'}
                  onChange={(e) => void save(b.id, e.target.value)}
                  className="min-h-11 rounded-lg border border-border-strong bg-surface px-3 text-sm"
                />
                <span role="status" className="text-xs">
                  {rows[b.id] === 'saving' && <span className="text-muted">Saving{'\u2026'}</span>}
                  {rows[b.id] === 'saved' && (
                    <span className="inline-flex items-center gap-1 text-success">
                      <Check size={14} aria-hidden="true" /> Saved
                    </span>
                  )}
                  {rows[b.id] === 'future' && (
                    <span className="text-danger">That date has not happened yet.</span>
                  )}
                  {rows[b.id] === 'failed' && (
                    <span className="text-danger">That did not save. Pick the date again.</span>
                  )}
                </span>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <div className="mx-auto w-full max-w-2xl px-5 pb-[max(16px,env(safe-area-inset-bottom))] pt-4">
        <Button className="h-12 w-full" disabled={saving} onClick={() => onDone(changed)}>
          Done
        </Button>
      </div>
    </div>
  );
}
