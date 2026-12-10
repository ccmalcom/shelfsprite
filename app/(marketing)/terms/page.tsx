import type { Metadata } from 'next';
import LegalDocument, { Contact, Fill, List, Section } from '@/components/LegalDocument';
import { GOVERNING_LAW, MINIMUM_AGE, OPERATOR } from '@/lib/legal';

/**
 * The terms of service for the hosted service at shelfsprite.app. The AGPL license covers the
 * source code; these terms cover use of the hosted instance. Operator decisions live in
 * lib/legal.ts as placeholders.
 */
export const metadata: Metadata = {
  title: 'Terms of service · ShelfSprite',
  description: 'The terms for using the hosted ShelfSprite beta.',
  alternates: { canonical: '/terms' },
};

export default function TermsPage() {
  return (
    <LegalDocument
      title="Terms of service"
      intro={
        <p>
          These terms cover your use of ShelfSprite at shelfsprite.app, which is run by{' '}
          <Fill value={OPERATOR} /> (&ldquo;I&rdquo; in these terms). By using ShelfSprite, you
          agree to them. The{' '}
          <a href="/privacy" className="text-accent underline underline-offset-4">
            privacy policy
          </a>{' '}
          explains what happens to your data and is part of these terms.
        </p>
      }
    >
      <Section title="A beta, offered as is">
        <p>
          ShelfSprite is an invite-only beta run as a personal project. Features will change, some
          will break, and the service may be paused or shut down. I will try to give account holders
          notice before shutting it down, so you have time to download your data.
        </p>
      </Section>

      <Section title="Your account">
        <List>
          <li>
            You must be at least <Fill value={MINIMUM_AGE} /> years old to use ShelfSprite.
          </li>
          <li>Accounts are by invitation, and each account is for one person.</li>
          <li>
            Keep your password to yourself. You are responsible for what happens under your account.
          </li>
        </List>
      </Section>

      <Section title="Your Anthropic API key and its costs">
        <p>
          ShelfSprite&apos;s AI features run on the Anthropic API key saved to your account, which
          you provide. Anthropic bills you directly for that use, and you are responsible for those
          charges and for following Anthropic&apos;s own terms. The spending total in Settings is an
          estimate to help you keep track; your Anthropic account is the authoritative record. You
          can set a spending limit with Anthropic, and you can remove your key from ShelfSprite at
          any time.
        </p>
      </Section>

      <Section title="Your content">
        <p>
          The books, ratings, reviews, notes, and files you add are yours. You give me permission to
          store and process them only as needed to run ShelfSprite for you, including sending them
          to the services listed in the privacy policy. That permission ends when you delete the
          content or your account, apart from any short-term backups the database provider keeps.
          Only add content you have the right to use.
        </p>
      </Section>

      <Section title="Acceptable use">
        <p>Please do not:</p>
        <List>
          <li>use ShelfSprite for anything illegal, or to harass or harm anyone;</li>
          <li>
            try to reach another person&apos;s account or data, or get around sign-in, rate limits,
            or other protections;
          </li>
          <li>
            probe for security weaknesses beyond what is needed to report one; send reports
            privately to <Contact />;
          </li>
          <li>
            scrape the site, or send automated traffic other than through the app itself in a way
            that puts a heavy load on it;
          </li>
          <li>share your account or resell access to ShelfSprite.</li>
        </List>
        <p>
          I may suspend or close an account that breaks these rules, and I will tell you why by
          email.
        </p>
      </Section>

      <Section title="Recommendations and catalog data">
        <p>
          Profiles, recommendations, and explanations are written by an AI model and can be wrong.
          Book and film details come from Open Library, Google Books, Wikidata, Wikipedia, and
          TVmaze, and can also be wrong or incomplete. Treat what ShelfSprite tells you as
          suggestions, not facts.
        </p>
      </Section>

      <Section title="Links to other sites">
        <p>
          ShelfSprite links to other sites, such as Bookshop.org, Amazon, and WorldCat. I do not
          control those sites, and what you do there is between you and them. ShelfSprite is not
          affiliated with, endorsed by, or sponsored by Goodreads, Amazon, or The StoryGraph.
        </p>
      </Section>

      <Section title="The source code">
        <p>
          ShelfSprite&apos;s source code is published under the GNU Affero General Public License,
          version 3 only. That license governs what you may do with the code. These terms govern
          your use of the hosted service at shelfsprite.app.
        </p>
      </Section>

      <Section title="Ending your use">
        <p>
          You can stop using ShelfSprite at any time. Settings lets you download your data and
          delete it, and the privacy policy explains how to have your account closed completely. If
          I suspend your account or shut the service down, these terms stop applying except for the
          sections on disclaimers, liability, and governing law.
        </p>
      </Section>

      <Section title="No warranty">
        <p>
          ShelfSprite is provided &ldquo;as is&rdquo; and &ldquo;as available,&rdquo; without
          warranties of any kind, whether express or implied, including warranties of
          merchantability, fitness for a particular purpose, and non-infringement. I do not promise
          that it will be available, accurate, or free of errors, or that your data will never be
          lost. Keep your own backups.
        </p>
      </Section>

      <Section title="Limitation of liability">
        <p>
          To the fullest extent the law allows, I am not liable for indirect, incidental, special,
          consequential, or punitive damages, or for lost data, lost profits, or charges on your
          Anthropic account, arising from your use of ShelfSprite. My total liability for any claim
          about ShelfSprite is limited to the amount you paid me for it in the twelve months before
          the claim. During the beta, ShelfSprite is free, so that amount is zero. Some places do
          not allow these limits, so they may not all apply to you.
        </p>
      </Section>

      <Section title="Governing law">
        <p>
          These terms are governed by the laws of <Fill value={GOVERNING_LAW} />, without regard to
          its conflict of laws rules.
        </p>
      </Section>

      <Section title="Changes to these terms">
        <p>
          I may update these terms as ShelfSprite changes. I will post the new version here with a
          new effective date, and email account holders about significant changes before they take
          effect. If you keep using ShelfSprite after that, the new terms apply.
        </p>
      </Section>

      <Section title="Contact">
        <p>
          Questions about these terms: <Contact />.
        </p>
      </Section>
    </LegalDocument>
  );
}
