import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { doulaOf } from "@/lib/doula";
import { NewCourse } from "@/components/doula/CourseForms";

export const metadata: Metadata = { title: "Courses" };
export const dynamic = "force-dynamic";

/** Her courses: lessons in order, reaching each family at the right week. */
export default async function DoulaCourses() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/doula/courses");
  const doula = await doulaOf(session.user.id);
  if (!doula) redirect("/doula/join");
  const courses = await prisma.doulaCourse.findMany({
    where: { doulaId: doula.id },
    orderBy: { updatedAt: "desc" },
    take: 100,
    select: {
      id: true,
      title: true,
      archivedAt: true,
      items: { select: { lesson: { select: { draft: true } } } },
      _count: { select: { enrols: { where: { link: { endedAt: null } } } } },
    },
  });
  const Row = ({ c }: { c: (typeof courses)[number] }) => {
    const drafts = c.items.filter((i) => i.lesson.draft).length;
    return (
      <li>
        <Link href={`/doula/courses/${c.id}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-xl border border-border bg-surface px-4 py-3 hover:border-accent">
          <span className="min-w-0">
            <span className="block font-serif text-lg text-ink">{c.title}</span>
            <span className="block font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
              {c.items.length} {c.items.length === 1 ? "lesson" : "lessons"}
              {drafts ? ` · ${drafts} still to write` : ""}
            </span>
          </span>
          <span className="font-mono text-xs text-muted">
            {c._count.enrols} {c._count.enrols === 1 ? "family" : "families"}
          </span>
        </Link>
      </li>
    );
  };
  const live = courses.filter((c) => !c.archivedAt);
  const away = courses.filter((c) => c.archivedAt);
  return (
    <main className="mx-auto max-w-4xl px-4 pb-16 pt-6 sm:px-6">
      <p className="eyebrow text-accent">Your courses</p>
      <h1 className="mt-1 font-serif text-3xl text-ink">Courses</h1>
      <p className="mt-2 max-w-prose prose-serif-sm text-muted">
        Lessons from your library in order, each reaching a family when they join, at a week of pregnancy, or in the weeks after birth —
        so they get the stages of labour around week 30 without you having to remember.
      </p>
      {live.length > 0 && <ul className="mt-6 space-y-2">{live.map((c) => <Row key={c.id} c={c} />)}</ul>}
      <section aria-labelledby="new" className="mt-8 rounded-2xl border border-border bg-surface p-5">
        <h2 id="new" className="mb-4 font-serif text-xl text-ink">
          New course
        </h2>
        <NewCourse />
      </section>
      {away.length > 0 && (
        <details className="mt-8">
          <summary className="cursor-pointer font-mono text-xs uppercase tracking-widest text-muted">Put away ({away.length})</summary>
          <ul className="mt-3 space-y-2 opacity-80">{away.map((c) => <Row key={c.id} c={c} />)}</ul>
        </details>
      )}
    </main>
  );
}
