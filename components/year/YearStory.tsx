'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from 'react';
import Link from 'next/link';
import { useReducedMotion } from 'framer-motion';
import { ArrowLeft, Check, X } from 'lucide-react';
import type { ArchetypeOut } from '@/lib/api';
import {
  buildYearBeats,
  crowned,
  longDate,
  MONTHS,
  monthsBeat,
  type BeatKind,
  type Line,
  type YearBeat,
} from '@/lib/yearBeats';
import type { YearBook, YearReviewData } from '@/lib/yearReview';
import {
  aboveLayout,
  clearedLayout,
  columnsLayout,
  facingLayout,
  groupedLayout,
  jitter,
  pileLayout,
  shelfLayout,
  type ShelfLayout,
} from '@/lib/yearShelf';
import ShelfStage from './ShelfStage';
import YearCardStep from './YearCardStep';
import { trapTab } from './trapTab';
import YearDates from './YearDates';

/** One deep ground per step, all dark enough for cream text and the cloth colors. */
const GROUND: Record<BeatKind, string> = {
  open: '#191613',
  count: '#1c2f29',
  guess: '#1f2a3d',
  months: '#1f2a3d',
  pages: '#3a1d20',
  genres: '#231f1b',
  authors: '#33233b',
  wait: '#38281a',
  published: '#15323a',
  ratings: '#3a1d20',
  words: '#2a2a1c',
  crown: '#1c2f29',
  next: '#1f2a3d',
  card: '#191613',
};

const SWIPE_PX = 56;

export function RichLine({ line }: { line: Line }) {
  return (
    <>
      {line.map((part, i) =>
        typeof part === 'string' ? (
          part
        ) : (
          <cite key={i} className="italic">
            {part.book}
          </cite>
        )
      )}
    </>
  );
}

function CountUp({ value, still }: { value: number; still: boolean }) {
  const [shown, setShown] = useState(still ? value : 0);
  useEffect(() => {
    if (still) return;
    const DURATION = 1300;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      // A frame can carry a time from just before `start`; without the floor it counts from below 0.
      const t = Math.min(1, Math.max(0, (now - start) / DURATION));
      setShown(Math.round(value * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, still]);
  return (
    <>
      <span className="sr-only">{value.toLocaleString('en-US')}</span>
      <span aria-hidden="true" className="tabular-nums">
        {(still ? value : shown).toLocaleString('en-US')}
      </span>
    </>
  );
}

function crownKey(year: number): string {
  return `shelfsprite:book-of-the-year:${year}`;
}

function savedCrown(data: YearReviewData): number | null {
  try {
    const id = Number(window.localStorage.getItem(crownKey(data.year)));
    return data.shortlist.includes(id) ? id : null;
  } catch {
    return null; // Storage is off; the choice lasts as long as the page.
  }
}

function arrange(beat: YearBeat, data: YearReviewData, width: number, height: number): ShelfLayout {
  const { books } = data;
  switch (beat.kind) {
    case 'open':
      return aboveLayout(books, width, height);
    case 'count':
    case 'guess':
      return shelfLayout(books, width, height);
    case 'months':
    case 'published':
    case 'ratings':
      return columnsLayout(books, beat.groups ?? [], width, height);
    case 'pages':
      return pileLayout(books, width, height);
    case 'genres':
      return groupedLayout(books, beat.groups ?? [], width, height);
    case 'authors':
    case 'wait':
    case 'words':
    case 'crown':
      return facingLayout(books, beat.ids ?? [], width, height);
    case 'next':
    case 'card':
      return clearedLayout(books, width, height);
  }
}

export default function YearStory({
  data,
  name,
  archetype,
  onClose,
  onDatesSaved,
}: {
  data: YearReviewData;
  name: string | null;
  archetype: ArchetypeOut | null;
  onClose: () => void;
  /** Finish dates changed; the page should fetch the year again. */
  onDatesSaved: () => void;
}) {
  const still = useReducedMotion() ?? false;
  const beats = useMemo(() => buildYearBeats(data, { name }), [data, name]);
  const [index, setIndex] = useState(0);
  const [guess, setGuess] = useState<number | null>(null);
  const [crown, setCrown] = useState<number | null>(() => savedCrown(data));
  const [picked, setPicked] = useState<number | null>(null);
  const [dating, setDating] = useState(false);

  const at = Math.min(index, beats.length - 1);
  const raw = beats[at];
  const beat = useMemo(
    () => (raw.kind === 'months' ? monthsBeat(data, guess) : raw),
    [raw, data, guess]
  );

  const layerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  const downRef = useRef<{ x: number; y: number; mouse: boolean } | null>(null);
  const [area, setArea] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  // The text above the stage changes height from step to step, so the stage is measured before
  // each paint and the books travel in one layer that covers both.
  const measure = useCallback(() => {
    const layer = layerRef.current?.getBoundingClientRect();
    const stage = stageRef.current?.getBoundingClientRect();
    if (!layer || !stage || stage.width === 0) return;
    const next = {
      x: Math.round(stage.left - layer.left),
      y: Math.round(stage.top - layer.top + (layerRef.current?.scrollTop ?? 0)),
      w: Math.round(stage.width),
      h: Math.round(stage.height),
    };
    setArea((prev) =>
      prev && prev.x === next.x && prev.y === next.y && prev.w === next.w && prev.h === next.h
        ? prev
        : next
    );
  }, []);
  // Every step scrolls in the same layer, so a tall one would hand its scroll position on.
  useLayoutEffect(() => {
    if (layerRef.current) layerRef.current.scrollTop = 0;
  }, [at]);
  useLayoutEffect(measure, [measure, at, guess, crown, dating]);
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    if (stageRef.current) observer.observe(stageRef.current);
    if (layerRef.current) observer.observe(layerRef.current);
    return () => observer.disconnect();
    // The card step has no stage, so coming back from it makes a new one.
  }, [measure, dating, beat.kind]);

  const layout = useMemo(
    () => (area ? arrange(beat, data, area.w, area.h) : null),
    [area, beat, data]
  );

  const go = useCallback(
    (by: number) => {
      setPicked(null);
      setIndex((i) => Math.max(0, Math.min(Math.min(i, beats.length - 1) + by, beats.length - 1)));
    },
    [beats.length]
  );

  // Move focus to the new step's words, so a screen reader reads them and Tab starts there.
  useEffect(() => {
    if (!dating) copyRef.current?.focus({ preventScroll: true });
  }, [at, dating]);

  useEffect(() => {
    if (dating) return;
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
      else if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dating, go, onClose]);

  function choose(id: number) {
    setCrown(id);
    try {
      window.localStorage.setItem(crownKey(data.year), String(id));
    } catch {
      // Storage is off; the choice still reaches the card.
    }
  }

  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    const down = downRef.current;
    downRef.current = null;
    if (!down) return;
    const dx = e.clientX - down.x;
    const dy = e.clientY - down.y;
    // A mouse drag is somebody selecting text.
    if (!down.mouse && Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5) {
      go(dx < 0 ? 1 : -1);
      return;
    }
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8 || !layout || !area || !layerRef.current) return;
    if (beat.kind === 'crown' || (e.target as HTMLElement).closest('a,button')) return;
    const rect = layerRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left - area.x;
    const y = e.clientY - rect.top + layerRef.current.scrollTop - area.y;
    // A few pixels of slack: in a big year a spine is narrower than a fingertip.
    let hit: { id: number; off: number } | null = null;
    layout.boxes.forEach((b, i) => {
      if (b.opacity === 0) return;
      const off = Math.max(b.x - x, 0, x - (b.x + b.w)) + Math.max(b.y - y, 0, y - (b.y + b.h));
      if (off <= 8 && (hit === null || off < hit.off)) hit = { id: data.books[i].id, off };
    });
    const id = (hit as { id: number } | null)?.id ?? null;
    setPicked((prev) => (prev === id ? null : id));
  }

  if (dating) {
    return (
      <YearDates
        data={data}
        onDone={(saved) => {
          setDating(false);
          if (saved) onDatesSaved();
        }}
      />
    );
  }

  const last = at === beats.length - 1;
  const pickedBook = data.books.find((b) => b.id === picked) ?? null;
  const caption = pickedBook
    ? [
        pickedBook.title,
        pickedBook.author,
        `finished ${longDate(pickedBook.date_read, data.year)}`,
        pickedBook.rating !== null
          ? `${pickedBook.rating} ${pickedBook.rating === 1 ? 'star' : 'stars'}`
          : null,
      ]
        .filter(Boolean)
        .join(', ')
    : null;
  const chosenTitle = beat.kind === 'crown' ? data.books.find((b) => b.id === crown)?.title : null;

  return (
    <div
      className="year-frame fixed inset-0 z-60 flex h-dvh flex-col text-text"
      style={{ ['--year-ground' as string]: GROUND[beat.kind] }}
      onKeyDown={trapTab}
      role="dialog"
      aria-modal="true"
      aria-label={`Your ${data.year} in books`}
    >
      <header className="mx-auto flex w-full max-w-6xl items-center gap-3 px-5 pt-[max(12px,env(safe-area-inset-top))]">
        <div className="flex flex-1 gap-1" aria-hidden="true">
          {beats.map((b, i) => (
            <span
              key={b.kind}
              className={`h-1 flex-1 rounded-full transition-colors duration-500 ${i <= at ? 'bg-text' : 'bg-text/25'}`}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full text-text/80 hover:text-text"
        >
          <X size={22} aria-hidden="true" />
        </button>
      </header>

      <div
        ref={layerRef}
        onPointerDown={(e) => {
          downRef.current = e.isPrimary
            ? { x: e.clientX, y: e.clientY, mouse: e.pointerType === 'mouse' }
            : null;
        }}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          downRef.current = null;
        }}
        className="relative mx-auto flex min-h-0 w-full max-w-6xl flex-1 touch-pan-y flex-col gap-5 overflow-x-clip overflow-y-auto px-5 pb-3 pt-3 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center lg:gap-14"
      >
        <div
          key={at}
          ref={copyRef}
          tabIndex={-1}
          className="year-copy relative z-1 max-w-xl focus:outline-hidden"
        >
          <p className="sr-only">
            Part {at + 1} of {beats.length}
          </p>
          <StepCopy beat={beat} still={still} />

          {beat.kind === 'open' && data.undated.count > 0 && (
            <p className="mt-4 text-sm leading-relaxed text-text/80">
              {data.undated.count === 1
                ? 'One book on your read shelf has no finish date, so it is left out.'
                : `${data.undated.count.toLocaleString('en-US')} books on your read shelf have no finish date, so they are left out.`}{' '}
              <button
                type="button"
                onClick={() => setDating(true)}
                className="inline-flex min-h-6 underline underline-offset-4 hover:text-text"
              >
                Add finish dates
              </button>
            </p>
          )}

          {beat.kind === 'count' && (
            <>
              {data.books.length > 1 && (
                <p className="mt-3 text-sm text-text/75">Tap a book to see which one it is.</p>
              )}
              <ul className="sr-only">
                {data.books.map((b) => (
                  <li key={b.id}>
                    {b.title}
                    {b.author ? ` by ${b.author}` : ''}, finished {longDate(b.date_read, data.year)}
                  </li>
                ))}
              </ul>
            </>
          )}

          {beat.kind === 'guess' && (
            <div className="mt-5 flex flex-wrap gap-2">
              {beat.options!.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setGuess(m);
                    go(1);
                  }}
                  className="min-h-12 flex-1 rounded-lg border border-text/45 px-4 font-display text-lg font-bold transition-colors hover:border-text hover:bg-text hover:text-(--year-ground)"
                >
                  {MONTHS[m - 1]}
                </button>
              ))}
            </div>
          )}

          {beat.kind === 'next' && (
            <Link
              href="/library?tab=to-read"
              className="mt-5 inline-flex min-h-11 items-center text-[15px] underline underline-offset-4"
            >
              Open my to-read shelf
            </Link>
          )}

          {chosenTitle && (
            <p className="mt-3 text-[15px] leading-relaxed" role="status">
              You chose <cite className="italic">{chosenTitle}</cite>. It goes on your card at the
              end.
            </p>
          )}
        </div>

        {beat.kind === 'card' ? (
          <YearCardStep
            data={data}
            crown={crowned(data, crown)}
            name={name}
            archetype={archetype}
            onReplay={() => {
              setGuess(null);
              setIndex(0);
            }}
          />
        ) : (
          <div ref={stageRef} className="relative min-h-[180px] flex-1 lg:h-full lg:max-h-[640px]">
            {beat.kind === 'next' && area && (
              <WaitingShelf count={data.to_read.count} width={area.w} height={area.h} />
            )}
            {beat.kind === 'crown' &&
              layout &&
              beat.ids!.map((id) => {
                const i = data.books.findIndex((b) => b.id === id);
                const box = layout.boxes[i];
                const book = data.books[i];
                const on = crown === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={on}
                    aria-label={`${book.title}${book.author ? ` by ${book.author}` : ''}`}
                    onClick={() => choose(id)}
                    className={`absolute z-2 rounded-sm transition-shadow ${on ? 'shadow-[0_0_0_4px_var(--text)]' : 'hover:shadow-[0_0_0_2px_var(--text)]'}`}
                    style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
                  >
                    {on && (
                      <span className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full bg-text text-(--year-ground)">
                        <Check size={16} strokeWidth={3} aria-hidden="true" />
                      </span>
                    )}
                  </button>
                );
              })}
          </div>
        )}

        {layout && area && (
          <ShelfStage
            books={data.books}
            layout={layout}
            left={area.x}
            top={area.y}
            still={still}
            picked={picked}
          />
        )}
      </div>

      <footer className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-5 pb-[max(16px,env(safe-area-inset-bottom))]">
        <p className="min-h-10 content-center text-center text-sm leading-snug" aria-live="polite">
          {caption}
        </p>
        <div className="flex gap-3 lg:justify-end">
          {at > 0 && (
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label="Back"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-text/35 hover:border-text"
            >
              <ArrowLeft size={20} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={() => (last ? onClose() : go(1))}
            className="h-12 flex-1 rounded-lg bg-text px-8 text-[15px] font-semibold text-(--bg) transition-transform active:scale-[0.98] lg:flex-none lg:min-w-52"
          >
            {last
              ? 'Done'
              : beat.kind === 'open'
                ? 'Start'
                : beat.kind === 'guess'
                  ? 'Show me'
                  : 'Next'}
          </button>
        </div>
      </footer>
    </div>
  );
}

/** The to-read shelf in outline: books that are not part of any year yet. */
function WaitingShelf({ count, width, height }: { count: number; width: number; height: number }) {
  const blanks = Array.from({ length: Math.min(count, 150) }, (_, i): YearBook => ({
    id: i + 1,
    title: '',
    author: null,
    date_read: '',
    date_added: null,
    pages: 140 + Math.round(jitter(i + 1, 5) * 480),
    year_published: null,
    rating: null,
    genre: 'unknown',
    cover_url: null,
  }));
  const layout = shelfLayout(blanks, width, height);
  return (
    <svg
      className="year-copy absolute inset-0 text-text/60"
      width={width}
      height={height}
      aria-hidden="true"
    >
      {layout.boxes.map((b, i) => (
        <rect
          key={i}
          x={b.x + 1}
          y={b.y + 1}
          width={Math.max(1, b.w - 2)}
          height={b.h - 1}
          transform={b.lean ? `rotate(${b.lean} ${b.x} ${b.y + b.h})` : undefined}
          fill="none"
          stroke="currentColor"
        />
      ))}
      {layout.boards.map((b, i) => (
        <rect key={i} x={b.x} y={b.y} width={b.w} height={2} fill="currentColor" />
      ))}
    </svg>
  );
}

function StepCopy({ beat, still }: { beat: YearBeat; still: boolean }) {
  return (
    <>
      <h1
        className={
          beat.quote
            ? 'text-[15px] font-semibold leading-snug'
            : 'font-display text-[1.75rem] font-bold leading-[1.12] tracking-tight sm:text-4xl'
        }
        style={beat.quote ? { fontFamily: 'inherit' } : undefined}
      >
        {beat.figure && (
          <span className="block text-[4.5rem] font-extrabold leading-[0.95] tracking-tight sm:text-8xl">
            <CountUp value={beat.figure.value} still={still} />
          </span>
        )}{' '}
        <RichLine line={beat.title} />
      </h1>
      {beat.quote && (
        <blockquote
          className={`mt-4 font-display font-bold leading-[1.25] ${beat.quote.text.length > 140 ? 'text-xl sm:text-3xl' : 'text-[1.6rem] sm:text-4xl'}`}
        >
          {'\u201c'}
          {beat.quote.text}
          {beat.quote.cut ? '\u2026' : ''}
          {'\u201d'}
        </blockquote>
      )}
      {beat.body.map((line, i) => (
        <p key={i} className="mt-3 text-[15px] leading-relaxed text-text/90">
          <RichLine line={line} />
        </p>
      ))}
    </>
  );
}
