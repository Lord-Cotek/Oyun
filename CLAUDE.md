# Working on Oyun

- Before you change how a screen looks, use the `/impeccable` skill
  (`.claude/skills/impeccable`). Read `PRODUCT.md` and `DESIGN.md` first:
  they hold who Oyun is for, the tokens and the rules a screen must keep.
- About 90 files are shared with Ìdílé (`shared-files.json`). A change to one
  of them needs the same change there; `npm run drift` shows the gap.
- Never edit `prisma/schema.prisma` casually: the Vercel build runs
  `prisma db push` against production.
- British English for our words; Scripture (WEB) stays as written
  (`docs/language.md`). Browser floor is in `docs/browsers.md`.
