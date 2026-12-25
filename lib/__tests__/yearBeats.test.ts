import {
  buildYearBeats,
  crowned,
  guessOptions,
  longDate,
  monthsBeat,
  pileHeight,
  type Line,
} from '@/lib/yearBeats';
import type { GenreId } from '@/lib/yearGenres';
import type { YearReviewData } from '@/lib/yearReview';
import { yearBook, yearData } from './yearFixture';

const text = (lines: Line[]) =>
  lines.map((l) => l.map((p) => (typeof p === 'string' ? p : p.book)).join('')).join(' ');
const beat = (data: YearReviewData, kind: string) =>
  buildYearBeats(data).find((b) => b.kind === kind);
const many = (n: number) => Array.from({ length: n }, (_, i) => yearBook(i + 1));

it('has no steps for an empty year', () => {
  expect(buildYearBeats(yearData([]))).toEqual([]);
});

it('drops every step whose facts are missing', () => {
  expect(buildYearBeats(yearData([yearBook(1)])).map((b) => b.kind)).toEqual([
    'open',
    'count',
    'card',
  ]);
});

it('uses singular words for one book', () => {
  const count = beat(yearData([yearBook(1)]), 'count')!;
  expect(text([count.title])).toBe('book finished');
  expect(text(count.body)).toBe('It was Book 1, finished on January 10.');
});

it('says last for a finished year and latest for a running one', () => {
  const books = many(2);
  expect(text(beat(yearData(books), 'count')!.body)).toContain('The latest was Book 2');
  expect(text(beat(yearData(books, { complete: true }), 'count')!.body)).toContain(
    'The last was Book 2'
  );
});

it('does not name a first and last book when every date is the same', () => {
  const books = [1, 2, 3].map((id) => yearBook(id, { date_read: '2026-07-04' }));
  expect(text(beat(yearData(books), 'count')!.body)).toBe(
    'They are all marked finished on July 4.'
  );
});

it.each([
  [1, 'That is 2 more than in 2025.'],
  [3, 'You finished exactly as many in 2025.'],
  [9, 'In 2025 you finished 9.'],
])('compares with %i books last year', (last_year, line) => {
  expect(text(beat(yearData(many(3), { last_year }), 'count')!.body)).toContain(line);
});

it.each([
  [2, false, 'Your goal was 2, and you went past it.'],
  [3, false, 'Your goal was 3, and you met it.'],
  [4, false, 'Your goal is 4, so there is one to go.'],
  [9, false, 'Your goal is 9, so there are 6 to go.'],
  [9, true, 'Your goal was 9.'],
])('mentions a goal of %i (year over: %s)', (target, complete, line) => {
  const goals = [{ kind: 'books' as const, target, progress: 3 }];
  expect(text(beat(yearData(many(3), { goals, complete }), 'count')!.body)).toContain(line);
});

it('counts down the days left only near the end of the year', () => {
  const at = (today: string) => text(beat(yearData(many(2), { today }), 'open')!.body);
  expect(at('2026-12-24')).toContain('There are 7 days left in 2026');
  expect(at('2026-12-30')).toContain('There is a day left in 2026');
  expect(at('2026-12-31')).not.toContain('left in');
  expect(at('2026-06-01')).not.toContain('left in');
});

describe('the busiest month', () => {
  // Ten books: four in July, three in March, two in May, one in October.
  const books = [7, 7, 7, 7, 3, 3, 3, 5, 5, 10].map((m, i) =>
    yearBook(i + 1, { date_read: `2026-${String(m).padStart(2, '0')}-0${(i % 9) + 1}` })
  );
  const data = yearData(books);
  data.months.busiest = 7;

  it('asks before it tells, with the answer among three options', () => {
    expect(guessOptions(data)).toEqual([3, 5, 7]);
    const kinds = buildYearBeats(data).map((b) => b.kind);
    expect(kinds.indexOf('months')).toBe(kinds.indexOf('guess') + 1);
  });

  it('answers the guess', () => {
    expect(text(monthsBeat(data, 7).body)).toContain('Your guess was right.');
    expect(text(monthsBeat(data, 3).body)).toContain('You guessed March, which had 3.');
    expect(text(monthsBeat(data, null).body)).not.toContain('guess');
  });

  it('does not ask when months tie', () => {
    expect(guessOptions({ ...data, months: { ...data.months, busiest: null } })).toBeNull();
  });
});

it('admits which books the page total leaves out', () => {
  const books = [yearBook(1, { pages: 500 }), yearBook(2, { pages: 200 }), yearBook(3)];
  books.push(yearBook(4, { pages: null }));
  const data = yearData(books, {
    pages: { total: 1000, known: 3, longest_id: 1, shortest_id: 2 },
  });
  const pages = beat(data, 'pages')!;
  expect(pages.figure).toEqual({ value: 1000 });
  expect(text(pages.body)).toContain('That counts 3 of your 4 books.');
  expect(text(pages.body)).toContain(
    'Book 1 was the longest, at 500 pages, and Book 2 the shortest, at 200.'
  );
  data.pages.known = 1;
  expect(beat(data, 'pages')).toBeUndefined();
});

it('puts every book in exactly one genre group', () => {
  const kinds = [
    'scifi',
    'fantasy',
    'mystery',
    'horror',
    'romance',
    'memoir',
    'poetry',
    'unknown',
  ] as const;
  const books = kinds.map((genre, i) => yearBook(i + 1, { genre }));
  const data = yearData(books, {
    genres: {
      counts: kinds.slice(0, 7).map((genre) => ({ genre, count: 1 })),
      unknown: 1,
      shift: null,
    },
  });
  const ids = beat(data, 'genres')!.groups!.flatMap((g) => g.ids);
  expect(ids.sort((a, b) => a - b)).toEqual(books.map((b) => b.id));
});

it('describes a pile in feet and inches', () => {
  expect(pileHeight(370)).toEqual({ text: '1 inch', like: null });
  expect(pileHeight(4444)).toEqual({ text: '12 inches', like: 'a school ruler' });
  expect(pileHeight(9245).text).toBe('2 feet 1 inch');
  expect(pileHeight(22222)).toEqual({ text: '5 feet', like: 'a refrigerator' });
});

it('writes dates without a time zone shift', () => {
  expect(longDate('2026-01-01', 2026)).toBe('January 1');
  expect(longDate('2025-12-31', 2026)).toBe('December 31, 2025');
});

it('crowns the choice, else the only candidate, else nothing', () => {
  const data = yearData(many(3), { shortlist: [2, 3] });
  expect(crowned(data, 3)?.id).toBe(3);
  expect(crowned(data, null)).toBeNull();
  expect(crowned({ ...data, shortlist: [2] }, null)?.id).toBe(2);
});

describe('authors', () => {
  const of = (count: number, ...names: string[]) =>
    names.map((name, i) => ({
      name,
      count,
      book_ids: Array.from({ length: count }, (_, k) => i * count + k + 1),
    }));
  const line = (n: number, authors: Partial<YearReviewData['authors']>) => {
    const b = beat(
      yearData(many(n), {
        authors: { distinct: n, top: [], new_count: null, new_best: null, ...authors },
      }),
      'authors'
    );
    return b && { title: text([b.title]), body: text(b.body), ids: b.ids };
  };

  it('names one winner, or everyone who tied', () => {
    expect(line(5, { distinct: 4, top: of(2, 'A') })?.title).toBe(
      'You read A more than anyone else.'
    );
    const tie = line(6, { distinct: 4, top: of(2, 'A', 'B') })!;
    expect(tie.title).toBe('You read two books each by A and B.');
    expect(tie.ids).toEqual([1, 3, 2, 4]);
    expect(line(9, { distinct: 5, top: of(2, 'A', 'B', 'C', 'D') })?.title).toBe(
      'You read two books each by 4 different authors.'
    );
  });

  it('does not compare an author with nobody', () => {
    const out = line(4, {
      distinct: 1,
      top: of(4, 'A'),
      new_count: 1,
      new_best: { name: 'A', book_id: 1 },
    })!;
    expect(out.title).toBe('Every book you finished was by A.');
    expect(out.body).toBe('This was the first time they were on your read shelf.');
  });

  it('counts new authors in the singular too', () => {
    const one = line(5, {
      distinct: 4,
      top: of(2, 'A'),
      new_count: 1,
      new_best: { name: 'B', book_id: 3 },
    })!;
    expect(one.body).toContain(
      "Of the year's 4 authors, 1 was new to your shelf. That was B, and you gave Book 3 4 stars."
    );
  });

  it('does not say every author differed when some are unknown', () => {
    const best = { new_count: 1, new_best: { name: 'A', book_id: 1 } };
    expect(line(4, { distinct: 1, ...best })).toBeUndefined();
    expect(line(4, { distinct: 4, ...best })?.title).toBe(
      'Every book came from a different author.'
    );
  });
});

describe('genres', () => {
  const lead = (...counts: [GenreId, number][]) => {
    const n = counts.reduce((s, [, c]) => s + c, 0);
    const data = yearData(many(n), {
      genres: {
        counts: counts.map(([genre, count]) => ({ genre, count })),
        unknown: 0,
        shift: null,
      },
    });
    return text(beat(data, 'genres')!.body);
  };

  it('reports ties as ties', () => {
    expect(lead(['scifi', 4])).toBe('They were all science fiction.');
    expect(lead(['scifi', 3], ['horror', 1])).toBe(
      'Science fiction came first with 3 books, then horror with 1.'
    );
    expect(lead(['scifi', 2], ['fantasy', 2])).toBe(
      'Science fiction ties with fantasy and myth at 2 books each.'
    );
    expect(lead(['scifi', 2], ['romance', 2], ['mystery', 2])).toBe(
      'Science fiction, romance, and mysteries and thrillers tie at 2 books each.'
    );
    expect(lead(['scifi', 1], ['romance', 1], ['mystery', 1], ['horror', 1], ['memoir', 1])).toBe(
      'No genre came first. Five of them tie at 1 book each.'
    );
  });
});

it('gathers everything before 1800 in one column', () => {
  const years = [-750, 8, 1605, 1818, 1953, 1999, 2004, 2015, 2025];
  const books = years.map((year_published, i) => yearBook(i + 1, { year_published }));
  const published = beat(
    yearData(books, { published: { oldest_id: 1, newest_id: 9, known: 9 } }),
    'published'
  )!;
  expect(published.groups!.map((g) => [g.label, g.ids.length])).toEqual([
    ['Older', 3],
    ['1810s', 1],
    ['1950s', 1],
    ['1990s', 1],
    ['2000s', 1],
    ['2010s', 1],
    ['2020s', 1],
  ]);
  expect(text([published.title])).toContain('from 750 BC');
  expect(text(published.body)).toContain('2,774 years later');
});
