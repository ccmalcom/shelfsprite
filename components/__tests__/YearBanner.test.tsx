/**
 * @jest-environment jsdom
 */
import { render, screen } from '@testing-library/react';
import YearBanner from '@/components/YearBanner';

const mockKeys: unknown[] = [];
let mockStats = { books: 3, undated: 0 };
jest.mock('swr', () => ({
  __esModule: true,
  default: (key: unknown) => {
    mockKeys.push(key);
    return { data: key ? { stats: mockStats } : undefined };
  },
}));
jest.mock('@/lib/api', () => ({ api: {}, GOALS_KEY: 'goals' }));

const on = (y: number, m: number, d: number) => {
  jest.useFakeTimers({ now: new Date(y, m - 1, d, 20) });
};

beforeEach(() => {
  mockKeys.length = 0;
  mockStats = { books: 3, undated: 0 };
  window.localStorage.clear();
});
afterEach(() => jest.useRealTimers());

it('points at the year in December and through January', () => {
  on(2026, 12, 31);
  const { unmount } = render(<YearBanner />);
  expect(screen.getByRole('link')).toHaveAttribute('href', '/year');
  expect(screen.getByText('Your 2026 in books is ready.')).toBeInTheDocument();
  expect(mockKeys).toContainEqual(['goals', 2026]);
  unmount();

  on(2027, 1, 20);
  render(<YearBanner />);
  expect(screen.getByText('Your 2026 in books is ready.')).toBeInTheDocument();
  expect(mockKeys).toContainEqual(['goals', 2026]);
});

it('stays away the rest of the year, and fetches nothing', () => {
  on(2026, 11, 30);
  const { container } = render(<YearBanner />);
  expect(container).toBeEmptyDOMElement();
  expect(mockKeys.every((k) => k === null)).toBe(true);
});

it('stays away from a reader with no read books, but not from one with undated books', () => {
  on(2026, 12, 5);
  mockStats = { books: 0, undated: 0 };
  const { container, unmount } = render(<YearBanner />);
  expect(container).toBeEmptyDOMElement();
  unmount();
  mockStats = { books: 0, undated: 4 };
  render(<YearBanner />);
  expect(screen.getByRole('link')).toBeInTheDocument();
});

it('shrinks to a link once the page has been opened', () => {
  on(2026, 12, 5);
  window.localStorage.setItem('shelfsprite:year-opened:2026', '1');
  render(<YearBanner />);
  expect(screen.getByRole('link', { name: 'Open your 2026 in books again' })).toBeInTheDocument();
});
