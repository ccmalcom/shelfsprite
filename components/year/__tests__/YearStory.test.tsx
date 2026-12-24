/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { yearBook, yearData } from '@/lib/__tests__/yearFixture';
import type { YearReviewData } from '@/lib/yearReview';
import YearStory from '../YearStory';

// The card step draws on a canvas, which jsdom does not have.
jest.mock('../YearCardStep', () => ({
  __esModule: true,
  default: ({ crown }: { crown: { title: string } | null }) => (
    <p>card for {crown?.title ?? 'nobody'}</p>
  ),
}));

const months = [7, 7, 7, 7, 3, 3, 3, 5, 5, 10];
const books = months.map((m, i) =>
  yearBook(i + 1, { date_read: `2026-${String(m).padStart(2, '0')}-0${(i % 9) + 1}` })
);
const data = yearData(books, {
  shortlist: [1, 2, 3],
  undated: { count: 2, books: [] },
});
data.months.busiest = 7;

const story = (over: Partial<YearReviewData> = {}) => {
  const onClose = jest.fn();
  render(
    <YearStory
      data={{ ...data, ...over }}
      name="Sam"
      archetype={null}
      onClose={onClose}
      onDatesSaved={jest.fn()}
    />
  );
  return onClose;
};
const heading = () => screen.getByRole('heading', { level: 1 });
const next = () => fireEvent.click(screen.getByRole('button', { name: /^(Start|Next|Show me)$/ }));

beforeEach(() => {
  window.localStorage.clear();
  // jsdom lays nothing out; give the stage a phone's size so the books are placed.
  jest
    .spyOn(Element.prototype, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(0, 0, 372, 420));
});
afterEach(() => jest.restoreAllMocks());

it('walks forward and back, and closes at the end', () => {
  const onClose = story();
  expect(heading()).toHaveTextContent('Sam, this is your 2026 in books.');
  next();
  expect(heading()).toHaveTextContent('10');
  expect(screen.getAllByRole('listitem')).toHaveLength(10);
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(heading()).toHaveTextContent('Sam');
  for (let i = 0; i < 20 && !screen.queryByRole('button', { name: 'Done' }); i++) next();
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('moves with the arrow keys and closes on Escape', () => {
  const onClose = story();
  fireEvent.keyDown(window, { key: 'ArrowRight' });
  expect(heading()).toHaveTextContent('books finished');
  fireEvent.keyDown(window, { key: 'ArrowLeft' });
  fireEvent.keyDown(window, { key: 'ArrowLeft' });
  expect(heading()).toHaveTextContent('Sam');
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(onClose).toHaveBeenCalled();
});

it('answers a guess on the following step', () => {
  story();
  next();
  next();
  fireEvent.click(screen.getByRole('button', { name: 'March' }));
  expect(heading()).toHaveTextContent('July was your busiest month, with 4 books.');
  expect(screen.getByText('You guessed March, which had 3.')).toBeInTheDocument();
});

it('puts the chosen book on the card and remembers it', () => {
  story();
  while (!screen.queryByText('Choose your book of the year.')) next();
  fireEvent.click(screen.getByRole('button', { name: 'Book 2 by Author 2' }));
  expect(screen.getByRole('button', { name: 'Book 2 by Author 2' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  next();
  expect(screen.getByText('card for Book 2')).toBeInTheDocument();
  expect(window.localStorage.getItem('shelfsprite:book-of-the-year:2026')).toBe('2');
});

it('ignores a remembered choice that is no longer on the list', () => {
  window.localStorage.setItem('shelfsprite:book-of-the-year:2026', '99');
  story();
  while (!screen.queryByText(/^card for/)) next();
  expect(screen.getByText('card for nobody')).toBeInTheDocument();
});

it('offers the date list only when books are missing dates', () => {
  story();
  expect(screen.getByText(/2 books on your read shelf have no finish date/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Add finish dates' }));
  expect(screen.getByRole('dialog', { name: 'When did you finish these?' })).toBeInTheDocument();
});

it('says nothing about dates when none are missing', () => {
  story({ undated: { count: 0, books: [] } });
  expect(screen.queryByText(/no finish date/)).not.toBeInTheDocument();
});
