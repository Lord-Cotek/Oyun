---
name: Oyun
description: A Christian companion from conception to two years, for a mother and her circle.
colors:
  night-ground: "#14110d"
  night-surface: "#221d17"
  night-hairline: "#40372c"
  night-ink: "#ece8de"
  night-muted: "#a0968a"
  lamp-amber: "#efb35c"
  lamp-amber-lit: "#f6c479"
  on-amber: "#0b0e14"
  linen-ground: "#efeae0"
  linen-surface: "#fbf8f2"
  linen-hairline: "#d5ccbd"
  linen-ink: "#24201a"
  linen-muted: "#675f52"
  deep-amber: "#82490c"
  deep-amber-pressed: "#683b09"
  rose-night: "#e79b95"
  rose-linen: "#8f3f3b"
  positive-night: "#74c088"
  positive-linen: "#33683f"
  negative-night: "#e07d74"
  negative-linen: "#b23b32"
  band-honey: "#8a5e18"
  band-rose: "#a0544c"
typography:
  display:
    fontFamily: "Playfair Display, Georgia, serif"
    fontWeight: 500
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Literata, Georgia, serif"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.7
  eyebrow:
    fontFamily: "Literata, Georgia, serif"
    fontSize: "0.9rem"
    lineHeight: 1.35
  label:
    fontFamily: "DM Mono, ui-monospace, monospace"
    fontSize: "0.875rem"
    letterSpacing: "0.025em"
rounded:
  md: "6px"
  lg: "8px"
  xl: "12px"
  2xl: "16px"
  full: "9999px"
spacing:
  tap: "44px"
  card: "24px"
components:
  button-primary:
    backgroundColor: "{colors.lamp-amber}"
    textColor: "{colors.on-amber}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    padding: "10px 20px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.lamp-amber-lit}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.night-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    padding: "10px 20px"
    height: "44px"
  card:
    backgroundColor: "{colors.night-surface}"
    rounded: "{rounded.xl}"
    padding: "{spacing.card}"
---

# Design System: Oyun

## Overview

**Creative North Star: "A lamp on the nightstand"**

Oyun is opened late, in waiting rooms and in the first grey hours with a
newborn. The dark theme is a warm room with one lamp on: a near-black brown
ground, surfaces one honest step lighter, and a single amber light that marks
what can be touched. The light theme is the same room by day, warm linen with
deep amber.

Restraint is the point ("Evangelical clarity"). Scripture is set like a book,
not a feed. Colour carries meaning, not decoration: amber for what you can act
on, rose for care and tenderness, green and red for status only. Depth comes
from a real tonal step and a hairline, never painted gloss.

Rejected on purpose (recorded in `app/globals.css`): grain overlays and fixed
radial washes (they cost a full re-blend on every scroll frame on phones),
gradient gloss on buttons, accent-coloured eyebrows, monospace for paragraphs.

**Key Characteristics:**
- One accent that means "you can tap this".
- Serif for reading and display, mono only for labels, dates and figures.
- Frosted header and tab bar over scrolling content; everything else solid.
- Warm, measured contrast in both themes (AA for body text).

## Colors

A warm brown-black night and a warm linen day, lit by one amber, with rose for
care.

### Primary
- **Lamp Amber** (#efb35c night, Deep Amber #82490c day): links, primary
  buttons, focus rings, the active tab. Nothing else.

### Secondary
- **Care Rose** (#e79b95 night, #8f3f3b day): mood, care states, the mother's
  own moments.

### Neutral
- **Night Ground / Linen Ground** (#14110d / #efeae0): the page.
- **Night Surface / Linen Surface** (#221d17 / #fbf8f2): cards and panels.
- **Hairline** (#40372c / #d5ccbd): borders.
- **Ink** (#ece8de / #24201a) and **Muted** (#a0968a / #675f52): text.

### Named Rules
**The One Lamp Rule.** The accent belongs to things a person can act on.
Section markers, headings and decoration stay quiet.

**The Token Rule.** Colours live in `app/globals.css` as CSS variables and
reach components through Tailwind names (`bg-surface`, `text-muted`,
`border-accent/40`). Never write a hex value in a component. The only fixed
hues are the measured bands (`.band-1`, `.band-2`) and fills (`.fill-1` to
`.fill-4`), which carry cream text in both themes.

## Typography

**Display:** Playfair Display, for headings and Scripture references.
**Body:** Literata, the page default, for anything read at paragraph length
(`.prose-serif`, `.prose-serif-sm`, `.prose-serif-xs`).
**Label:** DM Mono (`font-mono`), for buttons, dates, counts, timestamps and
figures that line up.

### Hierarchy
- **Display** (500, Playfair, -0.01em): page titles and Scripture.
- **Body** (400, 17px to 18px, 1.7): reflections, letters, prayers.
- **Eyebrow** (Literata italic, 0.9rem, muted): a quiet section marker.
- **Label** (DM Mono, 14px, slight tracking): controls and data.

Nothing a person must read is set below 12px. Form fields are 16px on touch
devices so iOS never zooms.

## Layout

A single reading column (`max-w-prose`, 42rem) for content, inside a shell of
`max-w-shell` (72rem). Phones get a bottom tab bar (`.tabbar-pad` reserves its
height plus the safe area); from 1024px the top navigation takes over. Spacing
follows Tailwind's 4px scale, with 24px card padding.

## Elevation & Depth

Flat surfaces separated by a real tonal step (surface against page about
1.2:1) and a hairline, plus a soft ambient shadow.

**Shadow Vocabulary**
- `--shadow-1`: resting cards and the primary button.
- `--shadow-2`: raised panels, menus, the frosted shell.
- `--lift`: coloured fills that sit above the page.

## Shapes

Gentle rounding: 8px (`rounded-lg`) for controls, 12px (`rounded-xl`) for
cards, 16px (`rounded-2xl`) for hero panels, full for pills and avatars.

## Components

**Buttons** (`components/ui/Button.tsx`): DM Mono label, at least 44px tall,
8px radius. Primary is solid amber with dark text; ghost is a hairline outline
that turns amber on hover. Press feedback lives in `Pressable` only.

**Cards** (`components/ui/Card.tsx`): `surface-premium`, 12px radius, hairline
border, 24px padding.

**Eyebrow** (`components/ui/Eyebrow.tsx`): italic Literata in muted ink.

**Verse** (`components/ui/Verse.tsx`): Scripture in Playfair with its
reference; the World English Bible text is quoted exactly.

**Navigation**: frosted `SiteHeader` and `TabBar` (`.glass`), with
`-webkit-backdrop-filter` and an `rgba()` fallback before `color-mix()`.

## Do's and Don'ts

### Do:
- **Do** use the Tailwind colour names backed by tokens for every colour.
- **Do** keep tap targets at least 44px (`min-h-11`). A small text link or
  button set in DM Mono gets `.tap`, which gives it a 36px hit area without
  moving the line it sits on.
- **Do** give every field a visible label or an `aria-label`; a placeholder is
  not a label.
- **Do** give each page one `h1`, even if only for screen readers (`sr-only`).
- **Do** keep motion calm, and give `prefers-reduced-motion` a still version.
- **Do** write British English in our words and leave Scripture untouched.

### Don't:
- **Don't** colour eyebrows, headings or decoration with the accent.
- **Don't** set paragraphs in DM Mono.
- **Don't** add grain, fixed washes or blend modes over the page.
- **Don't** change a file listed in `shared-files.json` without making the
  same change in Ìdílé.

## Deliberate patterns the checker flags

Impeccable's detector reports these on every scan. They are choices, not drift,
and the brief wins over the rule:

- **Kicker above heading**: the mono eyebrow over each page title is the app's
  way of saying where you are. Keep it to one eyebrow per hero.
- **Cream palette**: the light theme is warm linen on purpose (see Colors).
- **Em dashes**: our copy uses them. Leave Scripture and long-form help text
  as written.
