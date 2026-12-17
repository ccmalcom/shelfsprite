import { describe, test, expect } from 'vitest';
import { cleanDirectiveConstraints } from '../directive';
import {
  applyAuthorCaps,
  capDeckLibraryAuthors,
  deprioritizeRecentAuthors,
  onlySeriesStarts,
  MAX_LIBRARY_AUTHOR_SHARE,
  MAX_PER_AUTHOR,
} from '../recFilters';
import { authorVarietyKnobs, readRecMix } from '../recMix';
import { buildSeedPrompt, userSteeringBlock } from '../recPrompts';
import type { RecSignal } from '../recSignal';

const signal = (constraints: Record<string, unknown>): RecSignal =>
  ({
    library_keys: new Set(),
    library_isbns: new Set(),
    library_languages: new Set(),
    library_authors: new Set(),
    library_titles: [],
    library_series: new Map(),
    loved: [],
    rated_count: 0,
    top_subjects: [],
    top_authors: [],
    traits: [],
    more_like: [],
    less_like: [],
    reject_reason_counts: new Map(),
    rejected_with_notes: [],
    genre_suppression: { suppressed: [], soft: [] },
    directive_text: null,
    directive_constraints: constraints,
  }) as unknown as RecSignal;

const seedText = (s: RecSignal) =>
  buildSeedPrompt(s, 6)
    .map((b) => b.text)
    .join('\n');

describe('readRecMix', () => {
  test('a record saved before #192 reads as balanced with series on', () => {
    expect(readRecMix({})).toEqual({ author_variety: 'balanced', continue_series: true });
    expect(readRecMix(null)).toEqual({ author_variety: 'balanced', continue_series: true });
    expect(readRecMix({ prefer_authors: ['Gene Wolfe'] }).author_variety).toBe('balanced');
  });

  test('reads stored values and ignores junk', () => {
    expect(readRecMix({ author_variety: 'new', continue_series: false })).toEqual({
      author_variety: 'new',
      continue_series: false,
    });
    expect(readRecMix({ author_variety: 'familiar' }).author_variety).toBe('familiar');
    expect(readRecMix({ author_variety: 'NEW', continue_series: 'no' })).toEqual({
      author_variety: 'balanced',
      continue_series: true,
    });
  });
});

describe('authorVarietyKnobs', () => {
  test('balanced is exactly the caps before #192', () => {
    expect(authorVarietyKnobs('balanced')).toEqual({
      maxPerAuthor: MAX_PER_AUTHOR,
      libraryShare: MAX_LIBRARY_AUTHOR_SHARE,
      searchLibraryAuthors: true,
      skipRecentAuthors: false,
    });
  });

  test('mostly new: one book per author, one library-author card, no author searches', () => {
    const k = authorVarietyKnobs('new');
    expect(k.maxPerAuthor).toBe(1);
    expect(k.searchLibraryAuthors).toBe(false);
    expect(k.skipRecentAuthors).toBe(true);
    expect(Math.max(1, Math.trunc(10 * k.libraryShare))).toBe(1);
  });

  test('authors I know raises the library share', () => {
    expect(authorVarietyKnobs('familiar').libraryShare).toBeGreaterThan(MAX_LIBRARY_AUTHOR_SHARE);
  });
});

describe('cleanDirectiveConstraints: recommendation mix', () => {
  test('stores only non-default values', () => {
    expect(
      cleanDirectiveConstraints({ author_variety: 'balanced', continue_series: true })
    ).toEqual({});
    expect(cleanDirectiveConstraints({ author_variety: 'new', continue_series: false })).toEqual({
      author_variety: 'new',
      continue_series: false,
    });
    expect(cleanDirectiveConstraints({ author_variety: 'familiar' })).toEqual({
      author_variety: 'familiar',
    });
  });

  test('drops unknown values', () => {
    expect(cleanDirectiveConstraints({ author_variety: 'lots', continue_series: 'false' })).toEqual(
      {}
    );
  });
});

const book = (author: string, title = `${author} book`) => ({ author, title });

describe('applyAuthorCaps with per-reader caps', () => {
  test('maxPerAuthor 1 keeps one book per author', () => {
    const out = applyAuthorCaps(
      [book('Ann Leckie', 'a'), book('Ann Leckie', 'b'), book('Martha Wells')],
      new Set(),
      new Set(),
      new Set(),
      { maxPerAuthor: 1, libraryShare: 0.4 }
    );
    expect(out.map((c) => c.title)).toEqual(['a', 'Martha Wells book']);
  });

  test('the default caps are unchanged', () => {
    const cands = [book('Ann Leckie', 'a'), book('Ann Leckie', 'b'), book('Ann Leckie', 'c')];
    expect(applyAuthorCaps(cands, new Set()).map((c) => c.title)).toEqual(['a', 'b']);
  });

  test('a lower library share trims more library authors from the pool', () => {
    const lib = new Set(['leckie', 'wells', 'jemisin']);
    const cands = [
      book('Ann Leckie'),
      book('Martha Wells'),
      book('N. K. Jemisin'),
      ...['Okorafor', 'Tchaikovsky', 'Chambers', 'Newitz', 'Wolfe', 'Lee', 'Liu'].map((a) =>
        book(a)
      ),
    ];
    const libCount = (cs: { author: string }[]) =>
      cs.filter((c) => lib.has(c.author.split(' ').pop()!.toLowerCase())).length;
    expect(libCount(applyAuthorCaps(cands, lib))).toBe(3); // 40% of 10 = 4, so all 3 stay
    expect(
      libCount(
        applyAuthorCaps(cands, lib, new Set(), new Set(), { maxPerAuthor: 1, libraryShare: 0.1 })
      )
    ).toBe(1);
  });
});

describe('capDeckLibraryAuthors with a library share', () => {
  const lib = new Set(['leckie', 'wells', 'jemisin', 'okorafor']);
  const ordered = [
    book('Ann Leckie'),
    book('Martha Wells'),
    book('N. K. Jemisin'),
    book('Nnedi Okorafor'),
    ...['Tchaikovsky', 'Chambers', 'Newitz', 'Wolfe', 'Lee', 'Liu', 'Kowal', 'Kress', 'Bear'].map(
      (a) => book(a)
    ),
  ];

  test('mostly new serves one library-author card in ten', () => {
    const deck = capDeckLibraryAuthors(ordered, 10, lib, new Set(), 0.1);
    expect(deck).toHaveLength(10);
    expect(deck.filter((c) => lib.has(c.author.split(' ').pop()!.toLowerCase()))).toHaveLength(1);
  });

  test('the default share still allows four', () => {
    const deck = capDeckLibraryAuthors(ordered, 10, lib);
    expect(deck.filter((c) => lib.has(c.author.split(' ').pop()!.toLowerCase()))).toHaveLength(4);
  });
});

describe('deprioritizeRecentAuthors', () => {
  const cands = [
    book('Ann Leckie'),
    book('Martha Wells'),
    book('Becky Chambers'),
    book('Gene Wolfe'),
  ];

  test('recent authors go last, kept only to reach the floor', () => {
    const out = deprioritizeRecentAuthors(cands, new Set(['leckie', 'wells']), 3);
    expect(out.map((c) => c.author)).toEqual(['Becky Chambers', 'Gene Wolfe', 'Ann Leckie']);
  });

  test('enough fresh authors drops recent ones entirely', () => {
    const out = deprioritizeRecentAuthors(cands, new Set(['leckie']), 2);
    expect(out.map((c) => c.author)).toEqual(['Martha Wells', 'Becky Chambers', 'Gene Wolfe']);
  });

  test('a favorite author is never held back', () => {
    const out = deprioritizeRecentAuthors(cands, new Set(['leckie']), 0, new Set(['leckie']));
    expect(out).toEqual(cands);
  });
});

describe('onlySeriesStarts', () => {
  test('keeps standalones and first books, drops later ones', () => {
    const out = onlySeriesStarts([
      { title: 'The Final Empire (Mistborn, #1)', description: null },
      { title: 'The Well of Ascension (Mistborn, #2)', description: null },
      { title: 'Ancillary Sword', description: 'Book 2 of the Imperial Radch trilogy.' },
      { title: 'Piranesi', description: 'A standalone novel.' },
      { title: 'Network Effect', description: 'The sequel to Exit Strategy.' },
    ]);
    expect(out.map((c) => c.title)).toEqual(['The Final Empire (Mistborn, #1)', 'Piranesi']);
  });
});

describe('prompts follow the mix', () => {
  test('balanced adds nothing to either prompt', () => {
    expect(seedText(signal({}))).toBe(seedText(signal({ author_variety: 'balanced' })));
    expect(userSteeringBlock(signal({}))).not.toContain('AUTHOR VARIETY');
    expect(userSteeringBlock(signal({}))).not.toContain('SERIES:');
  });

  test('mostly new is told to both the seed step and the reranker', () => {
    const s = signal({ author_variety: 'new' });
    expect(seedText(s)).toContain('discover authors they have not read');
    expect(userSteeringBlock(s)).toContain('AUTHOR VARIETY: the reader asked for mostly new');
  });

  test('authors I know and series off reach the reranker', () => {
    const s = signal({ author_variety: 'familiar', continue_series: false });
    expect(userSteeringBlock(s)).toContain('AUTHOR VARIETY: the reader enjoys more books');
    expect(userSteeringBlock(s)).toContain('SERIES: the reader does not want later books');
  });
});
