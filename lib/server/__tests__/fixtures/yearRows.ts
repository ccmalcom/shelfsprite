/**
 * Fictional readers for the year page, as rows. Real titles with real catalog-style subjects,
 * so genres are exercised on the headings production actually stores.
 */
import { genreOf } from '../../yearGenre';
import type { YearRow } from '../../yearReview';

type Seed = [
  title: string,
  author: string,
  read: string | null,
  added: string | null,
  pages: number | null,
  published: number | null,
  rating: number | null,
  subjects: string[],
  extra?: Partial<YearRow> & { isbn?: string },
];

const SF = ['Fiction', 'Science fiction', 'Space flight'];
const FANTASY = ['Fiction, fantasy, general', 'Magic', 'Fiction'];
const MYTH = ['Greek mythology', 'Mythology, greek, fiction', 'Fiction'];
const MYSTERY = ['Detective and mystery stories', 'Murder, investigation', 'Fiction'];
const LIT = ['Fiction', 'Families', 'New York Times bestseller'];
const HIST = ['Historical fiction', 'World War, 1939-1945', 'Fiction'];
const MEMOIR = ['Biography & Autobiography', 'Memoir'];
const NONFICTION = ['History', 'Science', 'Nonfiction'];
const HORROR = ['Horror tales', 'Haunted houses', 'Fiction'];

const TYPICAL: Seed[] = [
  [
    'Project Hail Mary',
    'Andy Weir',
    '2026-01-05',
    '2025-09-12',
    496,
    2021,
    5,
    SF,
    { isbn: '9780593135204' },
  ],
  [
    'The Dispossessed',
    'Ursula K. Le Guin',
    '2026-01-17',
    '2025-07-16',
    352,
    1974,
    4.5,
    SF,
    { isbn: '9780061054884' },
  ],
  [
    'Circe',
    'Madeline Miller',
    '2026-02-02',
    '2025-12-26',
    393,
    2018,
    5,
    MYTH,
    {
      isbn: '9780316556347',
      isFavorite: true,
      review:
        'I kept slowing down so it would not end. The last forty pages undo everything the gods told her about herself, and Miller never once raises her voice to do it.',
    },
  ],
  [
    'The Song of Achilles',
    'Madeline Miller',
    '2026-02-20',
    '2026-02-03',
    378,
    2011,
    5,
    MYTH,
    { isbn: '9780062060624' },
  ],
  [
    'Leviathan Wakes',
    'James S.A. Corey',
    '2026-03-08',
    '2024-08-27',
    592,
    2011,
    4.5,
    ['Space warfare', 'Interplanetary voyages', 'series:The Expanse'],
    { isbn: '9780316129084' },
  ],
  [
    "Caliban's War",
    'James S. A. Corey',
    '2026-03-21',
    '2026-03-08',
    605,
    2012,
    4,
    SF,
    { isbn: '9780316129060' },
  ],
  [
    "Abaddon's Gate",
    'James S. A. Corey',
    '2026-03-30',
    '2026-03-22',
    566,
    2013,
    4,
    SF,
    { isbn: '9780316129077' },
  ],
  [
    'Piranesi',
    'Susanna Clarke',
    '2026-04-03',
    '2025-01-02',
    272,
    2020,
    5,
    FANTASY,
    { isbn: '9781635575637' },
  ],
  [
    'The Remains of the Day',
    'Kazuo Ishiguro',
    '2026-04-14',
    '2022-05-01',
    258,
    1989,
    4.5,
    ['Household employees', 'Butlers', 'Fiction'],
    { isbn: '9780679731726' },
  ],
  [
    'Station Eleven',
    'Emily St. John Mandel',
    '2026-05-28',
    '2025-11-30',
    333,
    2014,
    4,
    ['Fiction', 'Science Fiction', 'Time travel'],
    { isbn: '9780804172448' },
  ],
  [
    'Red Rising',
    'Pierce Brown',
    '2026-06-04',
    '2026-05-20',
    382,
    2014,
    4.5,
    SF,
    { isbn: '9780345539786' },
  ],
  [
    'Golden Son',
    'Pierce Brown',
    '2026-06-11',
    '2026-06-04',
    442,
    2015,
    5,
    SF,
    { isbn: '9780345539816' },
  ],
  [
    'Morning Star',
    'Pierce Brown',
    '2026-06-19',
    '2026-06-11',
    518,
    2016,
    4.5,
    SF,
    { isbn: '9780345539847' },
  ],
  [
    'Iron Gold',
    'Pierce Brown',
    '2026-06-29',
    '2026-06-20',
    600,
    2018,
    3.5,
    SF,
    { isbn: '9780425285916' },
  ],
  [
    'And Then There Were None',
    'Agatha Christie',
    '2026-07-02',
    '2025-03-03',
    264,
    1939,
    4,
    MYSTERY,
    { isbn: '9780062073488' },
  ],
  [
    'The Thursday Murder Club',
    'Richard Osman',
    '2026-07-06',
    '2026-06-28',
    382,
    2020,
    3.5,
    MYSTERY,
    { isbn: '9781984880963' },
  ],
  [
    'Frankenstein',
    'Mary Shelley',
    '2026-07-11',
    '2021-10-02',
    260,
    1818,
    4,
    ['Horror tales', 'Scientists', 'Fiction'],
    { isbn: '9780141439471' },
  ],
  [
    'The Haunting of Hill House',
    'Shirley Jackson',
    '2026-07-15',
    '2025-10-30',
    182,
    1959,
    4.5,
    HORROR,
    { isbn: '9780143039983' },
  ],
  [
    'Ariadne',
    'Jennifer Saint',
    '2026-07-21',
    '2026-07-12',
    308,
    2021,
    3,
    MYTH,
    { isbn: '9781250773586' },
  ],
  [
    'Elektra',
    'Jennifer Saint',
    '2026-07-26',
    '2026-07-22',
    304,
    2022,
    3,
    MYTH,
    { isbn: '9781250773616' },
  ],
  [
    'The Silence of the Girls',
    'Pat Barker',
    '2026-07-31',
    '2026-07-12',
    336,
    2018,
    4,
    ['Trojan War', 'Mythology, greek, fiction', 'Fiction'],
    { isbn: '9780385544214' },
  ],
  [
    'Ready Player One',
    'Ernest Cline',
    '2026-08-09',
    '2025-03-02',
    374,
    2011,
    2,
    ['Virtual reality', 'Fiction, dystopian', 'Puzzles'],
    { isbn: '9780307887443' },
  ],
  [
    'Educated',
    'Tara Westover',
    '2026-08-20',
    '2026-08-01',
    null,
    2018,
    4.5,
    MEMOIR,
    { isbn: '9780399590504' },
  ],
  [
    'Stick and Rudder',
    'Wolfgang Langewiesche',
    '2026-09-02',
    '2026-08-15',
    null,
    1944,
    4,
    ['Airplanes, piloting', 'Science'],
    { isbn: '9780070362406' },
  ],
  [
    'Babel',
    'R. F. Kuang',
    '2026-09-19',
    '2025-01-26',
    null,
    2022,
    4,
    FANTASY,
    { isbn: '9780063021426' },
  ],
  [
    'Tomorrow, and Tomorrow, and Tomorrow',
    'Gabrielle Zevin',
    '2026-10-01',
    '2026-09-20',
    null,
    2022,
    4,
    LIT,
    { isbn: '9780593321201' },
  ],
  [
    'All the Light We Cannot See',
    'Anthony Doerr',
    '2026-10-16',
    '2026-10-02',
    null,
    2014,
    4,
    HIST,
    { isbn: '9781476746586' },
  ],
  [
    'Annihilation',
    'Jeff VanderMeer',
    '2026-10-24',
    '2026-10-17',
    195,
    2014,
    4,
    ['Science-Fiction', 'Suspense fiction', 'Fiction'],
    { isbn: '9780374104092' },
  ],
  [
    'The Overstory',
    'Richard Powers',
    '2026-11-20',
    '2026-10-25',
    null,
    2018,
    null,
    ['trees', 'forest', 'Fiction'],
    { isbn: '9780393356687' },
  ],
  [
    'Light Bringer',
    'Pierce Brown',
    '2026-12-04',
    '2026-11-20',
    null,
    2023,
    4.5,
    SF,
    { isbn: '9780425285978' },
  ],
  ['The Employees', 'Olga Ravn', '2026-12-10', '2025-07-10', 136, 2018, null, []],
  [
    'The Buried Giant',
    'Kazuo Ishiguro',
    '2026-12-20',
    '2026-12-11',
    317,
    2015,
    3.5,
    FANTASY,
    { isbn: '9780307271037' },
  ],
];

const EARLIER: Seed[] = [
  ['Foundation', 'Isaac Asimov', '2025-02-24', '2024-01-01', 255, 1951, 4, SF],
  ['The Left Hand of Darkness', 'Ursula K. Le Guin', '2025-12-10', '2023-12-25', 304, 1969, 5, SF],
  [
    'Cloud Atlas',
    'David Mitchell',
    '2025-07-14',
    '2025-01-14',
    537,
    2004,
    4.5,
    ['Fantasy fiction', 'Fiction'],
  ],
  ['The Vanishing Half', 'Brit Bennett', '2024-11-22', '2024-09-06', 376, 2020, 3, LIT],
  ['Normal People', 'Sally Rooney', '2025-04-02', '2025-03-06', 273, 2018, 3, LIT],
  [
    'Beach Read',
    'Emily Henry',
    '2025-05-31',
    '2025-05-12',
    361,
    2020,
    3.5,
    ['Love stories', 'Fiction, romance, contemporary'],
  ],
  ['Becoming', 'Michelle Obama', '2023-05-31', '2023-05-12', 426, 2018, 4, MEMOIR],
  ['Sapiens', 'Yuval Noah Harari', '2022-08-01', '2022-05-12', 498, 2011, 4, NONFICTION],
  ['The Goldfinch', 'Donna Tartt', '2024-02-01', '2024-01-12', 771, 2013, 3.5, LIT],
  ['Gone Girl', 'Gillian Flynn', '2023-02-01', '2023-01-12', 422, 2012, 3.5, MYSTERY],
  [
    'The Da Vinci Code',
    'Dan Brown',
    null,
    '2019-01-12',
    489,
    2003,
    1.5,
    ['Suspense & Thriller', 'Holy Grail'],
  ],
  ['Atonement', 'Ian McEwan', null, '2019-02-12', 351, 2001, 4, LIT],
  ['Life of Pi', 'Yann Martel', null, '2026-08-12', 460, 2001, 4, LIT],
];

const WAITING: Seed[] = [
  ['Dune', 'Frank Herbert', null, '2021-03-03', 688, 1965, null, SF],
  ['Middlemarch', 'George Eliot', null, '2022-06-14', 880, 1871, null, LIT],
  ['The Ministry for the Future', 'Kim Stanley Robinson', null, '2026-04-21', 576, 2020, null, SF],
];

let nextId = 1;
function row(seed: Seed, shelf: string): YearRow {
  const [title, author, dateRead, dateAdded, pages, yearPublished, rating, subjects, extra = {}] =
    seed;
  const { isbn, ...rest } = extra;
  return {
    id: nextId++,
    title,
    author,
    shelf,
    dateRead,
    dateAdded,
    pages,
    yearPublished,
    rating,
    isFavorite: false,
    review: null,
    coverUrl: isbn ? `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg` : null,
    genre: genreOf(subjects),
    ...rest,
  };
}

export function makeRow(over: Partial<YearRow> = {}): YearRow {
  return {
    ...row(['A Book', 'An Author', '2026-05-05', '2026-05-01', 300, 2010, 4, ['Fiction']], 'read'),
    ...over,
  };
}

/** 32 finished books, a history, undated books and a to-read shelf. */
export function typicalRows(): YearRow[] {
  nextId = 1;
  return [
    ...TYPICAL.map((s) => row(s, 'read')),
    ...EARLIER.map((s) => row(s, 'read')),
    ...WAITING.map((s) => row(s, 'to-read')),
  ];
}

/** `n` books spread evenly over 2026, cycling through the typical titles. */
export function manyRows(n: number): YearRow[] {
  nextId = 1;
  return Array.from({ length: n }, (_, i) => {
    const seed = TYPICAL[(i * 7) % TYPICAL.length];
    const day = new Date(Date.UTC(2026, 0, 1 + Math.floor((i * 357) / n)));
    return {
      ...row(seed, 'read'),
      dateRead: day.toISOString().slice(0, 10),
      pages: 120 + ((i * 97) % 700),
      review: null,
    };
  });
}

/** The first `n` typical books and nothing else: a new reader. */
export function sparseRows(n: number): YearRow[] {
  nextId = 1;
  return TYPICAL.slice(0, n).map((s) => row(s, 'read'));
}
