'use client';

import type { AuthorVariety } from '@/lib/api';

const VARIETY_OPTIONS: { value: AuthorVariety; label: string; hint: string }[] = [
  {
    value: 'familiar',
    label: 'Authors I know',
    hint: 'More books by authors already on your shelf.',
  },
  {
    value: 'balanced',
    label: 'Balanced',
    hint: 'A mix of authors you know and authors new to you.',
  },
  {
    value: 'new',
    label: 'Mostly new authors',
    hint: 'At most one pick from authors you have read, and no repeats from your last few decks.',
  },
];

export interface RecommendationMixValue {
  authorVariety: AuthorVariety;
  continueSeries: boolean;
}

/**
 * The reader's recommendation mix (#192): author variety and series continuation for book
 * picks. Controlled: CustomInstructions owns the value because it is saved inside the same
 * directive record as the favorites, in one PUT.
 */
export default function RecommendationMix({
  value,
  disabled,
  onChange,
}: {
  value: RecommendationMixValue;
  disabled: boolean;
  onChange: (next: RecommendationMixValue) => void;
}) {
  return (
    <section aria-labelledby="recommendation-mix-heading" className="space-y-3">
      <div>
        <h4 id="recommendation-mix-heading" className="text-sm font-semibold text-text">
          Recommendation mix
        </h4>
        <p className="text-xs text-muted">How your book picks are chosen.</p>
      </div>
      <fieldset className="space-y-2" disabled={disabled}>
        <legend className="text-sm text-text">Authors</legend>
        {VARIETY_OPTIONS.map((o) => (
          <label key={o.value} className="flex min-h-11 items-start gap-3 text-sm text-text">
            <input
              type="radio"
              name="author-variety"
              className="mt-1"
              value={o.value}
              checked={value.authorVariety === o.value}
              onChange={() => onChange({ ...value, authorVariety: o.value })}
            />
            <span>
              {o.label}
              <span className="block text-xs text-muted">{o.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <label className="flex min-h-11 items-start gap-3 text-sm text-text">
        <input
          type="checkbox"
          className="mt-1"
          checked={value.continueSeries}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, continueSeries: e.target.checked })}
        />
        <span>
          Suggest the next book in series I&apos;ve started
          <span className="block text-xs text-muted">
            Off means standalones and first books only.
          </span>
        </span>
      </label>
    </section>
  );
}
