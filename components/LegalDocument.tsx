import BrandLogo from '@/components/BrandLogo';
import LegalLinks from '@/components/LegalLinks';
import { CONTACT_EMAIL, EFFECTIVE_DATE, LEGAL_DRAFT } from '@/lib/legal';

/**
 * Shared frame for /privacy and /terms: the brand header, the draft notice while LEGAL_DRAFT is
 * on, the document itself, and a footer with links to both documents.
 *
 * The pages sit in the (marketing) route group, so they render without any signed-in chrome and
 * are reachable while signed out (utils/supabase/middleware.ts lists them as public). Never write
 * `text-base` here: `base` is a registered color token, not a font size (see the welcome page).
 */
export default function LegalDocument({
  title,
  intro,
  children,
}: {
  title: string;
  intro: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <>
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-5 border-b border-border px-5 py-5 sm:px-8">
        <a href="/welcome" aria-label="ShelfSprite home" className="inline-block rounded-sm">
          <BrandLogo priority sizes="180px" className="h-auto w-36 sm:w-44" />
        </a>
        <a
          href="/login"
          className="rounded-lg border border-border-strong px-4 py-2 text-sm text-text hover:bg-surface"
        >
          Sign in
        </a>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
        {LEGAL_DRAFT && (
          <p
            role="note"
            className="mb-8 rounded-lg border border-warning/50 bg-warning-quiet px-4 py-3 text-sm leading-relaxed text-text"
          >
            This is a draft and is not yet in effect. Highlighted passages are still to be filled
            in.
          </p>
        )}
        <p className="eyebrow mb-3">
          Effective <Fill value={EFFECTIVE_DATE} />
        </p>
        <h1 className="mb-6 font-display text-4xl font-bold tracking-tight text-text">{title}</h1>
        <div className="space-y-4 text-[15px] leading-relaxed text-muted">
          <div className="space-y-4">{intro}</div>
          {children}
        </div>
      </main>
      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-3xl flex-wrap justify-between gap-4 px-5 py-8 text-xs text-muted sm:px-8">
          <p>
            Questions? Write to{' '}
            <a href={`mailto:${CONTACT_EMAIL}`} className="text-accent">
              {CONTACT_EMAIL}
            </a>
            .
          </p>
          <LegalLinks />
        </div>
      </footer>
    </>
  );
}

/** A section of a legal document: an h2 and its paragraphs or list. */
export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 pt-6">
      <h2 className="font-display text-xl font-semibold text-text">{title}</h2>
      {children}
    </section>
  );
}

/** A bulleted list styled for the documents. */
export function List({ children }: { children: React.ReactNode }) {
  return <ul className="list-disc space-y-2 pl-5 marker:text-faint">{children}</ul>;
}

/**
 * A value from lib/legal.ts. Placeholders (`[TO FILL IN: …]`) render highlighted so an unfinished
 * draft is impossible to miss on the page; filled-in values render as plain text.
 */
export function Fill({ value }: { value: string }) {
  if (!value.startsWith('[TO FILL IN')) return <>{value}</>;
  return <mark className="rounded bg-warning-quiet px-1 text-text">{value}</mark>;
}

/** The contact address as a mail link. */
export function Contact() {
  return (
    <a href={`mailto:${CONTACT_EMAIL}`} className="text-accent underline underline-offset-4">
      {CONTACT_EMAIL}
    </a>
  );
}
