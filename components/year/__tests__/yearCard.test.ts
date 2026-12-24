import { yearBook, yearData } from '@/lib/__tests__/yearFixture';
import { CARD_H, cardStats, drawYearCard, wrapText } from '../yearCard';

const measure = (s: string) => s.length * 10;

it('wraps at words and marks what it cuts', () => {
  expect(wrapText(measure, 'one two three', 80, 2)).toEqual(['one two', 'three']);
  const cut = wrapText(measure, 'one two three four five six', 80, 2);
  expect(cut).toHaveLength(2);
  expect(cut[1].endsWith('\u2026')).toBe(true);
  cut.forEach((l) => expect(measure(l)).toBeLessThanOrEqual(80));
  expect(measure(wrapText(measure, 'x'.repeat(40), 80, 1)[0])).toBeLessThanOrEqual(80);
  expect(wrapText(measure, '', 80, 2)).toEqual([]);
});

it('leaves off the card what the year cannot support', () => {
  const books = [1, 2, 3].map((id) => yearBook(id));
  expect(cardStats(yearData(books))).toEqual([{ label: 'books finished', value: '3' }]);
  const full = yearData(books, {
    pages: { total: 1234, known: 3, longest_id: 1, shortest_id: 2 },
    genres: { counts: [{ genre: 'scifi', count: 3 }], unknown: 0, shift: null },
    authors: {
      distinct: 1,
      top: [{ name: 'N. K. Jemisin', count: 3, book_ids: [1, 2, 3] }],
      new_count: null,
      new_best: null,
    },
  });
  expect(cardStats(full).map((s) => s.value)).toEqual([
    '3',
    '1,234',
    'Science fiction',
    'N. K. Jemisin',
  ]);
});

it('prints no winner for a tie', () => {
  const books = [1, 2, 3, 4].map((id) => yearBook(id));
  const tied = yearData(books, {
    genres: {
      counts: [
        { genre: 'scifi', count: 2 },
        { genre: 'horror', count: 2 },
      ],
      unknown: 0,
      shift: null,
    },
  });
  tied.authors.top = [1, 3].map((id) => ({ name: `A${id}`, count: 2, book_ids: [id, id + 1] }));
  expect(cardStats(tied)).toHaveLength(1);
});

it('keeps the longest names clear of the signature', () => {
  const written: { text: string; y: number }[] = [];
  let px = 0;
  const noop = () => {};
  const ctx = {
    set font(value: string) {
      px = Number(/([\d.]+)px/.exec(value)![1]);
    },
    measureText: (s: string) => ({ width: s.length * px * 0.55 }),
    fillText: (text: string, _x: number, y: number) => written.push({ text, y }),
    fillRect: noop,
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    drawImage: noop,
  } as unknown as CanvasRenderingContext2D;
  const long = 'Maximiliana Featherstonehaugh Cholmondeley';
  const crown = yearBook(1, { title: 'The Extraordinary Correspondence of a Keeper with the Sea' });
  const data = yearData([crown, yearBook(2)], {
    pages: { total: 0, known: 0, longest_id: null, shortest_id: null },
    genres: { counts: [{ genre: 'mystery', count: 2 }], unknown: 0, shift: null },
  });
  data.authors.top = [{ name: long, count: 2, book_ids: [1, 2] }];
  drawYearCard(ctx, {
    data,
    crown: { ...crown, author: long },
    name: 'Sam',
    archetype: { name: 'The Genre Architect', sprite: {} as HTMLImageElement },
    fonts: { display: 'serif', body: 'serif' },
  });
  const signature = written.find((w) => w.text === 'shelfsprite.app')!;
  const facts = written.filter((w) => w.y > 900 && w.y < signature.y);
  expect(facts.length).toBeGreaterThan(5);
  expect(Math.max(...facts.map((f) => f.y))).toBeLessThanOrEqual(CARD_H - 74 - 92);
});
