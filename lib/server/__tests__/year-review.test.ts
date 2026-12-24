import { describe, expect, it } from 'vitest';
import { buildYearReview, quoteFrom, shortTitle, type YearRow } from '../yearReview';
import { genreOf } from '../yearGenre';
import { yearStats } from '../goals';
import { makeRow, manyRows, sparseRows, typicalRows } from './fixtures/yearRows';

let id = 5000;
const row = (over: Partial<YearRow> = {}) => makeRow({ id: id++, ...over });
const build = (rows: YearRow[], over: { today?: string; year?: number } = {}) =>
  buildYearReview({ rows, year: 2026, today: '2026-12-24', goals: [], ...over });
/** Enough history for "more than before" facts. */
const history = (over: Partial<YearRow> = {}) =>
  Array.from({ length: 10 }, (_, i) =>
    row({ dateRead: '2024-05-05', author: `Past ${i}`, rating: 3, ...over })
  );

describe('genreOf', () => {
  it.each([
    [['Fiction', 'Science Fiction', 'Time travel'], 'scifi'],
    [['Space warfare', 'Interplanetary voyages', 'series:The Expanse'], 'scifi'],
    [['Ciencia-ficci\u00f3n', 'Anarquismo'], 'scifi'],
    [['Fiction, fantasy, historical'], 'fantasy'],
    [['Mythology, greek, fiction', 'Trojan War'], 'fantasy'],
    [['Suspense & Thriller', 'Holy Grail'], 'mystery'],
    [['Horror tales', 'Scientists', 'Fiction'], 'horror'],
    [['Fiction, romance, contemporary'], 'romance'],
    [['Historical fiction', 'World War, 1939-1945'], 'historical'],
    [['Household employees', 'Butlers', 'Fiction', 'Man-woman relationships'], 'fiction'],
    [['Biography & Autobiography'], 'memoir'],
    [['True Crime'], 'nonfiction'],
    [['History', 'Science'], 'nonfiction'],
    [['Comics & Graphic Novels', 'Fiction'], 'comics'],
    // A novel about comics is not one.
    [['Comic books, strips, etc.', 'Fiction'], 'fiction'],
    [['Hugo Award Winner', 'New York Times bestseller'], 'unknown'],
    [[], 'unknown'],
  ])('%j is %s', (subjects, genre) => {
    expect(genreOf(subjects)).toBe(genre);
  });

  it('survives subjects that are missing or not a list', () => {
    expect(genreOf(null)).toBe('unknown');
    expect(genreOf('Fiction' as unknown as string[])).toBe('unknown');
    expect(genreOf([null, 7, 'Fantasy'] as unknown as string[])).toBe('fantasy');
  });
});

describe('buildYearReview', () => {
  it('counts what the year card counts: read shelf, dated in the year', () => {
    const rows = [
      row({ dateRead: '2026-01-01' }),
      row({ dateRead: '2026-12-31' }),
      row({ dateRead: '2025-12-31' }),
      row({ dateRead: '2027-01-01' }),
      row({ dateRead: null }),
      row({ dateRead: '2026-06-01', shelf: 'did-not-finish' }),
      row({ dateRead: '2026-06-01', shelf: 'currently-reading' }),
    ];
    const card = yearStats(
      rows
        .filter((r) => r.shelf === 'read')
        .map((r) => ({
          book: { author: r.author, dateRead: r.dateRead, pageCount: r.pages },
          subjects: [],
        })),
      2026
    );
    const out = build(rows);
    expect(out.books.map((b) => b.date_read)).toEqual(['2026-01-01', '2026-12-31']);
    expect(out.books).toHaveLength(card.books);
    expect(out.undated.count).toBe(card.undated);
  });

  it('agrees with a plain recount of a full year', () => {
    const rows = typicalRows();
    const mine = rows.filter((r) => r.shelf === 'read' && r.dateRead?.startsWith('2026'));
    const out = build(rows);
    expect(out.books).toHaveLength(mine.length);
    expect(out.months.counts.reduce((a, b) => a + b)).toBe(mine.length);
    expect(out.months.counts[6]).toBe(7);
    expect(out.months.busiest).toBe(7);
    expect(out.pages.total).toBe(mine.reduce((s, r) => s + (r.pages ?? 0), 0));
    expect(out.pages.known).toBe(mine.filter((r) => r.pages).length);
    expect(out.genres.counts.reduce((s, g) => s + g.count, 0) + out.genres.unknown).toBe(
      mine.length
    );
    expect(out.ratings.five_star).toBe(mine.filter((r) => r.rating === 5).length);
    expect(out.authors.top).toMatchObject([{ name: 'Pierce Brown', count: 5 }]);
    // April 14 to May 28.
    expect(out.months.longest_gap?.days).toBe(44);
  });

  it('is empty, not broken, for a year with nothing in it', () => {
    const out = build([row({ dateRead: null })]);
    expect(out.books).toEqual([]);
    expect(out.months.busiest).toBeNull();
    expect(out.published).toBeNull();
    expect(out.ratings.mean).toBeNull();
    expect(out.undated.count).toBe(1);
    expect(build([]).shortlist).toEqual([]);
  });

  it('handles very big years', () => {
    expect(build(manyRows(600)).books).toHaveLength(600);
  });

  it('names no busiest month on a tie or when a bulk edit decides it', () => {
    const on = (d: string, n: number) => Array.from({ length: n }, () => row({ dateRead: d }));
    expect(build([...on('2026-03-01', 2), ...on('2026-04-01', 2)]).months.busiest).toBeNull();
    const bulk = build([
      ...on('2026-07-04', 6),
      row({ dateRead: '2026-02-01' }),
      row({ dateRead: '2026-02-09' }),
    ]);
    expect(bulk.months.counts[6]).toBe(6);
    expect(bulk.months.busiest).toBeNull();
    expect(bulk.months.longest_gap).toBeNull();
  });

  it('leaves last year out when it is thin or mostly undated', () => {
    const now = [row(), row()];
    const last = [1, 2, 3].map(() => row({ dateRead: '2025-03-03' }));
    expect(build([...now, ...last]).last_year).toBe(3);
    expect(build([...now, last[0]]).last_year).toBeNull();
    const undated = [1, 2, 3, 4].map(() => row({ dateRead: null }));
    expect(build([...now, ...last, ...undated]).last_year).toBeNull();
  });

  it('treats spellings of one author as one person', () => {
    const out = build([
      row({ author: 'James S.A. Corey' }),
      row({ author: 'James S. A. Corey' }),
      row({ author: null }),
    ]);
    expect(out.authors.distinct).toBe(1);
    expect(out.authors.top[0].count).toBe(2);
  });

  it('calls an author new only against a real history, undated books included', () => {
    const fresh = row({ author: 'New Person', rating: 5 });
    expect(build([fresh]).authors.new_count).toBeNull();
    expect(build([fresh, ...history()]).authors).toMatchObject({
      new_count: 1,
      new_best: { name: 'New Person', book_id: fresh.id },
    });
    const met = row({ author: 'New Person', dateRead: null });
    expect(build([fresh, met, ...history()]).authors.new_count).toBe(0);
  });

  it('measures the wait only from an added date before the read date', () => {
    const waited = row({ dateAdded: '2025-05-05', dateRead: '2026-05-05' });
    const backwards = row({ dateAdded: '2026-08-14', dateRead: '2026-07-14' });
    expect(build([waited, backwards]).wait).toEqual({ book_id: waited.id, days: 365 });
    expect(build([backwards]).wait).toBeNull();
    expect(build([row({ dateAdded: null })]).wait).toBeNull();
  });

  it('counts days across daylight saving changes', () => {
    const a = row({ dateRead: '2026-03-01' });
    const b = row({ dateRead: '2026-11-08' });
    expect(build([a, b]).months.longest_gap).toEqual({ days: 252, from_id: a.id, to_id: b.id });
  });

  it('ignores impossible page counts and publication years', () => {
    const out = build([
      row({ pages: 0, yearPublished: 0 }),
      row({ pages: -4, yearPublished: 2091 }),
      row({ pages: 310, yearPublished: -700 }),
      row({ pages: 200, yearPublished: 2001 }),
    ]);
    expect(out.pages).toMatchObject({ total: 510, known: 2 });
    expect(out.published?.known).toBe(2);
    expect(out.books.find((b) => b.id === out.published?.oldest_id)?.year_published).toBe(-700);
  });

  it('shortlists loved books, and falls back to the best there are', () => {
    const loved = [5, 4.5, 3, 4].map((rating) => row({ rating }));
    expect(build(loved).shortlist).toEqual([loved[0].id, loved[1].id, loved[3].id]);
    const meh = [0.5, 3, 3.5].map((rating) => row({ rating }));
    expect(build(meh).shortlist).toEqual([meh[2].id, meh[1].id]);
    expect(build([row({ rating: null })]).shortlist).toEqual([]);
  });

  it('quotes the review of the best book that has one', () => {
    const out = build([
      row({ rating: 5, review: 'Good.' }),
      row({ rating: 4.5, review: 'It took me a month and I would do it again.' }),
      row({ rating: 2, review: 'I finished it out of spite and nothing else.' }),
    ]);
    expect(out.words?.text).toBe('It took me a month and I would do it again.');
  });

  it('puts books added this year first in the undated list', () => {
    const old = row({ dateRead: null, dateAdded: '2019-01-01' });
    const recent = row({ dateRead: null, dateAdded: '2026-02-01' });
    const later = row({ dateRead: null, dateAdded: null });
    expect(build([old, recent, later]).undated.books.map((b) => b.id)).toEqual([
      recent.id,
      later.id,
      old.id,
    ]);
  });

  it('names everyone tied for most read', () => {
    const by = (author: string) => row({ author });
    const out = build([by('A'), by('B'), by('A'), by('B'), by('C')]);
    expect(out.authors.top.map((a) => [a.name, a.count])).toEqual([
      ['A', 2],
      ['B', 2],
    ]);
    expect(build([by('A'), by('B')]).authors.top).toEqual([]);
  });

  it('claims no longest gap when an end of the year was longer', () => {
    const early = [row({ dateRead: '2026-01-05' }), row({ dateRead: '2026-01-25' })];
    expect(build(early).months.longest_gap).toBeNull();
    expect(build(early, { today: '2026-02-01' }).months.longest_gap?.days).toBe(20);
    const late = [row({ dateRead: '2026-11-01' }), row({ dateRead: '2026-12-01' })];
    expect(build(late).months.longest_gap).toBeNull();
  });

  it('says nothing particular about books on a bulk-dated day', () => {
    const bulk = Array.from({ length: 5 }, () =>
      row({ dateRead: '2026-03-05', dateAdded: '2012-05-01' })
    );
    const later = row({ dateRead: '2026-06-05', dateAdded: '2026-01-05' });
    const out = build([...bulk, later]);
    expect(out.ends).toBeNull();
    expect(out.wait?.book_id).toBe(later.id);
    const lastYear = Array.from({ length: 30 }, () => row({ dateRead: '2025-03-01' }));
    expect(build([later, ...lastYear]).last_year).toBeNull();
  });

  it('counts a date still ahead but builds no sentence on it', () => {
    const real = [row({ dateRead: '2026-05-05' }), row({ dateRead: '2026-06-05' })];
    const typo = row({ dateRead: '2026-12-31' });
    const out = build([...real, typo]);
    expect(out.books).toHaveLength(3);
    expect(out.ends).toEqual({ first_id: real[0].id, last_id: real[1].id });
  });

  it('knows whether the year is over in the reader\u2019s own calendar', () => {
    expect(build(sparseRows(2), { today: '2026-12-31' }).complete).toBe(false);
    expect(build(sparseRows(2), { today: '2027-01-01' }).complete).toBe(true);
  });
});

describe('quoteFrom', () => {
  it('drops markup and cuts long reviews at a word', () => {
    expect(quoteFrom('<b>Loved</b> it,<br/>and then I read it all over again.')).toEqual({
      text: 'Loved it, and then I read it all over again.',
      cut: false,
    });
    const long = quoteFrom('word '.repeat(100))!;
    expect(long.cut).toBe(true);
    expect(long.text.length).toBeLessThanOrEqual(240);
    expect(long.text.endsWith('word')).toBe(true);
    expect(quoteFrom('x'.repeat(400))!.text).toHaveLength(240);
    expect(quoteFrom(null)).toBeNull();
    expect(quoteFrom('Loved it &amp; I&#39;d read 3 < 4 of them > again')!.text).toBe(
      "Loved it & I'd read 3 < 4 of them > again"
    );
  });
});
describe('shortTitle', () => {
  it.each([
    ['Leviathan Wakes (The Expanse, #1)', 'Leviathan Wakes'],
    ['Meditations (Penguin Classics)', 'Meditations (Penguin Classics)'],
    ['Dune: Part Two', 'Dune: Part Two'],
    ['Sapiens: A Brief History of Humankind and Everything After It', 'Sapiens'],
    ['(#1)', '(#1)'],
    [
      'Star Wars: The High Republic: Light of the Jedi, a very long one',
      'Star Wars: The High Republic',
    ],
  ])('%s becomes %s', (full, short) => {
    expect(shortTitle(full)).toBe(short);
  });

  it('cuts what is still too long at a word', () => {
    const out = shortTitle('lighthouse '.repeat(12).trim());
    expect(out.length).toBeLessThanOrEqual(81);
    expect(out.endsWith('lighthouse\u2026')).toBe(true);
  });
});
