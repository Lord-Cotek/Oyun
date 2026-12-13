# Product

<!-- impeccable:product-schema 1 -->

> Written from the repository (README, `docs/`, the landing page copy and the
> code) without a live interview. Facts below are what the codebase states;
> anything marked *inferred* is a reading of the code that the owner has not
> yet confirmed.

## Platform

web

(Also shipped inside a thin Capacitor shell for iOS and Android that loads the
live site, so the web UI is the native UI. See `mobile/README.md`.)

## Users

- **The expectant mother**, from conception through her child's first 24
  months. She opens Oyun on her own phone, often tired, often in a waiting
  room or late at night, to see where she is this week, check in on how she
  feels, write a letter to the baby, and ask Agbebi something.
- **Her husband or accountability partner**, who gets his own view of how to
  pray for, encourage and carry her this week.
- **Her circle** (family, friends): invited members who pray, react, send
  encouragements, reply to invitations and give from the registry. Guests can
  reach a shared post, invitation or registry without an account.
- **The COTEK admins** (`/admintc`): a small operations desk for people,
  concerns, flags, broadcasts and email delivery.

## Product Purpose

A Christian companion for the whole journey, with Scripture at the centre.
Each stage pairs what is unfolding physically with a verse, a short reflection
and one concrete thing to do. Success is a family that walks the journey
together, prays specifically, and keeps what happened.

## Positioning

The accountability layer: the mother is not the only user. Her partner and
circle each get a role-aware view of where she is right now, with named prayer,
encouragement and support days. Agbebi, the AI midwife (Yoruba: "the one who
receives the child"), is pastoral and Reformed, and never a doctor.

## Operating Context

- Phones first, including old ones: the browser floor is iOS/Safari 15.4,
  Chrome 109 and Firefox ESR (`docs/browsers.md`). Hospital waiting rooms,
  one bar of signal, one hand free.
- Installed as a PWA or the native shell; lands on `/journey` when signed in.
- Daily and weekly rhythms: a morning email/push, a weekly digest, daily
  family worship.

## Capabilities and Constraints

- Journey dashboard by week or month, weekly words, mood check-ins (charted),
  letters to the baby with replies, a firsts/milestone timeline with photos,
  a shared prayer wall, appointments with questions and outcomes, a family
  feed with reactions and comments, a registry, invitations with polls,
  worship and a Bible reading plan, a private journal, a lament space for loss,
  search, settings and data export.
- Next.js 14 App Router, Tailwind, Neon Postgres via Prisma, NextAuth
  credentials. Tokens live in `app/globals.css`; never theme in JS.
- About 47 shared files must stay identical with the sibling app Ìdílé
  (`shared-files.json`, `npm run drift`).
- Agbebi gives no medical advice; a keyword tripwire (`lib/crisis.ts`) shows a
  calm banner pointing to the care provider.

## Brand Commitments

- A COTEK product, sibling of Ìdílé (warm, but Oyun leads amber and rose;
  Ìdílé leads clay and olive).
- Design system "Evangelical clarity": purposeful, non-decorative craft;
  restraint is the point. Playfair Display for display and scripture, Literata
  for reading, DM Mono for labels and UI. One warm maternal amber accent.
- Dark editorial is the default theme; a warm linen light theme is equal.
- British English for our words; Scripture (World English Bible) quoted
  exactly as given (`docs/language.md`).

## Evidence on Hand

- Real Scripture text in `data/bible/web/`, stage content in `lib/journey.ts`,
  hymns and catechism in `lib/`.
- Brand marks in `brand-assets/` and `public/`.
- No testimonials, user counts or press exist in the repository; do not invent
  them.

## Product Principles

1. Scripture at the centre, honest about suffering, never prosperity teaching.
2. Together, not alone: every screen should make it easy for the circle to
   carry her.
3. Gentle under stress: calm language, nothing urgent unless it truly is,
   loss handled pastorally.
4. Works on the phone a family already owns, on a weak connection.
5. Kept and remembered: what happens on the journey is saved for the child.

## Accessibility & Inclusion

- WCAG AA contrast in both themes (measured values recorded in
  `app/globals.css`).
- 16px minimum on touch-device form fields to stop iOS zoom.
- *Inferred:* readers include tired, anxious or grieving parents, so motion
  should stay calm and `prefers-reduced-motion` must be honoured.
