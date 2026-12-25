'use client';

import { useEffect, useState } from 'react';
import { Download, RotateCcw, Share2 } from 'lucide-react';
import type { ArchetypeOut } from '@/lib/api';
import { useToast } from '@/components/ui';
import { readerSprite } from '@/lib/readerSprites';
import type { YearBook, YearReviewData } from '@/lib/yearReview';
import { cardStats, renderYearCard } from './yearCard';

const action =
  'inline-flex min-h-11 items-center gap-2 rounded-lg border border-text/35 px-4 text-sm font-semibold hover:border-text';

/** The last step: the card, and ways to keep it. */
export default function YearCardStep({
  data,
  crown,
  name,
  archetype,
  onReplay,
}: {
  data: YearReviewData;
  crown: YearBook | null;
  name: string | null;
  archetype: ArchetypeOut | null;
  onReplay: () => void;
}) {
  const toast = useToast();
  const [card, setCard] = useState<{ url: string; file: File } | 'failed' | null>(null);
  const code = archetype?.code ?? null;
  const typeName = archetype?.name ?? null;

  useEffect(() => {
    let live = true;
    let url: string | null = null;
    renderYearCard({
      data,
      crown,
      name,
      archetype: typeName ? { name: typeName, spriteSrc: readerSprite(code)?.src ?? null } : null,
    })
      .then((blob) => {
        if (!live) return;
        url = URL.createObjectURL(blob);
        setCard({
          url,
          file: new File([blob], `shelfsprite-${data.year}.png`, { type: 'image/png' }),
        });
      })
      .catch(() => {
        if (live) setCard('failed');
      });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [data, crown, name, code, typeName]);

  const ready = card !== null && card !== 'failed' ? card : null;
  const canShare =
    ready !== null &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [ready.file] });

  async function share() {
    if (!ready) return;
    try {
      await navigator.share({ files: [ready.file] });
    } catch (e) {
      // Closing the share sheet rejects with AbortError, which is not a failure.
      if (!(e instanceof DOMException && e.name === 'AbortError')) {
        toast.error('Sharing did not work here. Save the image instead.');
      }
    }
  }

  const facts = [
    ...cardStats(data).map((s) => `${s.label}: ${s.value}`),
    ...(crown ? [`book of the year: ${crown.title}`] : []),
  ].join('; ');

  return (
    <div className="flex min-h-0 flex-1 flex-col items-center gap-4 lg:h-full">
      {card === 'failed' ? (
        <div className="w-full rounded-lg border border-text/25 p-5">
          <p className="text-sm text-text/80">
            This browser could not draw the picture, so here it is in words.
          </p>
          <ul className="mt-3 space-y-1 text-[15px]">
            {cardStats(data).map((s) => (
              <li key={s.label}>
                {s.value} ({s.label})
              </li>
            ))}
            {crown && <li>{crown.title} (book of the year)</li>}
          </ul>
        </div>
      ) : ready ? (
        // A blob URL made in this tab: next/image has nothing to optimize.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={ready.url}
          alt={`Your ${data.year} card. ${facts}.`}
          className="year-copy min-h-0 max-w-full flex-1 rounded-md object-contain shadow-2xl"
        />
      ) : (
        <p role="status" className="flex-1 content-center text-sm text-text/75">
          Drawing your card{'\u2026'}
        </p>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        {canShare && (
          <button type="button" onClick={() => void share()} className={action}>
            <Share2 size={16} aria-hidden="true" /> Share
          </button>
        )}
        {ready && (
          <a href={ready.url} download={ready.file.name} className={action}>
            <Download size={16} aria-hidden="true" /> Save image
          </a>
        )}
        <button type="button" onClick={onReplay} className={action}>
          <RotateCcw size={16} aria-hidden="true" /> Watch again
        </button>
      </div>
    </div>
  );
}
