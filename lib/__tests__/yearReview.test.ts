import { inReviewSeason, localIsoDate, reviewYear } from '@/lib/yearReview';

it('stays on the old year through January', () => {
  expect(reviewYear('2026-12-01')).toBe(2026);
  expect(reviewYear('2027-01-31')).toBe(2026);
  expect(reviewYear('2027-02-01')).toBe(2027);
});

it('is in season in December and January only', () => {
  const months = Array.from({ length: 12 }, (_, m) => String(m + 1).padStart(2, '0'));
  expect(months.filter((m) => inReviewSeason(`2026-${m}-15`))).toEqual(['01', '12']);
});

it('uses the calendar date on the device', () => {
  expect(localIsoDate(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
  expect(localIsoDate(new Date(2027, 0, 1, 0, 1))).toBe('2027-01-01');
});
