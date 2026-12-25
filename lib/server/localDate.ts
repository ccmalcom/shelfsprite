/**
 * "Today" for the reader rather than for the server.
 *
 * The server runs in UTC, so an American who finishes a book on the evening of December 31 would
 * have it filed under January 1 of the next year. The browser sends its own calendar date; it is
 * believed only when it is a real date within a day of UTC, which every time zone is.
 */
import { todayIsoDate } from './serialize';
import { isCalendarDate } from './titles';

const DAY_MS = 86_400_000;

export function localDateOrToday(claimed: unknown): string {
  const utc = todayIsoDate();
  if (typeof claimed !== 'string' || !isCalendarDate(claimed)) return utc;
  return Math.abs(Date.parse(claimed) - Date.parse(utc)) <= DAY_MS ? claimed : utc;
}
