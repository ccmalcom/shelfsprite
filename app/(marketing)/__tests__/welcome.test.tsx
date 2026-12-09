/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import WelcomePage from '@/app/(marketing)/welcome/page';
import WaitlistForm from '@/app/(marketing)/welcome/WaitlistForm';

// next/image needs no network here, but it warns on unknown props in jsdom; render a plain img
// so the assertions read cleanly.
jest.mock('next/image', () => ({
  __esModule: true,
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
  default: (props: Record<string, unknown>) => <img {...(props as never)} />,
}));

const fetchMock = jest.fn();
beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe('welcome page', () => {
  it('renders all six sections', () => {
    render(<WelcomePage />);
    expect(
      screen.getByRole('heading', {
        name: /Tell it what you loved\. It finds what you'll read next\./i,
      })
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^Import$/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^Enrich$/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^Recommend$/ })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /The books it recommends exist/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /A profile built from evidence/i })
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Ask for an invite/i })).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
  });

  it('links to /login for people who already have an invite', () => {
    render(<WelcomePage />);
    const signIn = screen.getAllByRole('link', { name: /sign in/i });
    expect(signIn.length).toBeGreaterThan(0);
    signIn.forEach((a) => expect(a).toHaveAttribute('href', '/login'));
  });

  it('states the approved hero subline', () => {
    render(<WelcomePage />);
    expect(
      screen.getByText(
        'Real books from real catalogs, each with a reason tied to your own ratings.'
      )
    ).toBeInTheDocument();
  });

  it('says plainly, beside the hero form, that ShelfSprite runs on your own Anthropic key', () => {
    render(<WelcomePage />);
    const keyLine = screen.getByText(
      /ShelfSprite runs on your own Anthropic API key; you'll add it during setup\./
    );
    // In the hero, not only in the fine print further down.
    const hero = screen.getByRole('heading', { level: 1 }).closest('section');
    expect(hero).toContainElement(keyLine);
    // The fine print beside the second invite form stays.
    expect(
      screen.getByText(/ShelfSprite uses your own Anthropic API key for its AI features/)
    ).toBeInTheDocument();
  });

  it('shows an example recommendation whose reason cites books on the example shelf', () => {
    render(<WelcomePage />);
    const card = screen.getByRole('heading', { name: 'Rendezvous with Rama' }).closest('figure');
    expect(card).not.toBeNull();
    expect(card).toHaveTextContent('Arthur C. Clarke');
    expect(card).toHaveTextContent(/Why for you/i);
    expect(card).toHaveTextContent(/You gave Contact and Project Hail Mary five stars/);
    expect(card).toHaveTextContent(/example pick/i);
  });

  it('puts the real-books claim and the example pick before how it works', () => {
    render(<WelcomePage />);
    const realBooks = screen.getByRole('heading', { name: /The books it recommends exist/i });
    const example = screen.getByRole('heading', { name: 'Rendezvous with Rama' });
    const howItWorks = screen.getByRole('heading', { name: /Start with what you've read/i });
    // DOCUMENT_POSITION_FOLLOWING: the argument node comes after the reference node.
    expect(realBooks.compareDocumentPosition(howItWorks)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(example.compareDocumentPosition(howItWorks)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('gives the library screenshot descriptive alt text', () => {
    render(<WelcomePage />);
    expect(screen.getByAltText(/library/i)).toBeInTheDocument();
  });

  it('draws the example profile with short, untruncated trait chips', () => {
    render(<WelcomePage />);
    expect(screen.getByRole('heading', { name: 'The Wandering Escapist' })).toBeInTheDocument();
    const chips = screen.getByRole('list', { name: /trait highlights/i });
    const labels = Array.from(chips.querySelectorAll('li')).map((li) => li.textContent ?? '');
    expect(labels.length).toBeGreaterThan(0);
    labels.forEach((label) => expect(label).not.toMatch(/\u2026|\.\.\.$/));
  });

  // Legal-ish copy: it must not quietly disappear in a future redesign of this page.
  it('disclaims any affiliation with Goodreads and Amazon', () => {
    render(<WelcomePage />);
    expect(
      screen.getByText(
        /not affiliated with, endorsed by, or sponsored by Goodreads, Amazon, or The StoryGraph/i
      )
    ).toBeInTheDocument();
  });

  it('says a Goodreads account is not required', () => {
    render(<WelcomePage />);
    expect(screen.getByText(/You do not need a Goodreads account/i)).toBeInTheDocument();
    // The no-export starts the setup screen actually offers.
    expect(screen.getByText(/paste a list of titles, rate a grid/i)).toBeInTheDocument();
  });

  it('puts the footer outside <main> so it keeps the contentinfo landmark', () => {
    const { container } = render(<WelcomePage />);
    expect(container.querySelector('main footer')).toBeNull();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
  });
});

describe('waitlist form', () => {
  function fill(value = 'reader@example.com') {
    fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: /ask for an invite/i }));
  }

  it('replaces the form with a success message on 200', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    render(<WaitlistForm />);
    fill();
    expect(await screen.findByText(/on the list/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /ask for an invite/i })).not.toBeInTheDocument();
  });

  // Sent verbatim, mixed case and all: normalization is the server's job (trim + lowercase in
  // lib/server/inviteRequests.ts). The value is not padded with spaces because an <input
  // type="email"> refuses to submit one, in jsdom and in a real browser alike.
  it('posts the email and the honeypot field to /api/invite-requests', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    render(<WaitlistForm />);
    fill('Reader@Example.COM');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/invite-requests');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ email: 'Reader@Example.COM', website: '' });
  });

  it('shows an invalid-email message on 422 and keeps the form usable', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 422 });
    render(<WaitlistForm />);
    // Native validation accepts a bare host, Zod on the server does not: that gap is exactly
    // when the 422 branch fires in production.
    fill('nope@nope');
    expect(await screen.findByRole('alert')).toHaveTextContent(/email address/i);
    expect(screen.getByRole('button', { name: /ask for an invite/i })).toBeEnabled();
  });

  it('shows a rate-limited message on 429', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 429 });
    render(<WaitlistForm />);
    fill();
    expect(await screen.findByRole('alert')).toHaveTextContent(/too many/i);
  });

  it('shows an error and leaves the form usable when the network fails', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    render(<WaitlistForm />);
    fill();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ask for an invite/i })).toBeEnabled();
  });

  it('has a honeypot input that is hidden from assistive technology', () => {
    const { container } = render(<WaitlistForm />);
    const honeypot = container.querySelector('input[name="website"]');
    expect(honeypot).not.toBeNull();
    expect(honeypot).toHaveAttribute('tabindex', '-1');
    expect(honeypot!.closest('[aria-hidden="true"]')).not.toBeNull();
  });
});
