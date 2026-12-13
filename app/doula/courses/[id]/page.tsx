import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { doulaOf } from "@/lib/doula";
import { familyList } from "@/lib/doula-db";
import { releaseOrder } from "@/lib/doula-courses";
import { kindLabel } from "@/lib/doula-lessons";
import { AddLesson, CourseDetails, EnrolFamilies, ItemTiming, RemoveItem } from "@/components/doula/CourseForms";

export const metadata: Metadata = { title: "Course" };
export const dynamic = "force-dynamic";

/** One course: its lessons and when each arrives, and the families on it. */
export default async function CoursePage({ params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user?.id) redirect(`/sign-in?callbackUrl=/doula/courses/${params.id}`);
  const doula = await doulaOf(session.user.id);
  if (!doula) redirect("/doula/join");
  const c = await prisma.doulaCourse.findFirst({
    where: { id: params.id, doulaId: doula.id },
    include: {
      items: { select: { id: true, position: true, release: true, releaseAt: true, lesson: { select: { id: true, title: true, kind: true, draft: true, archivedAt: true } } } },
      enrols: { where: { link: { endedAt: null } }, select: { linkId: true } },
    },
  });
  if (!c) notFound();
  const [families, library, got] = await Promise.all([
    familyList(doula.id),
    prisma.doulaLesson.findMany({ where: { doulaId: doula.id, archivedAt: null }, orderBy: { updatedAt: "desc" }, take: 300, select: { id: true, title: true } }),
    prisma.doulaSend.groupBy({ by: ["linkId"], where: { courseId: c.id }, _count: { _all: true } }),
  ]);
  const items = [...c.items].sort((a, b) => releaseOrder(a.release, a.releaseAt) - releaseOrder(b.release, b.releaseAt) || a.position - b.position);
  const inCourse = new Set(items.map((i) => i.lesson.id));
  const on = new Set(c.enrols.map((e) => e.linkId));
  const count = new Map(got.map((g) => [g.linkId, g._count._all]));
  const drafts = items.filter((i) => i.lesson.draft).length;

  return (
    <main className="mx-auto max-w-5xl px-4 pb-16 pt-6 sm:px-6">
      <Link href="/doula/courses" className="tap font-mono text-xs text-muted hover:text-ink">
        ← Your courses
      </Link>
      <h1 className="mt-3 font-serif text-3xl text-ink">{c.title}</h1>
      {c.archivedAt && <p className="mt-1 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">Put away — nothing more is released</p>}

      <div className="mt-6 grid gap-8 lg:grid-cols-[1.5fr_1fr]">
        <section aria-labelledby="lessons" className="min-w-0">
          <h2 id="lessons" className="font-serif text-xl text-ink">
            Lessons, in the order they arrive
          </h2>
          {drafts > 0 && (
            <p className="mt-1 prose-serif-xs text-muted">
              {drafts} {drafts === 1 ? "is" : "are"} still to write. Open each, write it in your own words, and untick &ldquo;Still writing&rdquo; —
              until then it reaches nobody.
            </p>
          )}
          {items.length === 0 ? (
            <p className="mt-3 prose-serif-sm text-muted">No lessons yet. Add some from your library below.</p>
          ) : (
            <ol className="mt-3 space-y-2" data-testid="course-items">
              {items.map((i) => (
                <li key={i.id} className="rounded-xl border border-border bg-surface px-4 py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <Link href={`/doula/library/${i.lesson.id}`} className="min-w-0 font-serif text-lg leading-snug text-ink hover:text-accent">
                      {i.lesson.title}
                    </Link>
                    <span className="font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
                      {kindLabel(i.lesson.kind)}
                      {i.lesson.draft ? <span className="text-accent"> · still writing</span> : null}
                      {i.lesson.archivedAt ? " · put away" : null}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <ItemTiming itemId={i.id} release={i.release} releaseAt={i.releaseAt} />
                    <RemoveItem itemId={i.id} />
                  </div>
                </li>
              ))}
            </ol>
          )}
          <div className="mt-4">
            <AddLesson courseId={c.id} lessons={library.filter((l) => !inCourse.has(l.id))} />
          </div>
          <p className="mt-3 prose-serif-xs text-muted">
            Pregnancy weeks count from each family&rsquo;s due date; &ldquo;after birth&rdquo; from the baby&rsquo;s arrival. A family that joins late
            receives everything already due at once. After a loss, nothing more arrives on a schedule.
          </p>
        </section>

        <div className="space-y-6">
          <section aria-labelledby="families" className="rounded-2xl border border-border bg-surface p-5">
            <h2 id="families" className="mb-3 font-serif text-xl text-ink">
              Families on it
            </h2>
            <EnrolFamilies
              courseId={c.id}
              families={families.map((f) => ({ linkId: f.linkId, name: f.partner ? `${f.name} & ${f.partner}` : f.name, on: on.has(f.linkId), got: count.get(f.linkId) ?? 0 }))}
            />
          </section>
          <section aria-labelledby="about" className="rounded-2xl border border-border bg-surface p-5">
            <h2 id="about" className="mb-3 font-serif text-xl text-ink">
              About the course
            </h2>
            <CourseDetails id={c.id} title={c.title} about={c.about ?? ""} archived={!!c.archivedAt} />
          </section>
        </div>
      </div>
    </main>
  );
}
