/**
 * The year page's steps: which ones a given year can support, and the sentences on each.
 *
 * Pure and client-safe. Every sentence is built from YearReviewData, so what the reader is told
 * can be tested without rendering, and a step whose facts are missing is dropped rather than
 * padded. Book titles travel as { book } parts so the page can set them in italics.
 */
import { GENRES, type GenreId } from './yearGenres';
import type { YearBook, YearReviewData } from './yearReview';
import type { Group } from './yearShelf';

export type Part = string | { book: string };
export type Line = Part[];

export type BeatKind =
  | 'open'
  | 'count'
  | 'guess'
  | 'months'
  | 'pages'
  | 'genres'
  | 'authors'
  | 'wait'
  | 'published'
  | 'ratings'
  | 'words'
  | 'crown'
  | 'next'
  | 'card';

export interface YearBeat {
  kind: BeatKind;
  title: Line;
  body: Line[];
  /** Counts up to this number ahead of the title. */
  figure?: { value: number };
  /** Piles or shelves for the arrangement. */
  groups?: Group[];
  /** Covers to face out. */
  ids?: number[];
  /** Months to guess from, 1 to 12. */
  options?: number[];
  quote?: { text: string; cut: boolean };
}

export const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/** Too few books for charts; the year is told through the books themselves. */
export const SMALL_YEAR = 4;

const num = (n: number) => n.toLocaleString('en-US');
const books = (n: number) => `${num(n)} ${n === 1 ? 'book' : 'books'}`;
const WORDS = [
  'Zero',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
];
/** A number that opens a sentence. */
const opening = (n: number) => WORDS[n] ?? num(n);
const stars = (r: number) => `${r} ${r === 1 ? 'star' : 'stars'}`;

export function longDate(iso: string, year?: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const day = `${MONTHS[m - 1]} ${d}`;
  return y === year ? day : `${day}, ${y}`;
}

function joinLines(items: Part[]): Line {
  const out: Line = [];
  items.forEach((item, i) => {
    if (i > 0) out.push(i === items.length - 1 ? (items.length > 2 ? ', and ' : ' and ') : ', ');
    out.push(item);
  });
  return out;
}

/** Inches per page of an ordinary trade paperback, covers included. */
const INCHES_PER_PAGE = 0.0027;

const HEIGHTS: readonly [number, string][] = [
  [12, 'a school ruler'],
  [18, 'the seat of a chair'],
  [29, 'a dining table'],
  [36, 'a kitchen counter'],
  [42, 'a bar counter'],
  [60, 'a refrigerator'],
  [80, 'a front door'],
  [96, 'a bedroom ceiling'],
  [120, 'a basketball hoop'],
];

export function pileHeight(pages: number): { text: string; like: string | null } {
  const inches = Math.max(1, Math.round(pages * INCHES_PER_PAGE));
  const feet = Math.floor(inches / 12);
  const rest = inches % 12;
  const text =
    inches < 24
      ? `${inches} ${inches === 1 ? 'inch' : 'inches'}`
      : `${feet} feet${rest ? ` ${rest} ${rest === 1 ? 'inch' : 'inches'}` : ''}`;
  const near = HEIGHTS.map(([h, like]) => ({ like, off: Math.abs(h - inches) / h })).sort(
    (a, b) => a.off - b.off
  )[0];
  return { text, like: near.off <= 0.1 ? near.like : null };
}

function monthGroups(data: YearReviewData): Group[] {
  return MONTHS.map((name, m) => ({
    label: name.slice(0, 1),
    strong: data.months.busiest === m + 1,
    ids: data.books.filter((b) => Number(b.date_read.slice(5, 7)) === m + 1).map((b) => b.id),
  }));
}

function genreGroups(data: YearReviewData): Group[] {
  const MAX = 6;
  const named = data.genres.counts;
  const own =
    named.length + (data.genres.unknown > 0 ? 1 : 0) <= MAX ? named : named.slice(0, MAX - 1);
  const shown = new Set<GenreId>(own.map((g) => g.genre));
  const groups: Group[] = own.map(({ genre }) => ({
    label: GENRES[genre].label,
    ids: data.books.filter((b) => b.genre === genre).map((b) => b.id),
  }));
  const rest = data.books.filter((b) => !shown.has(b.genre));
  if (rest.length > 0) {
    groups.push({
      label: own.length === named.length ? GENRES.unknown.label : 'Everything else',
      ids: rest.map((b) => b.id),
    });
  }
  return groups;
}

function decadeGroups(data: YearReviewData): Group[] {
  const MAX = 8;
  const PRINTED_DECADES = 1800;
  const dated = data.books.filter((b) => b.year_published && b.year_published <= data.year);
  const decades = [...new Set(dated.map((b) => Math.floor(b.year_published! / 10) * 10))].sort(
    (a, b) => a - b
  );
  // One "Older" column holds everything before the ones named, however far back it goes.
  const modern = decades.filter((d) => d >= PRINTED_DECADES);
  const own = modern.slice(decades.length > Math.min(modern.length, MAX) ? -(MAX - 1) : -MAX);
  const groups: Group[] = own.map((d) => ({
    label: `${d}s`,
    ids: dated.filter((b) => Math.floor(b.year_published! / 10) * 10 === d).map((b) => b.id),
  }));
  const early = dated.filter((b) => b.year_published! < (own[0] ?? Infinity));
  if (early.length > 0) groups.unshift({ label: 'Older', ids: early.map((b) => b.id) });
  return groups;
}

function ratingGroups(data: YearReviewData): Group[] {
  const bins = [...new Set(data.books.flatMap((b) => (b.rating === null ? [] : [b.rating])))].sort(
    (a, b) => a - b
  );
  const groups: Group[] = bins.map((r) => ({
    label: String(r),
    strong: r === 5,
    ids: data.books.filter((b) => b.rating === r).map((b) => b.id),
  }));
  const unrated = data.books.filter((b) => b.rating === null);
  if (unrated.length > 0) groups.push({ label: 'None', ids: unrated.map((b) => b.id) });
  return groups;
}

function daysLeft(data: YearReviewData): number {
  return Math.round((Date.parse(`${data.year}-12-31`) - Date.parse(data.today)) / 86_400_000);
}

function openBeat(data: YearReviewData, name: string | null): YearBeat {
  const body: Line[] = [
    [
      'The shelf is empty for now. Start, and it fills with every book you finished, in the order you finished them.',
    ],
  ];
  const left = daysLeft(data);
  if (!data.complete && left > 0 && left <= 31) {
    body.push([
      `There ${left === 1 ? 'is a day' : `are ${left} days`} left in ${data.year}, and anything you finish by then joins it.`,
    ]);
  }
  return {
    kind: 'open',
    title: [
      name ? `${name}, this is your ${data.year} in books.` : `This is your ${data.year} in books.`,
    ],
    body,
  };
}

function countBeat(data: YearReviewData): YearBeat {
  const n = data.books.length;
  const by = new Map(data.books.map((b) => [b.id, b]));
  const first = data.ends ? by.get(data.ends.first_id)! : data.books[0];
  const last = data.ends ? by.get(data.ends.last_id)! : data.books[n - 1];
  const body: Line[] = [];
  if (n === 1) {
    body.push([
      'It was ',
      { book: first.title },
      `, finished on ${longDate(first.date_read, data.year)}.`,
    ]);
  } else if (data.books[0].date_read === data.books[n - 1].date_read) {
    body.push([`They are all marked finished on ${longDate(first.date_read, data.year)}.`]);
  } else if (data.ends && first.id !== last.id) {
    body.push([
      'The first was ',
      { book: first.title },
      `, finished on ${longDate(first.date_read, data.year)}. The ${data.complete ? 'last' : 'latest'} was `,
      { book: last.title },
      `, on ${longDate(last.date_read, data.year)}.`,
    ]);
  }
  const compare: string[] = [];
  if (data.last_year !== null) {
    const diff = n - data.last_year;
    if (diff > 0) compare.push(`That is ${num(diff)} more than in ${data.year - 1}.`);
    else if (diff === 0) compare.push(`You finished exactly as many in ${data.year - 1}.`);
    else compare.push(`In ${data.year - 1} you finished ${num(data.last_year)}.`);
  }
  const goal = data.goals.find((g) => g.kind === 'books');
  if (goal) {
    const togo = goal.target - goal.progress;
    if (togo < 0) compare.push(`Your goal was ${num(goal.target)}, and you went past it.`);
    else if (togo === 0) compare.push(`Your goal was ${num(goal.target)}, and you met it.`);
    else if (data.complete) compare.push(`Your goal was ${num(goal.target)}.`);
    else
      compare.push(
        `Your goal is ${num(goal.target)}, so there ${togo === 1 ? 'is one' : `are ${num(togo)}`} to go.`
      );
  }
  if (compare.length) body.push([compare.join(' ')]);
  return {
    kind: 'count',
    figure: { value: n },
    title: [n === 1 ? 'book finished' : 'books finished'],
    body,
  };
}

/** The busiest month and two decoys, in calendar order. Null when it would be a poor question. */
export function guessOptions(data: YearReviewData): number[] | null {
  const { busiest, counts } = data.months;
  if (busiest === null || data.books.length < 8) return null;
  const others = counts
    .map((count, i) => ({ month: i + 1, count }))
    .filter((m) => m.month !== busiest && m.count > 0)
    .sort((a, b) => b.count - a.count || a.month - b.month);
  if (others.length < 3) return null;
  return [busiest, others[0].month, others[1].month].sort((a, b) => a - b);
}

export function monthsBeat(data: YearReviewData, guess: number | null): YearBeat {
  const { counts, busiest, longest_gap: gap } = data.months;
  const title = new Map(data.books.map((b) => [b.id, b.title]));
  const body: Line[] = [];
  if (busiest !== null && guess !== null) {
    body.push([
      guess === busiest
        ? 'Your guess was right.'
        : `You guessed ${MONTHS[guess - 1]}, which had ${num(counts[guess - 1])}.`,
    ]);
  }
  const through = data.complete ? 12 : Number(data.today.slice(5, 7));
  if (through >= 6 && counts.slice(0, through).every((c) => c > 0)) {
    body.push([
      through === 12
        ? 'You finished at least one book in every month of the year.'
        : 'You have finished at least one book in every month so far.',
    ]);
  }
  if (gap) {
    body.push([
      `The longest stretch without finishing a book was ${gap.days} days, between `,
      { book: title.get(gap.from_id)! },
      ' and ',
      { book: title.get(gap.to_id)! },
      '.',
    ]);
  }
  return {
    kind: 'months',
    title: [
      busiest !== null
        ? `${MONTHS[busiest - 1]} was your busiest month, with ${books(counts[busiest - 1])}.`
        : `Here is ${data.year}, month by month.`,
    ],
    body,
    groups: monthGroups(data),
  };
}

function pagesBeat(data: YearReviewData): YearBeat {
  const { total, known, longest_id, shortest_id } = data.pages;
  const by = new Map(data.books.map((b) => [b.id, b]));
  const pile = pileHeight(total);
  const body: Line[] = [
    [
      `As a pile of paperbacks, that is roughly ${pile.text}${pile.like ? `, about as tall as ${pile.like}` : ''}.`,
    ],
  ];
  const longest = longest_id === null ? undefined : by.get(longest_id);
  const shortest = shortest_id === null ? undefined : by.get(shortest_id);
  if (longest && shortest && longest.pages !== shortest.pages) {
    body.push([
      { book: longest.title },
      ` was the longest, at ${num(longest.pages!)} pages, and `,
      { book: shortest.title },
      ` the shortest, at ${num(shortest.pages!)}.`,
    ]);
  }
  if (known < data.books.length) {
    body.push([
      `That counts ${num(known)} of your ${books(data.books.length)}. The rest have no page count on record.`,
    ]);
  }
  return {
    kind: 'pages',
    figure: { value: total },
    title: ['pages read'],
    body,
  };
}

function genresBeat(data: YearReviewData): YearBeat {
  const { counts, unknown, shift } = data.genres;
  const [first, second] = counts;
  const body: Line[] = [];
  const lead = `${GENRES[first.genre].label} came first with ${books(first.count)}`;
  if (!second) {
    body.push([
      first.count === data.books.length
        ? `They were all ${GENRES[first.genre].inline}.`
        : `${lead}.`,
    ]);
  } else if (second.count === first.count) {
    const tied = counts.filter((g) => g.count === first.count);
    const names = [GENRES[first.genre].label, ...tied.slice(1).map((g) => GENRES[g.genre].inline)];
    if (tied.length === 2) {
      body.push([`${names[0]} ties with ${names[1]} at ${books(first.count)} each.`]);
    } else if (tied.length <= 4) {
      body.push([...joinLines(names), ` tie at ${books(first.count)} each.`]);
    } else {
      body.push([
        `No genre came first. ${opening(tied.length)} of them tie at ${books(first.count)} each.`,
      ]);
    }
  } else {
    body.push([`${lead}, then ${GENRES[second.genre].inline} with ${num(second.count)}.`]);
  }
  if (shift) {
    body.push([
      shift.before === 0
        ? `${GENRES[shift.genre].label} is less than 1% of the rest of your read shelf and ${shift.now}% of this year.`
        : `${GENRES[shift.genre].label} is ${shift.before}% of the rest of your read shelf and ${shift.now}% of this year.`,
    ]);
  }
  if (unknown > 0) {
    body.push([
      unknown === 1
        ? 'The catalog names no genre for one of them.'
        : `The catalog names no genre for ${num(unknown)} of them.`,
    ]);
  }
  return {
    kind: 'genres',
    title: ['The colors on the spines are genres.'],
    body,
    groups: genreGroups(data),
  };
}

function authorsBeat(data: YearReviewData): YearBeat | null {
  const { top, distinct, new_count, new_best } = data.authors;
  const n = data.books.length;
  const by = new Map(data.books.map((b) => [b.id, b]));
  const body: Line[] = [];
  let ids: number[] = [];
  let title: Line;
  if (top.length === 1) {
    const [{ name, count, book_ids }] = top;
    ids = book_ids;
    if (count === n) {
      title = [`Every book you finished was by ${name}.`];
    } else {
      title = [`You read ${name} more than anyone else.`];
      const shown = ids.slice(0, 3).map((id): Part => ({ book: by.get(id)!.title }));
      const more = count - shown.length;
      body.push([
        `${opening(count)} of the books were theirs: `,
        ...joinLines(more > 0 ? [...shown, `${num(more)} more`] : shown),
        '.',
      ]);
    }
  } else if (top.length > 1) {
    const each = opening(top[0].count).toLowerCase();
    // One book from each in turn, so every author has a cover up before anyone has two.
    ids = top[0].book_ids.flatMap((_, i) => top.map((a) => a.book_ids[i]));
    if (top.length <= 3) {
      title = [`You read ${each} books each by `, ...joinLines(top.map((a) => a.name)), '.'];
    } else {
      title = [`You read ${each} books each by ${num(top.length)} different authors.`];
      if (top.length <= 6) body.push(['They were ', ...joinLines(top.map((a) => a.name)), '.']);
    }
  } else if (distinct === n) {
    title = ['Every book came from a different author.'];
  } else return null;

  if (new_count !== null && new_count > 0) {
    const book = new_best ? by.get(new_best.book_id)! : null;
    const line: Line = [];
    if (distinct === 1) line.push('This was the first time they were on your read shelf.');
    else if (new_count === distinct) {
      line.push(`All ${num(distinct)} of the year's authors were new to your shelf.`);
    } else {
      line.push(
        `Of the year's ${num(distinct)} authors, ${num(new_count)} ${new_count === 1 ? 'was' : 'were'} new to your shelf.`
      );
    }
    if (new_best && book && distinct > 1) {
      line.push(
        ` ${new_count === 1 ? 'That was' : 'One was'} ${new_best.name}, and you gave `,
        { book: book.title },
        ` ${stars(book.rating!)}.`
      );
      if (ids.length === 0) ids = [book.id];
    }
    body.push(line);
  }
  return ids.length > 0 ? { kind: 'authors', title, body, ids } : null;
}

function waitBeat(data: YearReviewData): YearBeat {
  const wait = data.wait!;
  const book = data.books.find((b) => b.id === wait.book_id)!;
  const body: Line[] = [
    [
      `You added it on ${longDate(book.date_added!, data.year)} and finished it on ${longDate(book.date_read, data.year)}.`,
    ],
  ];
  if (data.added_before_year >= 2) {
    body.push([
      data.added_before_year === data.books.length
        ? `Every book you finished was already in your library when ${data.year} began.`
        : `${opening(data.added_before_year)} of the books you finished were already in your library when ${data.year} began.`,
    ]);
  }
  return {
    kind: 'wait',
    // Not "waited": an export cannot say whether this was a first reading.
    title: [
      { book: book.title },
      ` had been in your library for ${num(wait.days)} days when you finished it.`,
    ],
    body,
    ids: [book.id],
  };
}

/** There is no year 0 between 1 BC and AD 1. */
const yearsApart = (from: number, to: number) => to - from - (from < 0 && to > 0 ? 1 : 0);

function publishedBeat(data: YearReviewData): YearBeat {
  const by = new Map(data.books.map((b) => [b.id, b]));
  const oldest = by.get(data.published!.oldest_id)!;
  const newest = by.get(data.published!.newest_id)!;
  const era = (y: number) => (y < 0 ? `${-y} BC` : String(y));
  return {
    kind: 'published',
    title: ['The oldest was ', { book: oldest.title }, `, from ${era(oldest.year_published!)}.`],
    body: [
      [
        'The newest was ',
        { book: newest.title },
        `, from ${era(newest.year_published!)}, ${num(yearsApart(oldest.year_published!, newest.year_published!))} years later.`,
      ],
    ],
    groups: decadeGroups(data),
  };
}

function ratingsBeat(data: YearReviewData): YearBeat {
  const { mean, mean_before, five_star, lowest_id, rated } = data.ratings;
  const body: Line[] = [];
  const avg = mean!.toFixed(2);
  if (mean_before === null) {
    if (five_star > 0) body.push([`Your average for the year was ${avg}.`]);
  } else {
    const before = mean_before.toFixed(2);
    body.push([
      avg === before
        ? `Your average was ${avg}, the same as for the rest of your read shelf.`
        : `Your average was ${avg}. For the rest of your read shelf it is ${before}.`,
    ]);
  }
  const low = data.books.find((b) => b.id === lowest_id);
  if (low) body.push(['The lowest was ', { book: low.title }, `, at ${stars(low.rating!)}.`]);
  const unrated = data.books.length - rated;
  if (unrated > 0) {
    body.push([`${opening(unrated)} ${unrated === 1 ? 'book has' : 'books have'} no rating yet.`]);
  }
  return {
    kind: 'ratings',
    title: [
      five_star > 0
        ? `You gave ${books(five_star)} five stars.`
        : `You rated the year ${avg} on average.`,
    ],
    body,
    groups: ratingGroups(data),
  };
}

function wordsBeat(data: YearReviewData): YearBeat {
  const { book_id, text, cut } = data.words!;
  const book = data.books.find((b) => b.id === book_id)!;
  return {
    kind: 'words',
    title: ['What you wrote about ', { book: book.title }],
    body: [[`You gave it ${stars(book.rating!)}.`]],
    quote: { text, cut },
    ids: [book_id],
  };
}

function nextBeat(data: YearReviewData): YearBeat {
  const { count, oldest } = data.to_read;
  const body: Line[] = [];
  if (oldest) {
    body.push([
      count === 1 ? 'It is ' : 'The one that has waited longest is ',
      { book: oldest.title },
      `${oldest.author ? ` by ${oldest.author}` : ''}, added on ${longDate(oldest.date_added, data.year)}.`,
    ]);
  }
  return {
    kind: 'next',
    title: [
      count === 1
        ? `One book is waiting for you in ${data.year + 1}.`
        : `${opening(count)} books are waiting for you in ${data.year + 1}.`,
    ],
    body,
  };
}

export function buildYearBeats(
  data: YearReviewData,
  opts: { name?: string | null } = {}
): YearBeat[] {
  const n = data.books.length;
  if (n === 0) return [];
  const beats: YearBeat[] = [openBeat(data, opts.name?.trim() || null), countBeat(data)];
  const charts = n >= SMALL_YEAR;
  const activeMonths = data.months.counts.filter((c) => c > 0).length;

  if (charts && activeMonths >= 2) {
    const options = guessOptions(data);
    if (options) {
      beats.push({
        kind: 'guess',
        title: ['Which month did you finish the most books?'],
        body: [['The shelf is about to sort itself by month. Take a guess first.']],
        options,
      });
    }
    beats.push(monthsBeat(data, null));
  }
  if (data.pages.known >= 3 && data.pages.known * 2 >= n) beats.push(pagesBeat(data));
  if (charts && data.genres.counts.length > 0 && data.genres.unknown * 2 <= n) {
    beats.push(genresBeat(data));
  }
  if (charts) {
    const authors = authorsBeat(data);
    if (authors) beats.push(authors);
  }
  if (data.wait) beats.push(waitBeat(data));
  if (charts && data.published && data.published.known * 2 >= n) {
    const groups = decadeGroups(data);
    const by = new Map(data.books.map((b) => [b.id, b]));
    const span =
      by.get(data.published.newest_id)!.year_published! -
      by.get(data.published.oldest_id)!.year_published!;
    if (groups.length >= 3 && span >= 15) beats.push(publishedBeat(data));
  }
  if (data.ratings.rated >= SMALL_YEAR && new Set(data.books.map((b) => b.rating)).size >= 2) {
    beats.push(ratingsBeat(data));
  }
  if (data.words) beats.push(wordsBeat(data));
  if (data.shortlist.length >= 2) {
    beats.push({
      kind: 'crown',
      title: ['Choose your book of the year.'],
      body: [
        [
          data.shortlist.length >= 6
            ? 'These are among the ones you rated highest.'
            : 'These are the ones you rated highest.',
        ],
      ],
      ids: data.shortlist,
    });
  }
  if (data.to_read.count > 0) beats.push(nextBeat(data));
  beats.push({ kind: 'card', title: [`Your ${data.year} in books`], body: [] });
  return beats;
}

/** The book named on the card: the reader's choice, else the only candidate, else none. */
export function crowned(data: YearReviewData, chosen: number | null): YearBook | null {
  const id = chosen ?? (data.shortlist.length === 1 ? data.shortlist[0] : null);
  return data.books.find((b) => b.id === id) ?? null;
}
