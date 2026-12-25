import { contrastRatio } from '@/lib/contrast';
import { GENRE_IDS, GENRES, SPINE_INK } from '@/lib/yearGenres';

it.each(GENRE_IDS.map((id) => [id]))('prints a readable title on a %s spine', (id) => {
  expect(contrastRatio(GENRES[id].color, SPINE_INK)).toBeGreaterThanOrEqual(4.5);
});

it('gives every genre a color of its own', () => {
  expect(new Set(GENRE_IDS.map((id) => GENRES[id].color)).size).toBe(GENRE_IDS.length);
});
