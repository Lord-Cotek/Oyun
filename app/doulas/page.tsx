import type { Metadata } from "next";
import Link from "next/link";
import { OyunMark } from "@/components/ui/OyunMark";
import { ThemeToggle } from "@/components/ThemeToggle";

export const metadata: Metadata = {
  title: "Oyun for doulas",
  description:
    "Support the families you work with in one place: send lessons, videos and classes, message them, and see what each mother chooses to share — her birth preferences, appointments and more.",
  alternates: { canonical: "/doulas" },
};

const DO = [
  "Invite each family by email, or give them your code",
  "Send lessons — articles, videos, links, handouts and checklists — to the mother, her partner, or both",
  "Build courses once and reuse them; each lesson can arrive at the right week of each family's pregnancy",
  "Run classes, with RSVPs and reminders",
  "Message each family, and keep notes from your visits after the birth",
];

const SEES = [
  "Her birth preferences and hospital bag",
  "Her appointments and scans, with what came of them",
  "Her health report — readings, medicines, tests",
  "Her contractions as she times them, on the day, with a note when she starts",
  "A mood-check result, one at a time, only when she chooses",
];

const NEVER = [
  "Her letters, journal, posts or prayers",
  "Her family and friends, or anything they write",
  "Anything she has not ticked, or anything after she stops",
];

/**
 * The page a doula reads before deciding to use Oyun with her families.
 * Plain about what she can do, what she sees only with consent, and what
 * she never sees. See lib/doula.ts.
 */
export default function ForDoulas() {
  return (
    <main className="mx-auto max-w-shell px-6 pb-20">
      <ThemeToggle className="fixed right-5 top-5 z-30" />
      <section className="py-14">
        <Link href="/" className="mb-10 inline-flex items-center gap-3">
          <OyunMark size={44} className="text-ink" />
          <span className="font-serif text-xl text-ink">Oyun</span>
        </Link>
        <p className="eyebrow text-accent">For doulas</p>
        <h1 className="mt-3 max-w-3xl font-serif text-4xl leading-[1.1] text-ink md:text-5xl">
          Walk with every family you support, in one place.
        </h1>
        <p className="mt-5 max-w-prose prose-serif-sm text-muted">
          Oyun is a free companion for pregnancy and a baby&rsquo;s first two years. As a doula you get a room of your own:
          your families, the lessons and classes you teach them, and whatever each mother chooses to share with you.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/doula/join" className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-mono text-sm font-medium text-on-accent hover:bg-accent-deep">
            Create a doula account
          </Link>
          <Link href="/sign-in?callbackUrl=/doula" className="inline-flex min-h-11 items-center rounded-lg border border-border px-5 font-mono text-sm text-ink hover:border-accent">
            Sign in
          </Link>
        </div>
        <p className="mt-4 max-w-prose prose-serif-xs text-muted">
          Already use Oyun — for your own pregnancy, or in a friend&rsquo;s circle? Sign in and add a doula account in
          Settings. It is kept apart from everything of your own.
        </p>
      </section>

      <section className="grid gap-10 border-t border-border py-14 md:grid-cols-2">
        <div>
          <h2 className="font-serif text-2xl text-ink">What you can do</h2>
          <ul className="mt-4 space-y-2">
            {DO.map((s) => (
              <li key={s} className="flex gap-2.5 prose-serif-xs text-ink/90">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
                {s}
              </li>
            ))}
          </ul>
          <h2 className="mt-8 font-serif text-2xl text-ink">What you see, only if she chooses</h2>
          <ul className="mt-4 space-y-2">
            {SEES.map((s) => (
              <li key={s} className="flex gap-2.5 prose-serif-xs text-ink/90">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-positive" aria-hidden />
                {s}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="font-serif text-2xl text-ink">What you never see</h2>
          <ul className="mt-4 space-y-2">
            {NEVER.map((s) => (
              <li key={s} className="flex gap-2.5 prose-serif-xs text-muted">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-border" aria-hidden />
                {s}
              </li>
            ))}
          </ul>
          <h2 className="mt-8 font-serif text-2xl text-ink">Good to know</h2>
          <p className="mt-3 prose-serif-xs text-muted">
            The mother decides, item by item, what you see and whether her partner joins in, and she can change it or stop
            at any time. Each time you open her records she can see it.
          </p>
          <p className="mt-3 prose-serif-xs text-muted">
            What you write is shown as you wrote it. Families choose how Oyun speaks to them — with Christian faith or
            without religious content — and you can mark a lesson as including faith content, so a family who chose
            without sees it folded away and labelled rather than by surprise.
          </p>
          <p className="mt-3 prose-serif-xs text-muted">
            Oyun is not a monitoring service, and a doula is not a doctor: families are always shown where to turn for
            anything urgent.
          </p>
        </div>
      </section>
    </main>
  );
}
