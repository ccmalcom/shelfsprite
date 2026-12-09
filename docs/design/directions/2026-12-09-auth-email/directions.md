# Auth emails (Supabase invite and change-email templates), 2026-12-09

A new surface inside the approved Ink & Paper / Ember & Ivory world, so no direction round: the
world is inherited (warm charcoal ground, one ember action, Bricolage display over Inter body) and
the book-spine motif is shared with the link-preview card. Source: `docs/email-templates/`.

Round 1 review (fix) and what changed:

1. Outlook desktop: a fixed 560px MSO wrapper, `mso-padding-alt` on the button cell, and the shelf
   rebuilt from sized table cells, because empty divs collapse in Word's engine.
2. Change-email copy now reads correctly for both the old and the new address (secure email change
   sends the same template to both).
3. The uppercase, letter-spaced "What happens next" label became a plain sentence-case heading.
4. The wordmark is one raster lockup (`public/email/lockup.png`, 2x) so the Bricolage lettering
   survives Gmail and Outlook, which do not load web fonts; the alt text keeps the name.

Not taken here, reported to Chase instead: a `token_hash` link through `/auth/callback` (guards the
one-time link against corporate link scanners; needs callback code) and an inviter name in the
invite (needs `invited_by` in the invite call).

review: claude finish-reviewer
