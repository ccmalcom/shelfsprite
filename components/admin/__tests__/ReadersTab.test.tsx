/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ReadersTab, parseUtc, timeAgo } from '@/components/admin/ReadersTab';
import type { AdminReader, AdminReadersReport } from '@/lib/api';

const getAdminReaders = jest.fn();
const listAdminActivity = jest.fn();
const setAdminReaderHidden = jest.fn();
const deleteAdminReader = jest.fn();

jest.mock('@/lib/api', () => ({
  getAdminReaders: (...a: unknown[]) => getAdminReaders(...a),
  listAdminActivity: (...a: unknown[]) => listAdminActivity(...a),
  setAdminReaderHidden: (...a: unknown[]) => setAdminReaderHidden(...a),
  deleteAdminReader: (...a: unknown[]) => deleteAdminReader(...a),
}));

// Call the fetcher once per key without involving SWR's shared cache.
jest.mock('swr', () => {
  const React = jest.requireActual('react');
  function useMockSWR(key: unknown, fetcher: () => Promise<unknown>) {
    const [data, setData] = React.useState(undefined);
    React.useEffect(() => {
      let alive = true;
      fetcher().then((d: unknown) => {
        if (alive) setData(d);
      });
      return () => {
        alive = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [JSON.stringify(key)]);
    const mutate = () => fetcher().then((d: unknown) => setData(d));
    return { data, isLoading: data === undefined, mutate };
  }
  return { __esModule: true, default: useMockSWR };
});

const COUNTS = {
  books: 0,
  to_read: 0,
  rated: 0,
  reviews: 0,
  recommendation_runs: 0,
  picks_kept: 0,
  picks_passed: 0,
  picks_already_read: 0,
  goals: 0,
  titles: 0,
  feedback: 0,
  ai_calls: 0,
  ai_cost_usd: 0,
};

const NO_SETUP = {
  signed_in: false,
  api_key: false,
  books: false,
  profile_built: false,
  recommendations: false,
};

const ANA: AdminReader = {
  user_id: 'sb-ana',
  email: 'ana@example.com',
  status: 'active',
  is_admin: false,
  hidden: false,
  invited_at: '2026-12-01T10:00:00',
  joined_at: '2026-12-01T11:00:00',
  last_sign_in_at: '2026-12-10T12:00:00',
  last_active_at: '2026-12-10T12:00:00',
  active_days_7d: 2,
  setup: { ...NO_SETUP, signed_in: true, api_key: true, books: true },
  counts: { ...COUNTS, books: 42, rated: 30 },
  actions_30d: [{ action: 'book_rated', label: 'Rated or reviewed a book', count: 7 }],
};

const ADMIN: AdminReader = {
  ...ANA,
  user_id: 'sb-admin',
  email: 'admin@example.com',
  is_admin: true,
  actions_30d: [],
};

const QA: AdminReader = {
  ...ANA,
  user_id: 'sb-qa',
  email: null,
  status: null,
  hidden: true,
  actions_30d: [],
};

const REPORT: AdminReadersReport = {
  summary: {
    readers: 1,
    hidden: 1,
    signed_in: 1,
    active_7d: 1,
    funnel: { signed_in: 1, api_key: 1, books: 1, profile_built: 0, recommendations: 0 },
    actions_7d: [{ action: 'book_rated', label: 'Rated or reviewed a book', count: 5 }],
    logging_since: '2026-12-10T00:00:00',
    sign_ins_available: true,
  },
  readers: [ADMIN, ANA, QA],
};

beforeEach(() => {
  jest.clearAllMocks();
  getAdminReaders.mockResolvedValue(REPORT);
  listAdminActivity.mockResolvedValue({
    events: [
      {
        id: 1,
        user_id: 'sb-ana',
        email: 'ana@example.com',
        action: 'csv_imported',
        label: 'Imported a CSV',
        created_at: '2026-12-10T12:00:00',
      },
    ],
    total: 1,
    limit: 25,
    offset: 0,
  });
});

describe('ReadersTab', () => {
  it('shows the summary, setup funnel and this week’s actions', async () => {
    render(<ReadersTab />);
    expect(await screen.findByText('Active this week')).toBeInTheDocument();
    expect(screen.getByText('Profile: 0 of 1')).toBeInTheDocument();
    expect(screen.getByText('5')).toBeInTheDocument();
    expect(screen.getByText('Imported a CSV')).toBeInTheDocument();
  });

  it('hides admins until asked, then shows them', async () => {
    render(<ReadersTab />);
    await screen.findByText('Active this week');
    expect(screen.queryByRole('button', { name: /^admin@example\.com/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Include admins'));
    expect(await screen.findByRole('button', { name: /^admin@example\.com/ })).toBeInTheDocument();
    await waitFor(() =>
      expect(listAdminActivity).toHaveBeenLastCalledWith(
        expect.objectContaining({ includeAdmins: true })
      )
    );
  });

  it('expands a reader to counts and filters the feed to them', async () => {
    render(<ReadersTab />);
    const row = await screen.findByRole('button', { name: /^ana@example\.com/ });
    fireEvent.click(row);
    expect(screen.getByText('42')).toBeInTheDocument();
    const recent = screen.getByText('Logged actions, last 30 days').parentElement as HTMLElement;
    expect(within(recent).getByText('Rated or reviewed a book')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show their activity' }));
    await waitFor(() =>
      expect(listAdminActivity).toHaveBeenLastCalledWith(
        expect.objectContaining({ userId: 'sb-ana', offset: 0 })
      )
    );
  });
});

describe('hiding readers', () => {
  it('keeps hidden readers out until asked, and asks for their activity too', async () => {
    render(<ReadersTab />);
    await screen.findByText('Active this week');
    expect(screen.queryByRole('button', { name: /^sb-qa/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Show hidden (1)'));
    expect(await screen.findByRole('button', { name: 'Unhide sb-qa' })).toBeInTheDocument();
    expect(screen.getByText('hidden')).toBeInTheDocument();
    await waitFor(() =>
      expect(listAdminActivity).toHaveBeenLastCalledWith(
        expect.objectContaining({ includeHidden: true })
      )
    );
  });

  it('hides a reader and reloads the list', async () => {
    setAdminReaderHidden.mockResolvedValue({ hidden_user_ids: ['sb-ana', 'sb-qa'] });
    render(<ReadersTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Hide ana@example.com' }));
    await waitFor(() => expect(setAdminReaderHidden).toHaveBeenCalledWith('sb-ana', true));
    await waitFor(() => expect(getAdminReaders).toHaveBeenCalledTimes(2));
  });

  it('shows the error when hiding fails', async () => {
    setAdminReaderHidden.mockRejectedValue(new Error('server said no'));
    render(<ReadersTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Hide ana@example.com' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('server said no');
  });
});

describe('deleting readers', () => {
  it('warns that it is permanent and deletes only after confirming', async () => {
    deleteAdminReader.mockResolvedValue({ user_id: 'sb-ana', deleted: true });
    render(<ReadersTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete ana@example.com' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('permanent delete from the database');
    expect(deleteAdminReader).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete permanently' }));
    await waitFor(() => expect(deleteAdminReader).toHaveBeenCalledWith('sb-ana'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(getAdminReaders).toHaveBeenCalledTimes(2);
  });

  it('does nothing when cancelled', async () => {
    render(<ReadersTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete ana@example.com' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' })
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(deleteAdminReader).not.toHaveBeenCalled();
  });

  it('offers no delete for admins', async () => {
    render(<ReadersTab />);
    await screen.findByText('Active this week');
    fireEvent.click(screen.getByLabelText('Include admins'));
    await screen.findByRole('button', { name: /^admin@example\.com/ });
    expect(
      screen.queryByRole('button', { name: 'Delete admin@example.com' })
    ).not.toBeInTheDocument();
  });
});

describe('time helpers', () => {
  it('reads naive server timestamps as UTC', () => {
    expect(parseUtc('2026-12-10T12:00:00').toISOString()).toBe('2026-12-10T12:00:00.000Z');
    expect(parseUtc('2026-12-10T12:00:00Z').toISOString()).toBe('2026-12-10T12:00:00.000Z');
  });

  it('describes how long ago', () => {
    const now = new Date('2026-12-10T15:00:00Z');
    expect(timeAgo(null, now)).toBe('never');
    expect(timeAgo('2026-12-10T14:59:30', now)).toBe('just now');
    expect(timeAgo('2026-12-10T14:15:00', now)).toBe('45m ago');
    expect(timeAgo('2026-12-10T12:00:00', now)).toBe('3h ago');
    expect(timeAgo('2026-12-07T12:00:00', now)).toBe('3d ago');
  });
});
