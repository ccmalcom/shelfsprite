# Link-preview card and welcome refresh, 2026-12-09

No direction round: the link-preview card (`app/opengraph-image.png`, copied to
`app/twitter-image.png`) is a new surface inside the approved Ink & Paper / Ember & Ivory world
(`docs/design-concepts/home-library/implementation.md`) and mirrors the welcome hero. The repo has
no `DESIGN.md`.

Round 1 review did not pass. Fixes, all applied before merge: small type unreadable at Slack size
(spines laid flat so titles run at 27px and ratings at 22px, authors dropped), mono eyebrows
replaced with the site's eyebrow treatment, the hero's lead line restored to fill a dead band, and
the hero caption now names whose favorites they are. The card was re-checked at 400px wide.

The card is rendered from throwaway HTML (not kept) at 1200x630 with the site's fonts and tokens.
`og-card-1200.png` is the shipped image.

review: claude finish-reviewer
