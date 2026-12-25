/**
 * Raw catalog subjects -> one genre family (lib/yearGenres.ts).
 *
 * A subject that names a genre outright ("Science fiction", "Fiction, fantasy, epic") counts
 * three times as much as one that only hints at it ("Space flight", "Wizards"), so a stray motif
 * never outvotes the catalog's own label. Fiction and nonfiction are settled first, because LC
 * headings such as "Women scientists" or "History" sit on plenty of novels.
 */
import type { GenreId } from '@/lib/yearGenres';
import { fictionKind } from './libraryShape';

const NAMED = 3;
const HINT = 1;

interface Rule {
  genre: GenreId;
  named: RegExp;
  hint?: RegExp;
}

/** Order is the tie-break: the more specific shelf wins. */
const FICTION_RULES: readonly Rule[] = [
  {
    genre: 'scifi',
    named:
      /science[- ]?fiction|sci-?fi\b|ciencia[- ]?ficci[oó]n|space opera|dystopia|cyberpunk|time travel/,
    hint: /\bspace (warfare|flight|travel|ships?|colonies|stations?)|inter(stellar|planetary|galactic)|extraterrestrial|\baliens?\b|human-alien|\brobots?\b|\bandroids?\b|artificial intelligence|post-?apocalyp|astronauts|life on other planets|genetic engineering/,
  },
  {
    genre: 'fantasy',
    named: /\bfantasy|mytholog|fairy tales|magic realism|magical realism|sword and sorcery/,
    hint: /\bmagic\b|\bmagicians?\b|\bwizards?\b|\bwitch(es|craft)?\b|\bdragons?\b|\bfairies\b|\belves\b|\bgods\b|\bgoddesses\b|\bmyths?\b/,
  },
  {
    genre: 'horror',
    named: /\bhorror/,
    hint: /\bghosts?\b|\bghost stories|\bvampires?\b|\bhaunted\b|\bzombies?\b|\bdemons?\b/,
  },
  {
    genre: 'mystery',
    named: /\bmyster(y|ies)\b|\bdetective|\bthrillers?\b|\bsuspense|\bcrime\b|spy stories/,
    hint: /\bmurder|\bpolice\b|\bespionage\b|\bprivate investigators?\b|serial (murder|kill)/,
  },
  {
    genre: 'romance',
    named: /\bromance|\blove stories|\bromantic (comedy|fiction|suspense)/,
  },
  {
    genre: 'historical',
    named: /historical (fiction|novel)|fiction,.*\bhistorical|\bfiction\b.*\bhistorical\b/,
    hint: /world war, 19\d\d-19\d\d|\bcivil war\b/,
  },
];

const FORMAT_RULES: readonly Rule[] = [
  // Not "comic books, strips, etc.", which is also the heading on novels ABOUT comics.
  { genre: 'comics', named: /graphic novel|comics & graphic|^comics$|\bmanga\b/ },
  {
    genre: 'poetry',
    named: /^poetry\b|\bpoems\b|\bamerican poetry|\benglish poetry|^(drama|plays)$/,
  },
];

const MEMOIR = /\bmemoirs?\b|biograph/;

function best(subjects: string[], rules: readonly Rule[]): GenreId | null {
  let winner: GenreId | null = null;
  let top = 0;
  for (const rule of rules) {
    let score = 0;
    for (const s of subjects) {
      if (rule.named.test(s)) score += NAMED;
      else if (rule.hint?.test(s)) score += HINT;
    }
    if (score > top) {
      top = score;
      winner = rule.genre;
    }
  }
  return winner;
}

export function genreOf(subjects: string[] | null | undefined): GenreId {
  const list = (Array.isArray(subjects) ? subjects : [])
    .filter((s): s is string => typeof s === 'string')
    .map((s) => s.trim().toLowerCase())
    // Prize and bestseller tags name no genre, and "Hugo Award" style tags would skew the count.
    .filter((s) => s && !/award|bestseller|times reviewed|^nyt:|^series:/.test(s));
  if (list.length === 0) return 'unknown';

  const format = best(list, FORMAT_RULES);
  if (format) return format;

  const kind = fictionKind(list);
  if (kind === 'nonfiction') return list.some((s) => MEMOIR.test(s)) ? 'memoir' : 'nonfiction';
  const fiction = best(list, FICTION_RULES);
  if (fiction) return fiction;
  return kind === 'fiction' ? 'fiction' : 'unknown';
}
