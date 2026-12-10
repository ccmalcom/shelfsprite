/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from '@testing-library/react';
import ConfirmPanel from '../ConfirmPanel';

const HASH = 'a'.repeat(56);

// jsdom does not implement form navigation; stop the default so the test only sees the guard.
function blockNavigation(form: HTMLFormElement) {
  form.addEventListener('submit', (e) => e.preventDefault());
}

describe('ConfirmPanel', () => {
  it('posts the token hash and type to the verify route behind a button', () => {
    const { container } = render(
      <ConfirmPanel params={{ ok: true, tokenHash: HASH, type: 'invite' }} />
    );
    const form = container.querySelector('form')!;
    expect(form).toHaveAttribute('method', 'post');
    expect(form).toHaveAttribute('action', '/auth/confirm/verify');
    expect(container.querySelector('input[name="token_hash"]')).toHaveValue(HASH);
    expect(container.querySelector('input[name="type"]')).toHaveValue('invite');
    expect(screen.getByRole('button', { name: 'Accept your invite' })).toBeEnabled();
  });

  it('uses password-reset wording for a recovery link', () => {
    render(<ConfirmPanel params={{ ok: true, tokenHash: HASH, type: 'recovery' }} />);
    expect(screen.getByRole('heading', { name: 'Reset your password' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument();
  });

  it('disables the button after the first submit so the one-time token is posted once', () => {
    const { container } = render(
      <ConfirmPanel params={{ ok: true, tokenHash: HASH, type: 'invite' }} />
    );
    const form = container.querySelector('form')!;
    blockNavigation(form);
    fireEvent.submit(form);
    expect(screen.getByRole('button')).toBeDisabled();
  });

  it('shows the expired message for a bad link', () => {
    render(<ConfirmPanel params={{ ok: false }} />);
    expect(screen.getByText(/invalid or has expired/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to sign in' })).toBeInTheDocument();
    expect(document.querySelector('form')).toBeNull();
  });
});
