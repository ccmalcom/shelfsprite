/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AuthCallbackPage from '../page';
import { EFFECTIVE_DATE } from '@/lib/legal';

const updateUser = jest.fn();
const supabase = {
  auth: {
    getSession: jest.fn().mockResolvedValue({ data: { session: { access_token: 't' } } }),
    setSession: jest.fn(),
    updateUser,
  },
};

jest.mock('@/utils/supabase/client', () => ({
  getSupabaseClient: () => supabase,
}));

jest.mock('@/components/EntryFrame', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

async function fillPasswords() {
  render(<AuthCallbackPage />);
  const password = await screen.findByLabelText('Password');
  fireEvent.change(password, { target: { value: 'longenough' } });
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'longenough' } });
}

describe('AuthCallbackPage terms agreement', () => {
  beforeEach(() => {
    updateUser.mockReset().mockResolvedValue({ error: null });
  });

  it('shows a required checkbox that links to both documents', async () => {
    await fillPasswords();
    const box = screen.getByRole('checkbox', {
      name: /you agree to the terms and privacy policy/i,
    });
    expect(box).toBeRequired();
    expect(box).not.toBeChecked();
    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
    expect(screen.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute(
      'href',
      '/privacy'
    );
  });

  it('does not set the password until the box is ticked', async () => {
    await fillPasswords();
    fireEvent.submit(screen.getByRole('button', { name: /set password/i }).closest('form')!);
    expect(
      await screen.findByText(/agree to the terms and privacy policy to continue/i)
    ).toBeVisible();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it('records the agreement with the password once ticked', async () => {
    await fillPasswords();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.submit(screen.getByRole('button', { name: /set password/i }).closest('form')!);
    await waitFor(() => expect(updateUser).toHaveBeenCalledTimes(1));
    const arg = updateUser.mock.calls[0][0];
    expect(arg.password).toBe('longenough');
    expect(arg.data.terms_version).toBe(EFFECTIVE_DATE);
    expect(Number.isNaN(Date.parse(arg.data.terms_accepted_at))).toBe(false);
  });
});
