/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { yearBook, yearData } from '@/lib/__tests__/yearFixture';
import YearDates from '../YearDates';

const mockSave = jest.fn();
jest.mock('@/lib/api', () => ({
  api: { saveFinishDates: (...args: unknown[]) => mockSave(...args) },
}));

const data = yearData([yearBook(1)], {
  undated: {
    count: 1,
    books: [{ id: 8, title: 'Dune', author: null, cover_url: null, date_added: null }],
  },
});

beforeEach(() => mockSave.mockReset());

it('saves a date as it is picked and reports the change', async () => {
  mockSave.mockResolvedValue({ saved: [8] });
  const onDone = jest.fn();
  render(<YearDates data={data} onDone={onDone} />);
  fireEvent.change(screen.getByLabelText('Finish date for Dune'), {
    target: { value: '2026-02-03' },
  });
  expect(await screen.findByText('Saved')).toBeInTheDocument();
  expect(mockSave).toHaveBeenCalledWith([{ id: 8, date_read: '2026-02-03' }]);
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(onDone).toHaveBeenCalledWith(true);
});

it('waits for a whole year when one is typed, and never sends a future date', () => {
  render(<YearDates data={data} onDone={jest.fn()} />);
  const input = screen.getByLabelText('Finish date for Dune');
  for (const value of ['0002-02-03', '0202-02-03', '2999-01-01']) {
    fireEvent.change(input, { target: { value } });
  }
  expect(mockSave).not.toHaveBeenCalled();
});

it('says so when a date does not save', async () => {
  mockSave.mockRejectedValue(new Error('offline'));
  const onDone = jest.fn();
  render(<YearDates data={data} onDone={onDone} />);
  fireEvent.change(screen.getByLabelText('Finish date for Dune'), {
    target: { value: '2026-02-03' },
  });
  expect(await screen.findByText(/did not save/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(onDone).toHaveBeenCalledWith(false);
});
