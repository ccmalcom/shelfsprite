/**
 * Pure candidate predicates ported from mylibrary/recommend.py. No database, no
 * network. Shared by /recommend (wave 3c-1), /books/{id}/similar (3c-2) and
 * /discover (3c-3), which is why they live apart from the orchestrators.
 */
import { normalizeTitle, surname } from './dedup';
import { subjectHits } from './exclusions';
import { fictionKind } from './libraryShape';
import { titleSim, STRONG_SIM } from './similarity';

/** recommend.py:59-60 tuning knobs. */
export const MAX_PER_AUTHOR = 2;
export const MAX_LIBRARY_AUTHOR_SHARE = 0.4;

/** The two author caps, per run. recMix.ts sets them from the reader's author variety. */
export interface AuthorCaps {
  maxPerAuthor: number;
  libraryShare: number;
}

export const DEFAULT_AUTHOR_CAPS: AuthorCaps = {
  maxPerAuthor: MAX_PER_AUTHOR,
  libraryShare: MAX_LIBRARY_AUTHOR_SHARE,
};

/**
 * recommend._dedup_key. Python returns a (normalized title, surname) TUPLE and uses
 * it as a set/dict key; JS has no tuple keys, so it is flattened with a NUL
 * separator. Safe because normalizeTitle and surname emit only [a-z0-9 ], so no
 * title/author pair can forge a different pair's key.
 */
export function dedupKey(title: string | null, author: string | null): string {
  return `${normalizeTitle(title)}\u0000${surname(author)}`;
}

/** Python's `key == ("", "")` guard in _assemble. */
export const EMPTY_DEDUP_KEY = dedupKey(null, null);

/** recommend._allowed_languages: an empty library language set means English only. */
export function allowedLanguages(libraryLanguages: Set<string>): Set<string> {
  return libraryLanguages.size ? new Set(libraryLanguages) : new Set(['en']);
}

/** recommend._language_ok: unknown language always passes; a known one must be allowed. */
export function languageOk(lang: string | null | undefined, allowed: Set<string>): boolean {
  if (!lang) return true;
  return allowed.has(lang);
}

// Not global: a /g regex carries lastIndex between .exec calls and would return
// null on every other invocation.
const SERIES_PAREN_RE = /\(([^()]+?),\s*(?:#|book\s+|vol\.?\s+|volume\s+)(\d{1,3})\)/i;

/**
 * recommend._series_info: pull (series name, position) out of a Goodreads/OL-style
 * trailing parenthetical like '(Mistborn, #6)' or '(The Stormlight Archive, Book 2)'.
 * Most books carry no such marker; null just means we cannot tell from the title.
 */
export function seriesInfo(title: string | null): [string, number] | null {
  if (!title) return null;
  const m = SERIES_PAREN_RE.exec(title);
  if (!m) return null;
  const name = m[1].replace(/\s+/g, ' ').trim().toLowerCase();
  if (!name) return null;
  return [name, parseInt(m[2], 10)];
}

/**
 * recommend._series_ok: block book N (N > 1) of a series the reader has not started.
 * Titles with no detectable marker always pass -- dropping candidates on a guess would
 * silently remove unrelated standalones too.
 */
export function seriesOk(title: string | null, librarySeries: Map<string, Set<number>>): boolean {
  const info = seriesInfo(title);
  if (info === null) return true;
  const [name, position] = info;
  if (position <= 1) return true;
  const owned = librarySeries.get(name);
  if (!owned) return false;
  for (const p of owned) if (p < position) return true;
  return false;
}

const SERIES_NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
};
const SERIES_NUMBER = '(\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)';
const SERIES_ORDINAL = '(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)';
const SERIES_ENTRY = '(?:book|novel|installment|instalment|volume|entry|title)';
// Each pattern's group 1 is the position. The ordinal form insists on a following
// "in"/"of" so "her second novel" (the author's, not the series') does not match.
const DESCRIPTION_SERIES_RES = [
  new RegExp(`\\bbook\\s+${SERIES_NUMBER}\\b`, 'i'),
  new RegExp(`\\b${SERIES_ORDINAL}\\s+${SERIES_ENTRY}\\s+(?:in|of)\\b`, 'i'),
  new RegExp(`#\\s?(\\d{1,2})\\s+in\\b`, 'i'),
  /\b(sequel)\s+to\b/i,
];

/**
 * The series position a catalog description states ("Book 2", "the third installment
 * in", "sequel to"), or null. Catalog titles rarely carry the Goodreads "(Series, #2)"
 * marker that seriesInfo reads, so the description is often the only place it shows.
 */
export function descriptionSeriesPosition(description: string | null): number | null {
  if (!description) return null;
  for (const re of DESCRIPTION_SERIES_RES) {
    const m = re.exec(description);
    if (!m) continue;
    const token = m[1].toLowerCase();
    if (token === 'sequel') return 2;
    const n = SERIES_NUMBER_WORDS[token] ?? parseInt(token, 10);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/**
 * #136: block a candidate whose description says it is a later book in a series when
 * the reader has no book by that author, so they cannot have started it. Only consulted
 * when the title has no series marker; seriesOk decides those. With no series name to
 * match, the author is the best available stand-in, so a reader who knows the author
 * still sees the book.
 */
export function descriptionSeriesOk(
  cand: { title?: string | null; author?: string | null; description?: string | null },
  libraryAuthors: Set<string>
): boolean {
  if (seriesInfo(cand.title ?? null) !== null) return true;
  const position = descriptionSeriesPosition(cand.description ?? null);
  if (position === null || position <= 1) return true;
  const last = surname(cand.author ?? null);
  return last !== '' && libraryAuthors.has(last);
}

/**
 * recommend._fuzzy_duplicate: catches same-work editions that survive the exact
 * (title, author) dedup key -- an abridged or reissued edition credited to a
 * different "author". Author agreement is deliberately NOT required.
 *
 * Python iterates `set(library_titles)`, whose order is arbitrary; irrelevant here
 * because the result is a short-circuiting `any()`.
 */
export function fuzzyDuplicate(title: string | null, libraryTitles: string[]): boolean {
  if (!title) return false;
  for (const lt of new Set(libraryTitles)) {
    if (titleSim(title, lt) >= STRONG_SIM) return true;
  }
  return false;
}

const LEARNER_EDITION_MARKERS = [
  'graded reader',
  'for foreign speakers',
  'for esl',
  'for efl',
  'esl reader',
  'efl reader',
  'english language learners',
  'simplified english edition',
  "learner's edition",
  'students of english',
];

/** recommend._is_learner_edition: graded-reader / ESL reissues are dropped outright. */
export function isLearnerEdition(cand: {
  title?: string | null;
  subjects?: string[] | null;
}): boolean {
  const haystack = [cand.title || '', ...(cand.subjects ?? [])].join(' | ').toLowerCase();
  return LEARNER_EDITION_MARKERS.some((marker) => haystack.includes(marker));
}

// Box sets, omnibuses and many-in-one ebook bundles. Free-text catalog search surfaces
// them constantly (#52), and a 45-title bundle is never a book to recommend. Matched on
// the title only: a subject like "Collections" would also flag real story collections.
const COLLECTION_EDITION_MARKERS = [
  'box set',
  'boxed set',
  'boxset',
  'omnibus',
  'titles in one',
  'books in one',
  'novels in one',
  'complete works',
  'complete series',
  'ultimate collection',
  'collection set',
  // Many-novel anthologies that free-text discovery queries surface ("J. M. Barrie Complete
  // Novels", "A Literary Cavalcade-V", "Illustrated literature of all nations [8 novels]").
  'complete novels',
  'collected novels',
  'collected works',
  'cavalcade',
  'literature of all nations',
];
// "(Book 1&2)", "Books 1-4", "21 Time Travel & Dystopia Stories" / "17 Book Collection",
// small bundles such as "2 Books Collection Set" (a pair that can hold a library book), and
// a bracketed single-digit count such as "[8 novels]" or "(3 Books)".
const COLLECTION_EDITION_RES = [
  /\bbooks?\s+\d+\s*(?:&|-|–|and|to)\s*\d+/,
  /\b\d{2,}\+?\s+(?:[a-z&'-]+\s+){0,4}(?:stories|novels?|books?|titles|novellas?)\b/,
  /\b\d+\s+(?:books?|novels?)\s+(?:collection|set|bundle)\b/,
  /[[(]\s*\d\s+(?:novels|books|novellas|titles)\s*[\])]/,
];

/** Drop box sets, omnibuses and multi-book bundles, which are never a recommendation. */
export function isCollectionEdition(cand: { title?: string | null }): boolean {
  const title = (cand.title || '').toLowerCase();
  return (
    COLLECTION_EDITION_MARKERS.some((marker) => title.includes(marker)) ||
    COLLECTION_EDITION_RES.some((re) => re.test(title))
  );
}

/**
 * A book that is not out yet: a publication year after this one, or, when the catalog gives a
 * month or a full date (Google Books' publishedDate, "2026-11" or "2026-11-15"), one after
 * `now`. Catalogs list preorders a year or more ahead, and a reader cannot act on a pick they
 * cannot get. Unknown dates pass, and so does a work whose first publication year is known and
 * past: a Google hit's year is its EDITION's, so a classic's preorder paperback is not new.
 */
export function isUnreleased(
  cand: { year?: number | null; first_publish_year?: number | null; raw?: unknown },
  now: Date = new Date()
): boolean {
  const thisYear = now.getUTCFullYear();
  const first = cand.first_publish_year;
  if (typeof first === 'number' && first > 0) {
    if (first > thisYear) return true;
    if (first < thisYear) return false;
  }
  if (typeof cand.year === 'number' && cand.year > thisYear) return true;
  const published = (cand.raw as { volumeInfo?: { publishedDate?: unknown } } | null | undefined)
    ?.volumeInfo?.publishedDate;
  if (typeof published !== 'string') return false;
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/.exec(published.trim());
  if (!m) return false;
  const year = Number(m[1]);
  if (year !== thisYear) return year > thisYear;
  if (!m[2]) return false;
  const month = Number(m[2]) - 1;
  if (!m[3]) return month > now.getUTCMonth();
  return Date.UTC(year, month, Number(m[3])) > now.getTime();
}

// Titles that announce a study aid about another book. These decide on their own.
const STUDY_AID_TITLE_RES = [
  /\b(?:study guide|sparknotes|cliffsnotes|summary of|analysis of|workbook|trivia)\b/,
  /\bsummary\s*(?:&|and)\s*analysis\b/,
  /\bcritical essays\b/,
];
// Titles that suggest a book ABOUT books, films or a fandom: companions, encyclopedias
// ("Ghiblipedia"), making-of books. Novels use these words too (Emily Wilde's Encyclopaedia
// of Faeries), so they decide only when no subject says fiction. Deliberately narrow: "guide
// to" alone would take The Hitchhiker's Guide to the Galaxy, "companion" alone Ali Smith's
// Companion Piece, and "the art of" The Art of Racing in the Rain.
const COMPANION_TITLE_RES = [
  /\b(?:official|unofficial|ultimate|essential|complete|definitive|illustrated|visual|reader'?s|critical)\s+(?:guide|companion|handbook)\b/,
  /\bcompanion\s+to\b/,
  /\bcompanion$/,
  /\w+pedia\b/,
  /\bencyclop(?:a)?edia\b/,
  /\bthe making of\b/,
];

// Catalog subjects of criticism, reference and art/film books. Google categories are whole
// strings ("Literary Criticism", "Performing Arts"); Open Library headings add subdivisions
// ("Criticism and interpretation").
const NON_NOVEL_SUBJECT_MARKERS = [
  'literary criticism',
  'criticism',
  'study aids',
  'reference',
  'encyclopedias',
  'dictionaries',
  'performing arts',
  'motion pictures',
  'film',
  'language arts',
  'bibliography',
];
// Short umbrella categories matched whole, so "Art" does not catch "Martial arts" fiction.
const NON_NOVEL_SUBJECT_EXACT = new Set(['art', 'design', 'photography', 'music', 'animation']);

/**
 * A nonfiction companion to fiction: a study guide, encyclopedia, critical study, or art or
 * film book ("Miyazaki and the Hero's Journey", "Ghiblipedia"). A study-aid title decides
 * on its own. A companion-style title or a criticism/reference/art subject decides only when
 * no OTHER subject says the book is fiction: novels borrow those title words, and Open
 * Library merges critical editions into a novel's work record, so a real novel can carry
 * "Criticism and interpretation" beside "Fiction".
 */
export function isNonNovelCompanion(cand: {
  title?: string | null;
  subjects?: string[] | null;
}): boolean {
  const title = (cand.title || '').toLowerCase();
  if (STUDY_AID_TITLE_RES.some((re) => re.test(title))) return true;
  const subjects = (cand.subjects ?? []).map((s) => String(s).toLowerCase().trim());
  const isMarker = (s: string) =>
    NON_NOVEL_SUBJECT_EXACT.has(s) || NON_NOVEL_SUBJECT_MARKERS.some((m) => s.includes(m));
  const companionTitle = COMPANION_TITLE_RES.some((re) => re.test(title));
  if (!companionTitle && !subjects.some(isMarker)) return false;
  return fictionKind(subjects.filter((s) => !isMarker(s))) !== 'fiction';
}

// Letters that almost never occur in English titles but are common in translations
// (Turkish, Portuguese, Spanish, Polish, Nordic, German, Czech, Hungarian), and function
// words that mark a Romance or Germanic title ("La vida inmortal de Henrietta Lacks").
const NON_ENGLISH_LETTER_RE = /[ğışçöüãõñłøåæœßąęźżčřšžěůőű]/;
const FOREIGN_FUNCTION_WORD_RE =
  /(?:^|[^\p{L}])(?:de|del|la|las|los|el|le|les|des|du|der|das|die|den|il|di|della|het|een|och)(?=[^\p{L}]|$)/u;
const TITLE_STOPWORDS = new Set(['the', 'and', 'of', 'a', 'an', 'in', 'to', 'for', 'with']);

function nameTokens(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((t) => t.length >= 4 && !TITLE_STOPWORDS.has(t))
  );
}

/**
 * A foreign-language edition of a book the reader already has, such as "Henrietta Lacks'in
 * Ölümsüz Yaşamı" for The Immortal Life of Henrietta Lacks. The title-key and fuzzy checks
 * miss these because the translated title shares only the names, and catalog editions often
 * carry no language for languageOk to reject. All three must hold: the author is already in
 * the library, the title looks non-English (letters or function words English titles don't
 * use), and it shares at least two name words with a library title. Same-author English
 * sequels fail the second test.
 */
export function isTranslatedLibraryEdition(
  cand: { title?: string | null; author?: string | null },
  libraryTitles: string[],
  libraryAuthors: Set<string>
): boolean {
  const title = cand.title;
  if (!title || !cand.author || !libraryAuthors.has(surname(cand.author))) return false;
  const lower = title.toLowerCase();
  if (!NON_ENGLISH_LETTER_RE.test(lower) && !FOREIGN_FUNCTION_WORD_RE.test(lower)) return false;
  const candTokens = nameTokens(title);
  for (const libraryTitle of new Set(libraryTitles)) {
    let shared = 0;
    for (const token of nameTokens(libraryTitle)) {
      if (candTokens.has(token) && ++shared >= 2) return true;
    }
  }
  return false;
}

/**
 * recommend._apply_author_caps: cap per-author candidates and the overall share from
 * authors already in the library, so small libraries do not return same-author clones.
 *
 * The library-author trim REORDERS (new authors first). Python notes that capPool
 * re-sorts by retrieval_pool downstream, so the ordering is absorbed -- but it is
 * still observable when the pool is already under the cap, so it is reproduced exactly.
 */
export function applyAuthorCaps<T extends { author?: string | null }>(
  candidates: T[],
  libraryAuthors: Set<string>,
  preferredAuthors: Set<string> = new Set(),
  // Authors the reader asked for BY NAME in a discovery request ("my next Scalzi read").
  // Unlike a standing favorite, the request itself says the deck should be their books,
  // so these skip MAX_PER_AUTHOR. Pass them as preferredAuthors too for the library trim.
  uncappedAuthors: Set<string> = new Set(),
  // The reader's author variety (#192); the defaults are the caps before it existed.
  caps: AuthorCaps = DEFAULT_AUTHOR_CAPS
): T[] {
  const perAuthor = new Map<string, number>();
  const kept: T[] = [];
  for (const c of candidates) {
    const a = surname(c.author ?? null);
    if (a && !uncappedAuthors.has(a)) {
      const n = perAuthor.get(a) ?? 0;
      // MAX_PER_AUTHOR is a QUALITY guard, not a weak-inference crutch, so preferred
      // authors are deliberately NOT exempt from it: a favorite does not make ten
      // books by one person a good deck.
      if (n >= caps.maxPerAuthor) continue;
      perAuthor.set(a, n + 1);
    }
    kept.push(c);
  }

  const total = kept.length;
  if (!total) return kept;
  // The 40% library-author trim assumes "already on your shelf" means "not
  // discovery". An explicit favorite is precisely the statement that the assumption
  // is wrong, so a preferred author sorts into `non`: the trim never drops them and
  // the reorder never pushes them down.
  const isPreferred = (c: T) => preferredAuthors.has(surname(c.author ?? null));
  const lib = kept.filter((c) => libraryAuthors.has(surname(c.author ?? null)) && !isPreferred(c));
  const non = kept.filter((c) => !libraryAuthors.has(surname(c.author ?? null)) || isPreferred(c));
  // `total` stays kept.length, so maxLib is computed against the same denominator as
  // before and the budget for genuinely-library authors does not silently grow.
  // Python's int() truncates toward zero, unlike Math.round.
  const maxLib = Math.max(1, Math.trunc(total * caps.libraryShare));
  if (lib.length > maxLib) return [...non, ...lib.slice(0, maxLib)];
  return kept;
}

/**
 * The served deck's own library-author cap. applyAuthorCaps holds library authors to
 * 40% of the candidate POOL, which still leaves the reranker enough of them to fill
 * half a ten-card deck. This takes the first `n` of `ordered` (already in serve order)
 * with library authors at most 40% of the deck, then backfills with the skipped
 * library-author picks when there are not enough others: a small pool yields a full
 * deck, never a starved one. Preferred authors are exempt, as in applyAuthorCaps.
 * Serve order is kept.
 */
export function capDeckLibraryAuthors<T extends { author?: string | null }>(
  ordered: T[],
  n: number,
  libraryAuthors: Set<string>,
  preferredAuthors: Set<string> = new Set(),
  libraryShare: number = MAX_LIBRARY_AUTHOR_SHARE
): T[] {
  const size = Math.min(n, ordered.length);
  const maxLib = Math.max(1, Math.trunc(size * libraryShare));
  const isLib = (c: T) => {
    const a = surname(c.author ?? null);
    return libraryAuthors.has(a) && !preferredAuthors.has(a);
  };
  const chosen = new Set<T>();
  let lib = 0;
  for (const c of ordered) {
    if (chosen.size >= size) break;
    if (isLib(c)) {
      if (lib >= maxLib) continue;
      lib++;
    }
    chosen.add(c);
  }
  for (const c of ordered) {
    if (chosen.size >= size) break;
    chosen.add(c);
  }
  return ordered.filter((c) => chosen.has(c));
}

/**
 * "Mostly new authors" (#192): authors from the reader's last few decks go behind every
 * other candidate, and only as many of them as it takes to keep `floor` candidates. A
 * favorite author is never held back. Order is otherwise kept.
 */
export function deprioritizeRecentAuthors<T extends { author?: string | null }>(
  candidates: T[],
  recentAuthors: Set<string>,
  floor: number,
  preferredAuthors: Set<string> = new Set()
): T[] {
  if (!recentAuthors.size) return candidates;
  const isRecent = (c: T) => {
    const a = surname(c.author ?? null);
    return a !== '' && recentAuthors.has(a) && !preferredAuthors.has(a);
  };
  const fresh = candidates.filter((c) => !isRecent(c));
  const recent = candidates.filter(isRecent);
  return [...fresh, ...recent.slice(0, Math.max(0, floor - fresh.length))];
}

/**
 * The reader turned off "suggest the next book in series I've started" (#192): keep
 * standalones and first books only. A position comes from the title's "(Series, #2)"
 * marker when there is one, else from the description ("Book 2", "sequel to"). A book
 * with no detectable position passes, as everywhere else in this module.
 */
export function onlySeriesStarts<T extends { title?: string | null; description?: string | null }>(
  candidates: T[]
): T[] {
  return candidates.filter((c) => {
    const info = seriesInfo(c.title ?? null);
    if (info !== null) return info[1] <= 1;
    const position = descriptionSeriesPosition(c.description ?? null);
    return position === null || position <= 1;
  });
}

/** Re-exported so this module stays the one import site for candidate predicates.
 *  The definition lives in exclusions.ts, which the favorites editor also imports;
 *  recFilters cannot be that home because it pulls similarity.ts into any bundle. */
export { subjectHits } from './exclusions';

export interface ConstrainableCandidate {
  author?: string | null;
  year?: number | null;
  subjects?: string[] | null;
}

/**
 * recommend._apply_directive_constraints: filter assembled candidates by the standing
 * directive's hard constraints (year range, exclude_subjects, exclude_authors).
 * Language is handled upstream by overriding the signal's allowed-language set.
 * Unknown/missing fields always PASS -- never drop a candidate for lacking metadata.
 */
export function applyDirectiveConstraints<T extends ConstrainableCandidate>(
  candidates: T[],
  constraints: Record<string, unknown>
): T[] {
  // Python's `if not constraints` -- an EMPTY object is falsy there but truthy in JS.
  if (!constraints || Object.keys(constraints).length === 0) return candidates;

  const minYear = constraints.min_year as number | null | undefined;
  const maxYear = constraints.max_year as number | null | undefined;
  const excludeSubjects = ((constraints.exclude_subjects as string[] | null) ?? []).map((s) =>
    s.toLowerCase()
  );
  const excludeAuthors = new Set(
    ((constraints.exclude_authors as string[] | null) ?? []).map((a) => a.toLowerCase())
  );

  return candidates.filter((cand) => {
    const year = cand.year;
    // Python's isinstance(year, int): a float year fails the check and passes the filter.
    if (typeof year === 'number' && Number.isInteger(year)) {
      if (minYear != null && year < minYear) return false;
      if (maxYear != null && year > maxYear) return false;
    }
    if (excludeSubjects.length) {
      const subjects = (cand.subjects ?? []).map((s) => String(s).toLowerCase());
      for (const term of excludeSubjects) {
        if (subjects.some((s) => subjectHits(term, s))) return false;
      }
    }
    // PYTHON QUIRK: a candidate's SURNAME is compared against the constraint's full
    // lowercased author string, so `exclude_authors: ["John Ringo"]` never matches.
    // Reproduced on purpose.
    if (excludeAuthors.size && excludeAuthors.has(surname(cand.author ?? null).toLowerCase())) {
      return false;
    }
    return true;
  });
}

/**
 * recommend._clean_constraints: keep only the supported, catalog-filterable
 * constraints and normalize their types.
 *
 * Supported: languages (2-letter lowercased), min_year/max_year (int),
 * exclude_subjects (lowercased). Page-count and standalone/series constraints are
 * intentionally unsupported -- catalog candidates don't reliably carry that data --
 * so they are dropped even when the model emits them.
 *
 * DEVIATIONS, both narrower than Python and both safe:
 *  - Python's `isinstance(val, int)` rejects a float, but JSON.parse erases the
 *    int/float distinction, so a wire value of `1990.0` reaches us as the integer
 *    1990 and is accepted here where Python would drop it. Same class of divergence
 *    as recommendRun's candidate_index check.
 *  - Python's `str.isdigit()` is Unicode-aware (it accepts superscripts and
 *    non-Latin digits, some of which then make `int()` raise); `/^\d+$/` is
 *    ASCII-only. The years Claude emits are ASCII.
 */
export function cleanConstraints(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  const langs = ((raw.languages as unknown[] | null) ?? [])
    .filter((x) => String(x).trim() !== '')
    // Truncate to 2 AFTER trim + lowercase, exactly like Python's `.strip().lower()[:2]`.
    .map((x) => String(x).trim().toLowerCase().slice(0, 2));
  if (langs.length) out.languages = langs;

  for (const key of ['min_year', 'max_year'] as const) {
    const val = raw[key];
    // Python checks bool FIRST because bool subclasses int -- True would become 1.
    if (typeof val === 'boolean') continue;
    if (typeof val === 'number' && Number.isInteger(val)) out[key] = val;
    else if (typeof val === 'string' && /^\d+$/.test(val.trim())) out[key] = Number(val.trim());
  }

  const excl = ((raw.exclude_subjects as unknown[] | null) ?? [])
    .filter((x) => String(x).trim() !== '')
    .map((x) => String(x).trim().toLowerCase());
  if (excl.length) out.exclude_subjects = excl;

  return out;
}

/**
 * recommend._apply_discovery_constraints: filter the RAW candidate pool by the
 * reader's stated era + exclude_subjects constraints, BEFORE assembly -- so the
 * cap can never keep a constraint-violating book over a valid one.
 *
 * Deliberately NOT applyDirectiveConstraints: this one has no exclude_authors
 * branch, and it operates on (candidate, reason) pool entries rather than
 * assembled candidates. Language is handled separately, by overriding the signal's
 * allowed-language set in runDiscover. Unknown/missing fields always PASS.
 */
export function applyDiscoveryConstraints<C extends ConstrainableCandidate>(
  pool: Array<[C, string]>,
  constraints: Record<string, unknown>
): Array<[C, string]> {
  // Python's `if not constraints` -- an EMPTY object is falsy there but truthy in JS.
  if (!constraints || Object.keys(constraints).length === 0) return pool;

  const minYear = constraints.min_year as number | null | undefined;
  const maxYear = constraints.max_year as number | null | undefined;
  const exclude = ((constraints.exclude_subjects as string[] | null) ?? []).map((s) =>
    s.toLowerCase()
  );

  return pool.filter(([cand]) => {
    const year = cand.year;
    // Python's isinstance(year, int): a float year fails the check and passes the filter.
    if (typeof year === 'number' && Number.isInteger(year)) {
      if (minYear != null && year < minYear) return false;
      if (maxYear != null && year > maxYear) return false;
    }
    if (exclude.length) {
      const subjects = (cand.subjects ?? []).map((s) => String(s).toLowerCase());
      for (const term of exclude) {
        if (subjects.some((s) => subjectHits(term, s))) return false;
      }
    }
    return true;
  });
}
