import type { Metadata } from 'next';
import LegalDocument, { Contact, Fill, List, Section } from '@/components/LegalDocument';
import { DATA_LOCATION, DELETION_TIMEFRAME, MINIMUM_AGE, OPERATOR } from '@/lib/legal';

/**
 * The privacy policy for the hosted service at shelfsprite.app.
 *
 * Every statement here describes what the code in this repository does. When a change adds a
 * table, a third-party call, a log field or a browser storage key, update this page in the same
 * pull request. Decisions that belong to the operator live in lib/legal.ts as placeholders.
 */
export const metadata: Metadata = {
  title: 'Privacy policy · ShelfSprite',
  description: 'What ShelfSprite collects, where it goes, and how to delete it.',
  alternates: { canonical: '/privacy' },
};

export default function PrivacyPage() {
  return (
    <LegalDocument
      title="Privacy policy"
      intro={
        <>
          <p>
            ShelfSprite is a book recommendation app run by <Fill value={OPERATOR} />{' '}
            (&ldquo;I&rdquo; in this policy). This page explains what the hosted service at
            shelfsprite.app collects, why, which outside services receive it, and how you can get a
            copy or have it deleted. It covers the hosted service only. If you run your own copy of
            the open source code, you are responsible for your own instance.
          </p>
          <p>
            In short: ShelfSprite keeps your reading data so it can build your profile and recommend
            books. It sends that data to Anthropic, using the API key saved to your account, because
            that is how the AI features work. It does not sell your data, show ads, or share your
            library with other users.
          </p>
        </>
      }
    >
      <Section title="What ShelfSprite collects">
        <p>
          <strong className="text-text">Your account.</strong> Your email address, the password you
          choose, and an optional display name. Sign-in is handled by Supabase, which stores the
          password in hashed form; I never see it. ShelfSprite also keeps a record of your invite:
          your email address, when you were invited, and whether the invite is still active. When
          you set your password, Supabase also records that you agreed to the terms and this policy,
          and when.
        </p>
        <p>
          <strong className="text-text">Invite requests.</strong> If you ask for an invite on the
          home page, ShelfSprite stores your email address, when you asked, and whether the request
          was approved. To slow down repeated or automated submissions, it also records your IP
          address with a count of recent requests. That record is not tied to an account and is not
          removed on a set schedule.
        </p>
        <p>
          <strong className="text-text">Your reading data.</strong> Whatever you put into
          ShelfSprite: books and the shelves they are on, ratings, reviews, dates read, and the
          columns of any CSV you import (from Goodreads, The StoryGraph, a ShelfSprite backup, or a
          file you map yourself). It also stores what ShelfSprite builds from that data: catalog
          matches, your taste profile and its traits, your notes and standing instructions, reading
          goals, recommendations, and how you responded to them, including the reasons you give for
          skipping a book.
        </p>
        <p>
          <strong className="text-text">Films and shows.</strong> If you turn on ScreenSprite and
          import a Letterboxd export, the same kinds of data for films and shows: titles, ratings,
          reviews, watch status, and favorites.
        </p>
        <p>
          <strong className="text-text">Your Anthropic API key.</strong> The key you add in Setup or
          Settings is encrypted (AES-256-GCM) before it is stored, is decrypted only on the server
          when a request needs it, and is never sent back to your browser.
        </p>
        <p>
          <strong className="text-text">AI usage records.</strong> For each AI request, the model
          used, the feature that made the request, the number of tokens, and the estimated cost.
          These records do not include the content of the request. They power the monthly spending
          total in Settings.
        </p>
        <p>
          <strong className="text-text">Feedback.</strong> When you send feedback from inside the
          app, ShelfSprite stores what you wrote, the category you picked, the page you were on, and
          the app version.
        </p>
        <p>
          <strong className="text-text">Activity log.</strong> ShelfSprite records which actions
          each account takes and when (for example, importing a file, asking for recommendations, or
          changing a setting), plus a note roughly every half hour that you had the app open, so I
          can see how the app is used and troubleshoot problems. The log names the action only. It
          does not include book titles, ratings, or the text of your reviews and notes.
        </p>
        <p>
          <strong className="text-text">Technical logs.</strong> Each request to ShelfSprite writes
          a log line with the page or feature requested, whether it succeeded, how long it took, and
          your account ID. When something fails, the log also holds the technical details of the
          error. The hosting provider, Vercel, keeps standard request logs, which include IP
          addresses and browser details, and Supabase keeps sign-in logs, which include IP
          addresses.
        </p>
        <p>
          <strong className="text-text">Analytics.</strong> The site uses Vercel Web Analytics to
          count page views. It reports which pages were visited, the referring site, and general
          browser, device, and country information.
        </p>
      </Section>

      <Section title="What is stored in your browser">
        <List>
          <li>Sign-in cookies set by Supabase, which keep you signed in.</li>
          <li>
            Small preferences in your browser&apos;s local and session storage, such as how you
            sorted a shelf and whether a feedback prompt has already been shown or dismissed.
          </li>
          <li>
            A service worker, which lets ShelfSprite be installed as an app. It is set up when you
            visit the site and caches the app&apos;s own code and an offline page. It does not cache
            your library or any of your data.
          </li>
        </List>
        <p>ShelfSprite does not use advertising or cross-site tracking cookies.</p>
      </Section>

      <Section title="How your data is used">
        <p>
          Your data is used to run ShelfSprite for you: to match your books to catalog records,
          build your taste profile, recommend books, show your spending, and send the emails you
          need to sign in. I also use feedback, usage records, the activity log, and technical logs
          to fix problems and decide what to improve.
        </p>
        <p>
          I do not sell your data, use it for advertising, or show your library, profile, or reviews
          to other users.
        </p>
        <p>
          As the operator, I can see an admin view that lists each account&apos;s email address,
          when it last signed in, how far it got through setup, counts such as books, ratings, and
          reviews, its estimated AI cost, and the activity log described above.
        </p>
      </Section>

      <Section title="Services that receive your data">
        <p>ShelfSprite relies on these outside services. Each receives only what it needs.</p>
        <List>
          <li>
            <strong className="text-text">Supabase</strong> stores your account, handles sign-in,
            and hosts the database that holds everything listed above.
          </li>
          <li>
            <strong className="text-text">Vercel</strong> hosts the app, runs its server code, keeps
            request logs, and provides page view analytics.
          </li>
          <li>
            <strong className="text-text">Anthropic</strong> runs the AI features. Requests sent to
            Anthropic contain your books, ratings, reviews, films and shows if you use ScreenSprite,
            taste profile, standing instructions, and the requests you type, because that is what
            the profile, recommendations, and explanations are built from. These requests are made
            with the API key saved to your account, so when that is your own key they are handled
            under your account with Anthropic and its terms and privacy policy.
          </li>
          <li>
            <strong className="text-text">Resend</strong> delivers ShelfSprite&apos;s email:
            invitations and confirmations when you change your email address. It also receives mail
            sent to the contact address below.
          </li>
          <li>
            <strong className="text-text">Open Library and Google Books</strong> receive book
            titles, authors, and ISBNs so ShelfSprite can match your books to catalog records and
            find candidates to recommend. These lookups are made from ShelfSprite&apos;s server and
            do not include your name, email, or ratings. Book covers, however, load straight from
            Open Library and Google Books into your browser, so those sites see your browser&apos;s
            request, including your IP address.
          </li>
          <li>
            <strong className="text-text">Wikidata, Wikipedia, and TVmaze</strong> receive film and
            show titles, in the same way, if you use ScreenSprite. Posters for films and shows load
            straight from Wikimedia and TVmaze, so those sites see your browser&apos;s request.
          </li>
          <li>
            <strong className="text-text">GitHub.</strong> ShelfSprite&apos;s source code and issue
            tracker are public on GitHub. I may copy the text of feedback you send into a public
            issue so the fix can be tracked. When I do, I leave out your email address and anything
            else that identifies you.
          </li>
        </List>
        <p>
          Books on your to-read shelf link to Bookshop.org, Amazon, and WorldCat. Those sites see
          your visit only if you follow a link. If a Bookshop.org link earns an affiliate
          commission, the page that shows it says so.
        </p>
        <p>
          I will also disclose data if the law requires it, or if it is needed to protect
          ShelfSprite, its users, or the public from harm.
        </p>
      </Section>

      <Section title="How your data is protected">
        <p>
          Your library, profile, and everything else you add in the app are tied to your account,
          and the server checks that on every request, so one account cannot read another&apos;s
          library. The database blocks direct access from outside the app, your API key is encrypted
          at rest, and the site is served only over HTTPS. No system is perfectly secure, so if you
          find a security problem, please report it privately to <Contact />.
        </p>
      </Section>

      <Section title="Getting a copy of your data">
        <p>
          Settings has a backup download as CSV, which ShelfSprite can import again, or as JSON. The
          JSON file holds your books with their ratings and reviews, your &ldquo;more like
          this&rdquo; and &ldquo;less like this&rdquo; choices, and, if you use ScreenSprite, your
          films and shows with their recommendations. It does not include your taste profile, reader
          type, book recommendations, goals, or standing instructions.
        </p>
      </Section>

      <Section title="Deleting your data">
        <p>
          <strong className="text-text">In the app.</strong> Settings &rsaquo; Danger zone &rsaquo;
          Delete account data permanently removes your books, films and shows, taste profile,
          recommendations, goals, standing instructions, AI usage records, activity log, and your
          saved API key. Narrower options there clear only your profile, or your books or your films
          and shows. Clearing books or films and shows also clears your taste profile and your
          recommendations, because they were built from that library.
        </p>
        <p>
          That button does not close your sign-in account. Your email address and sign-in record
          stay with Supabase, and your invite record and any feedback you sent stay with
          ShelfSprite, until you ask me to remove them.
        </p>
        <p>
          <strong className="text-text">By request.</strong> To have your account closed and
          everything removed, including your sign-in record, invite record, feedback, activity log,
          and any invite request, email <Contact /> from the address on your account. I will
          complete the request <Fill value={DELETION_TIMEFRAME} /> and confirm by email.
        </p>
        <p>You can also email me to correct something I hold about you, or to ask what I hold.</p>
      </Section>

      <Section title="How long data is kept">
        <List>
          <li>
            Your account and reading data are kept until you delete them or ask me to close your
            account.
          </li>
          <li>
            Invite requests are kept until I remove them. Email me if you would like yours removed.
          </li>
          <li>
            IP address records used to limit invite requests are not removed on a set schedule.
          </li>
          <li>
            ShelfSprite does not make its own backups. The database provider may keep short-term
            backups under its own terms, so deleted data can remain there for a short time before it
            is gone for good.
          </li>
          <li>
            Vercel and Supabase keep their logs for a limited period set by their own plan limits.
          </li>
        </List>
      </Section>

      <Section title="Where your data is stored">
        <p>
          ShelfSprite&apos;s database and servers are located in <Fill value={DATA_LOCATION} />. The
          services listed above may process data in other countries under their own terms.
        </p>
      </Section>

      <Section title="Age requirement">
        <p>
          ShelfSprite is not meant for anyone under <Fill value={MINIMUM_AGE} />. If you believe a
          younger person has an account, email <Contact /> and I will delete it.
        </p>
      </Section>

      <Section title="Changes to this policy">
        <p>
          If ShelfSprite starts collecting something new or sharing data with another service, I
          will update this page and its effective date. For significant changes, I will also email
          account holders before the change takes effect.
        </p>
      </Section>

      <Section title="Contact">
        <p>
          Questions, requests, or concerns about your data: <Contact />.
        </p>
      </Section>
    </LegalDocument>
  );
}
