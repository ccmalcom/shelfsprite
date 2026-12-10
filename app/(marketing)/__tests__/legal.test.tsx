/**
 * @jest-environment jsdom
 */
import { render, screen } from '@testing-library/react';
import PrivacyPage from '@/app/(marketing)/privacy/page';
import TermsPage from '@/app/(marketing)/terms/page';
import EntryFrame from '@/components/EntryFrame';
import { CONTACT_EMAIL, LEGAL_DRAFT } from '@/lib/legal';

jest.mock('next/image', () => ({
  __esModule: true,
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
  default: (props: Record<string, unknown>) => <img {...(props as never)} />,
}));

describe('privacy policy', () => {
  it('renders its heading and the contact address', () => {
    render(<PrivacyPage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeInTheDocument();
    expect(
      screen
        .getAllByRole('link', { name: CONTACT_EMAIL })
        .every((a) => a.getAttribute('href')?.startsWith(`mailto:${CONTACT_EMAIL}`))
    ).toBe(true);
  });

  it('names every outside service that receives data', () => {
    render(<PrivacyPage />);
    for (const name of [
      'Supabase',
      'Vercel',
      'Anthropic',
      'Resend',
      'Open Library and Google Books',
      'Wikidata, Wikipedia, and TVmaze',
      'GitHub.',
    ]) {
      expect(screen.getByText(name, { selector: 'strong' })).toBeInTheDocument();
    }
  });

  it('shows the draft notice while the documents are unfinished', () => {
    render(<PrivacyPage />);
    const notice = screen.queryByRole('note');
    if (LEGAL_DRAFT) expect(notice).toHaveTextContent(/not yet in effect/i);
    else expect(notice).toBeNull();
  });
});

describe('terms of service', () => {
  it('renders its heading and links to the privacy policy', () => {
    render(<TermsPage />);
    expect(screen.getByRole('heading', { level: 1, name: 'Terms of service' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'privacy policy' })).toHaveAttribute(
      'href',
      '/privacy'
    );
  });
});

describe('legal links on entry screens', () => {
  it('puts Privacy and Terms in the sign-in frame footer', () => {
    render(
      <EntryFrame>
        <p>form</p>
      </EntryFrame>
    );
    const nav = screen.getByRole('navigation', { name: 'Legal' });
    expect(nav.querySelector('a[href="/privacy"]')).not.toBeNull();
    expect(nav.querySelector('a[href="/terms"]')).not.toBeNull();
  });
});
