import { LEGAL_LINKS } from '@/lib/legal';

/**
 * The Privacy and Terms links, shared by the marketing footer, the sign-in frame and Settings so
 * every entry point points at the same two pages. Plain anchors: the documents live in the
 * (marketing) route group and are public, so they need no client-side navigation.
 */
export default function LegalLinks({ className = '' }: { className?: string }) {
  return (
    <nav aria-label="Legal" className={['flex gap-4', className].join(' ')}>
      {LEGAL_LINKS.map((link) => (
        <a key={link.href} href={link.href} className="hover:text-text">
          {link.label}
        </a>
      ))}
    </nav>
  );
}
