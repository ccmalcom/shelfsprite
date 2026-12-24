/**
 * The picture at the end of the year page, drawn on a canvas so what is previewed is exactly
 * what gets saved. Phone-story shape. Spines rather than covers: cover hosts send no CORS
 * headers, and one remote image would make the canvas unreadable.
 */
import { GENRES, SPINE_INK } from '@/lib/yearGenres';
import type { YearBook, YearReviewData } from '@/lib/yearReview';
import { jitter, shelfLayout } from '@/lib/yearShelf';

export const CARD_W = 1080;
export const CARD_H = 1920;

const GROUND = '#1c2f29';
const TEXT = '#f5f0e8';
const QUIET = '#c3c4b6';
const BOARD = '#58665c';
const PAD = 84;

export interface CardFacts {
  data: YearReviewData;
  crown: YearBook | null;
  name: string | null;
  archetype: { name: string; sprite: HTMLImageElement | null } | null;
  fonts: { display: string; body: string };
}

/** The facts on the card, also used as the picture's text alternative. */
export function cardStats(data: YearReviewData): { label: string; value: string }[] {
  const n = data.books.length;
  const out = [
    { label: n === 1 ? 'book finished' : 'books finished', value: n.toLocaleString('en-US') },
  ];
  if (data.pages.known >= 3 && data.pages.known * 2 >= n) {
    out.push({ label: 'pages read', value: data.pages.total.toLocaleString('en-US') });
  }
  // A tie has no winner to print.
  const [genre, runnerUp] = data.genres.counts;
  if (
    genre &&
    data.genres.unknown * 2 <= n &&
    genre.count >= 2 &&
    genre.count > (runnerUp?.count ?? 0)
  ) {
    out.push({ label: 'most-read genre', value: GENRES[genre.genre].label });
  }
  if (data.authors.top.length === 1) {
    out.push({ label: 'most-read author', value: data.authors.top[0].name });
  }
  return out;
}

/** Break text into at most `maxLines` lines, ending in an ellipsis when it does not fit. */
export function wrapText(
  measure: (s: string) => number,
  text: string,
  width: number,
  maxLines: number
): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (measure(next) <= width || !line) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  const cut = lines.length > maxLines;
  const kept = lines.slice(0, maxLines);
  return kept.map((l, i) => {
    let s = cut && i === maxLines - 1 ? `${l}\u2026` : l;
    while (measure(s) > width && s.length > 2)
      s = `${s
        .replace(/\u2026$/, '')
        .slice(0, -1)
        .trimEnd()}\u2026`;
    return s;
  });
}

export function drawYearCard(ctx: CanvasRenderingContext2D, facts: CardFacts): void {
  const { data, crown, name, archetype, fonts } = facts;
  const inner = CARD_W - PAD * 2;
  const font = (px: number, weight: number, family: string) => {
    ctx.font = `${weight} ${px}px ${family}`;
  };
  const measure = (s: string) => ctx.measureText(s).width;
  let drawing = true;
  const write = (
    text: string,
    x: number,
    y: number,
    opts: { width: number; lines: number; leading: number }
  ) => {
    const lines = wrapText(measure, text, opts.width, opts.lines);
    if (drawing) lines.forEach((l, i) => ctx.fillText(l, x, y + i * opts.leading));
    return y + (lines.length - 1) * opts.leading;
  };

  ctx.fillStyle = GROUND;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // Heading.
  ctx.fillStyle = TEXT;
  font(300, 800, fonts.display);
  ctx.fillText(String(data.year), PAD - 12, 336);
  font(64, 700, fonts.display);
  write(name ? `${name}'s year in books` : 'My year in books', PAD, 432, {
    width: inner,
    lines: 1,
    leading: 0,
  });

  // The shelf, in the order the books were finished.
  const shelfTop = 500;
  const base = CARD_H - 74;
  // Long names push the facts down, and the shelf gives up the room they need.
  const factsEnd = base - (archetype?.sprite ? 116 : 60);
  drawing = false;
  const factsH = drawFacts(0);
  drawing = true;
  const shelfH = Math.min(640, factsEnd - 118 - shelfTop - factsH);
  const layout = shelfLayout(data.books, inner, shelfH);
  ctx.fillStyle = BOARD;
  for (const b of layout.boards) ctx.fillRect(PAD + b.x, shelfTop + b.y, b.w, 8);
  layout.boxes.forEach((box, i) => {
    const book = data.books[i];
    ctx.save();
    ctx.translate(PAD + box.x, shelfTop + box.y + box.h);
    ctx.rotate(((box.lean ?? 0) * Math.PI) / 180);
    ctx.fillStyle = GENRES[book.genre].color;
    ctx.fillRect(0, -box.h, box.w, box.h);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.26)';
    ctx.fillRect(box.w - 2, -box.h, 2, box.h);
    if (jitter(book.id, 3) > 0.45 && box.w > 8) {
      ctx.fillRect(0, -box.h * 0.93, box.w, 3);
      ctx.fillRect(0, -box.h * 0.07, box.w, 3);
    }
    if (box.w >= 24 && box.h >= 120) {
      const px = Math.min(30, box.w * 0.5);
      ctx.fillStyle = SPINE_INK;
      font(px, 600, fonts.body);
      ctx.rotate(Math.PI / 2);
      ctx.textBaseline = 'middle';
      const [title] = wrapText(measure, book.title, box.h * 0.8, 1);
      ctx.fillText(title, -box.h * 0.9, -box.w / 2);
    }
    ctx.restore();
  });

  drawFacts(shelfTop + shelfH + 118);

  /** Figures two to a row, then the book of the year. Returns the lowest baseline. */
  function drawFacts(top: number): number {
    let y = top;
    let lowest = top;
    const colW = (inner - 40) / 2;
    const stats = cardStats(data);
    for (let i = 0; i < stats.length; i += 2) {
      let bottom = y;
      stats.slice(i, i + 2).forEach((s, c) => {
        const x = PAD + c * (colW + 40);
        const big = /^[\d,]+$/.test(s.value);
        ctx.fillStyle = TEXT;
        font(big ? 92 : 50, big ? 800 : 700, fonts.display);
        const end = write(s.value, x, y, { width: colW, lines: 2, leading: 54 });
        ctx.fillStyle = QUIET;
        font(30, 400, fonts.body);
        write(s.label, x, end + 44, { width: colW, lines: 1, leading: 0 });
        bottom = Math.max(bottom, end + 44);
      });
      lowest = bottom;
      y = bottom + 100;
    }

    if (crown) {
      ctx.fillStyle = QUIET;
      font(30, 400, fonts.body);
      write('book of the year', PAD, y - 22, { width: inner, lines: 1, leading: 0 });
      ctx.fillStyle = TEXT;
      font(60, 700, fonts.display);
      const end = write(crown.title, PAD, y + 48, { width: inner, lines: 2, leading: 64 });
      lowest = end;
      if (crown.author) {
        ctx.fillStyle = QUIET;
        font(34, 400, fonts.body);
        lowest = write(crown.author, PAD, end + 50, { width: inner, lines: 1, leading: 0 });
      }
    }
    return lowest;
  }

  // Signature.
  ctx.fillStyle = QUIET;
  font(30, 400, fonts.body);
  ctx.textAlign = 'right';
  ctx.fillText('shelfsprite.app', CARD_W - PAD, base);
  ctx.textAlign = 'left';
  if (archetype) {
    let x = PAD;
    if (archetype.sprite) {
      ctx.drawImage(archetype.sprite, PAD - 14, base - 92, 128, 128);
      x += 126;
    }
    ctx.fillStyle = TEXT;
    font(34, 600, fonts.body);
    ctx.fillText(archetype.name, x, base);
  } else {
    ctx.fillStyle = TEXT;
    font(34, 600, fonts.body);
    ctx.fillText('ShelfSprite', PAD, base);
  }
}

function familyOf(variable: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(variable).trim();
  return value ? `${value}, ${fallback}` : fallback;
}

/** Resolves to undefined after three seconds: a stalled download must not hold up the picture. */
function inTime<T>(work: Promise<T>): Promise<T | undefined> {
  return Promise.race([
    work,
    new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 3000)),
  ]);
}

/** Draw the card and return it as a PNG. Throws when the browser cannot. */
export async function renderYearCard(
  facts: Omit<CardFacts, 'fonts' | 'archetype'> & {
    archetype: { name: string; spriteSrc: string | null } | null;
  }
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');

  const fonts = {
    display: familyOf('--font-display', 'system-ui, sans-serif'),
    body: familyOf('--font-body', 'system-ui, sans-serif'),
  };
  // A canvas draws with whatever is loaded at that moment, and a weight the page has not used
  // yet is not loaded. Failing to load one only means a fallback face.
  await inTime(
    Promise.all(
      [
        `800 300px ${fonts.display}`,
        `700 60px ${fonts.display}`,
        `600 30px ${fonts.body}`,
        `400 30px ${fonts.body}`,
      ].map((f) => document.fonts?.load(f).catch(() => []))
    )
  );

  let sprite: HTMLImageElement | null = null;
  if (facts.archetype?.spriteSrc) {
    try {
      const img = new window.Image();
      img.src = facts.archetype.spriteSrc;
      if (await inTime(img.decode().then(() => true))) sprite = img;
    } catch {
      sprite = null; // The name still stands without its picture.
    }
  }

  drawYearCard(ctx, {
    ...facts,
    fonts,
    archetype: facts.archetype ? { name: facts.archetype.name, sprite } : null,
  });
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Canvas gave no image');
  return blob;
}
