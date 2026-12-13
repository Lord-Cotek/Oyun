import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { doulaOf } from "@/lib/doula";
import { classWhen, placesLeft } from "@/lib/doula-courses";
import { ClassForm } from "@/components/doula/ClassForms";

export const metadata: Metadata = { title: "Classes" };
export const dynamic = "force-dynamic";

/** Her classes: coming up, then before. */
export default async function DoulaClasses() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/doula/classes");
  const doula = await doulaOf(session.user.id);
  if (!doula) redirect("/doula/join");
  const [classes, me] = await Promise.all([
    prisma.doulaClass.findMany({
      where: { doulaId: doula.id },
      orderBy: { startsAt: "desc" },
      take: 200,
      select: { id: true, title: true, startsAt: true, capacity: true, cancelledAt: true, seats: { where: { link: { endedAt: null } }, select: { answer: true, people: true } } },
    }),
    prisma.user.findUnique({ where: { id: session.user.id }, select: { timeZone: true } }),
  ]);
  const tz = me?.timeZone || "UTC";
  const now = Date.now();
  const coming = classes.filter((c) => c.startsAt.getTime() >= now - 3 * 3_600_000).reverse();
  const before = classes.filter((c) => c.startsAt.getTime() < now - 3 * 3_600_000);
  const Row = ({ c }: { c: (typeof classes)[number] }) => {
    const going = c.seats.filter((s) => s.answer === "YES").reduce((n, s) => n + s.people, 0);
    const left = placesLeft(c.capacity, c.seats);
    return (
      <li>
        <Link href={`/doula/classes/${c.id}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-xl border border-border bg-surface px-4 py-3 hover:border-accent">
          <span className="min-w-0">
            <span className={`block font-serif text-lg text-ink ${c.cancelledAt ? "line-through opacity-60" : ""}`}>{c.title}</span>
            <span className="block font-mono text-[0.6875rem] uppercase tracking-widest text-muted">{classWhen(c.startsAt, tz)}</span>
          </span>
          <span className="font-mono text-xs text-muted">
            {c.cancelledAt ? "Cancelled" : `${going} going · ${c.seats.length} invited${left != null ? ` · ${left} left` : ""}`}
          </span>
        </Link>
      </li>
    );
  };
  return (
    <main className="mx-auto max-w-4xl px-4 pb-16 pt-6 sm:px-6">
      <p className="eyebrow text-accent">Your classes</p>
      <h1 className="mt-1 font-serif text-3xl text-ink">Classes</h1>
      <p className="mt-2 max-w-prose prose-serif-sm text-muted">
        In person or online. Invite the families you choose; each answers for itself, and is reminded the day before.
      </p>
      {coming.length > 0 ? <ul className="mt-6 space-y-2">{coming.map((c) => <Row key={c.id} c={c} />)}</ul> : <p className="mt-6 prose-serif-sm text-muted">Nothing coming up.</p>}
      <details className="mt-8 rounded-2xl border border-border bg-surface p-5" open={classes.length === 0}>
        <summary className="cursor-pointer font-serif text-xl text-ink">New class</summary>
        <div className="mt-4">
          <ClassForm tz={me?.timeZone ?? null} />
        </div>
      </details>
      {before.length > 0 && (
        <details className="mt-8">
          <summary className="cursor-pointer font-mono text-xs uppercase tracking-widest text-muted">Before ({before.length})</summary>
          <ul className="mt-3 space-y-2 opacity-80">{before.map((c) => <Row key={c.id} c={c} />)}</ul>
        </details>
      )}
    </main>
  );
}
