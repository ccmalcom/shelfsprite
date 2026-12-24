'use client';

import { useState } from 'react';
import Image from 'next/image';
import { GENRES, SPINE_INK } from '@/lib/yearGenres';
import type { YearBook } from '@/lib/yearReview';
import { jitter, type Box, type ShelfLayout } from '@/lib/yearShelf';

/** The whole cascade, however many books there are. */
const CASCADE_MS = 900;

/** As large as the spine is thick, but smaller for a long title that would otherwise be cut. */
function titleSize(title: string, box: Box): number {
  const across = Math.min(box.w, box.h);
  const along = Math.max(box.w, box.h) - 22;
  return Math.min(13, Math.max(8.5, Math.min(across * 0.52, along / (title.length * 0.54))));
}

function Spine({
  book,
  box,
  delay,
  dx,
  dy,
  lit,
}: {
  book: YearBook;
  box: Box;
  delay: number;
  dx: number;
  dy: number;
  lit: boolean;
}) {
  // Covers load only once a step faces the book out, so a big year does not fetch hundreds.
  const [wanted, setWanted] = useState(false);
  const [failed, setFailed] = useState(false);
  if (box.cover && !wanted) setWanted(true);

  const lying = box.w > box.h;
  return (
    <div
      className="year-book"
      data-banded={jitter(book.id, 3) > 0.45 || undefined}
      data-lying={lying || undefined}
      data-lit={lit || undefined}
      style={{
        transform: `translate3d(${(box.x + dx).toFixed(2)}px, ${(box.y + dy).toFixed(2)}px, 0) rotate(${box.lean ?? 0}deg)`,
        width: box.w,
        height: box.h,
        opacity: box.opacity,
        backgroundColor: GENRES[book.genre].color,
        color: SPINE_INK,
        transitionDelay: `${delay}ms`,
      }}
    >
      {box.cover ? (
        <span className="year-cover-text">
          <span className="line-clamp-5 font-display text-[15px] font-bold leading-tight">
            {book.title}
          </span>
          <span className="line-clamp-2 text-xs">{book.author}</span>
        </span>
      ) : box.title ? (
        <span
          className={box.title === 'up' ? 'year-title-up' : 'year-title-along'}
          style={{ fontSize: titleSize(book.title, box) }}
        >
          {book.title}
        </span>
      ) : null}
      {wanted && book.cover_url && !failed && (
        <Image
          src={book.cover_url}
          alt=""
          fill
          unoptimized
          draggable={false}
          className={`object-cover transition-opacity duration-500 ${box.cover ? 'opacity-100' : 'opacity-0'}`}
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}

/**
 * The year's books, one element each for the whole page, moved by CSS transitions from one
 * arrangement to the next. Decorative to assistive tech: every fact it shows is in the step's text,
 * and the first step carries the list of titles.
 */
export default function ShelfStage({
  books,
  layout,
  left,
  top,
  still,
  picked,
}: {
  books: YearBook[];
  layout: ShelfLayout;
  /** Where the stage starts inside the layer. */
  left: number;
  top: number;
  still: boolean;
  picked: number | null;
}) {
  const step = still ? 0 : Math.min(28, CASCADE_MS / Math.max(1, books.length));
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
      {layout.boards.map((b, i) => (
        <div
          key={i}
          className="year-board"
          style={{
            transform: `translate3d(${b.x + left}px, ${b.y + top}px, 0)`,
            width: b.w,
          }}
        />
      ))}
      {books.map((book, i) => (
        <Spine
          key={book.id}
          book={book}
          box={layout.boxes[i]}
          delay={i * step}
          dx={left}
          dy={top}
          lit={picked === book.id}
        />
      ))}
      {layout.tags.map((t, i) => (
        <span
          key={`${t.text}-${i}`}
          className={`year-tag ${t.strong ? 'font-semibold text-text' : 'text-text/75'}`}
          style={{ left: t.x + left, top: t.y + top, width: t.w, textAlign: t.align }}
        >
          {t.text}
        </span>
      ))}
    </div>
  );
}
