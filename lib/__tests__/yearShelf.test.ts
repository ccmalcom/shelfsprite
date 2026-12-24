import {
  aboveLayout,
  clearedLayout,
  columnsLayout,
  facingLayout,
  groupedLayout,
  pileLayout,
  shelfLayout,
  type Group,
  type ShelfLayout,
} from '@/lib/yearShelf';
import type { YearBook } from '@/lib/yearReview';
import { yearBook } from './yearFixture';

const year = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    yearBook(i + 1, { pages: i % 5 === 0 ? null : 60 + ((i * 97) % 1300) })
  );
const split = (books: YearBook[], n: number): Group[] =>
  Array.from({ length: n }, (_, g) => ({
    label: `G${g}`,
    ids: books.filter((_, i) => i % n === g).map((b) => b.id),
  }));

const layouts: [string, (b: YearBook[], w: number, h: number) => ShelfLayout][] = [
  ['shelf', shelfLayout],
  ['columns', (b, w, h) => columnsLayout(b, split(b, 12), w, h)],
  ['pile', pileLayout],
  ['grouped', (b, w, h) => groupedLayout(b, split(b, 6), w, h)],
  [
    'facing',
    (b, w, h) =>
      facingLayout(
        b,
        b.slice(0, 6).map((x) => x.id),
        w,
        h
      ),
  ],
];
const screens: [number, number][] = [
  [320, 240],
  [372, 420],
  [620, 640],
];

describe.each(layouts)('%s layout', (_name, layout) => {
  it.each([1, 2, 7, 32, 90, 260, 600])('keeps %i books on the stage', (n) => {
    for (const [w, h] of screens) {
      const books = year(n);
      const { boxes, boards } = layout(books, w, h);
      expect(boxes).toHaveLength(n);
      for (const b of boxes) {
        for (const v of [b.x, b.y, b.w, b.h, b.opacity]) expect(Number.isFinite(v)).toBe(true);
        if (b.opacity === 0) continue;
        expect(b.w).toBeGreaterThan(0);
        expect(b.h).toBeGreaterThan(0);
        expect(b.x).toBeGreaterThanOrEqual(-1);
        expect(b.x + b.w).toBeLessThanOrEqual(w + 1);
        expect(b.y).toBeGreaterThanOrEqual(-1);
        expect(b.y + b.h).toBeLessThanOrEqual(h + 1);
      }
      for (const b of boards) expect(b.y).toBeLessThanOrEqual(h);
    }
  });
});

it('shows every book on the shelf, in order, without overlap', () => {
  const { boxes } = shelfLayout(year(60), 372, 420);
  boxes.slice(1).forEach((b, i) => {
    const prev = boxes[i];
    if (Math.round(b.y + b.h) === Math.round(prev.y + prev.h)) {
      expect(b.x).toBeGreaterThanOrEqual(prev.x + prev.w - 0.01);
    }
  });
  expect(boxes.every((b) => b.opacity === 1)).toBe(true);
});

it('leaves no lone book on the last shelf when a smaller size avoids it', () => {
  for (let n = 10; n < 60; n++) {
    const { boxes, boards } = shelfLayout(year(n), 372, 420);
    if (boards.length < 2) continue;
    const floor = Math.max(...boards.map((b) => b.y));
    const last = boxes.filter((b) => Math.abs(b.y + b.h - floor) < 0.5).length;
    expect(last).toBeGreaterThan(1);
  }
});

it('leaves books of unknown length out of the pile', () => {
  const { boxes } = pileLayout([yearBook(1), yearBook(2, { pages: null })], 372, 420);
  expect(boxes.map((b) => b.opacity)).toEqual([1, 0]);
  expect(pileLayout([yearBook(1, { pages: null })], 372, 420).boxes[0].opacity).toBe(0);
});

it('makes a column as tall as its count', () => {
  const books = year(9);
  const { boxes, boards } = columnsLayout(
    books,
    [
      { label: 'a', ids: [1, 2, 3, 4, 5, 6] },
      { label: 'b', ids: [7, 8, 9] },
    ],
    372,
    420
  );
  const height = (ids: number[]) => boards[0].y - Math.min(...ids.map((id) => boxes[id - 1].y));
  expect(height([1, 2, 3, 4, 5, 6]) / height([7, 8, 9])).toBeCloseTo(2, 1);
});

it('hides everything before the first step and after the last, without scrolling the page', () => {
  for (const layout of [aboveLayout, clearedLayout]) {
    const { boxes } = layout(year(40), 372, 420);
    expect(boxes.every((b) => b.opacity === 0 && b.y + b.h <= 420)).toBe(true);
  }
});
