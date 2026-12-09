import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveMembership } from "@/lib/data";
import { FAITH_FOLD_LABEL, faithFold, lessonVisibleTo } from "@/lib/doula-lessons";
import { SiteHeader } from "@/components/SiteHeader";
import { LessonView } from "@/components/doula/LessonView";
import { LessonChecklist, MarkDone } from "@/components/my-doula/LessonProgress";

export const metadata: Metadata = { title: "From your doula", robots: { index: false } };
export const dynamic = "force-dynamic";

/**
 * One lesson from the family's doula, for the mother or — if she let him in
 * and the lesson is for him — her partner. Reached only through a send to
 * this journey's live link, so a lesson is never readable by guessing its id.
 * Faith content is folded away and labelled for a reader who chose Oyun
 * without it; they open it if they wish.
 */
export default async function FamilyLesson({ params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user?.id) redirect(`/sign-in?callbackUrl=/my-doula/lesson/${params.id}`);
  const active = await getActiveMembership(session.user.id);
  if (!active) redirect("/onboarding");
  const role = active.role;
  if (role !== "MOTHER" && role !== "PARTNER") redirect("/journey");

  const send = await prisma.doulaSend.findFirst({
    where: { lessonId: params.id, link: { journeyId: active.journey.id, endedAt: null } },
    select: {
      linkId: true,
      note: true,
      sentAt: true,
      link: { select: { partnerSees: true, doula: { select: { displayName: true } } } },
      lesson: true,
    },
  });
  const me = await prisma.user.findUnique({ where: { id: session.user.id }, select: { voice: true } });
  const ok = !!send && lessonVisibleTo(send.lesson.audience, role, send.link.partnerSees);

  if (!send || !ok) {
    return (
      <>
        <SiteHeader active="doula" />
        <main className="mx-auto max-w-xl px-6 py-20 text-center">
          <h1 className="font-serif text-3xl text-ink">This lesson isn&rsquo;t here for you.</h1>
          <p className="mt-4 prose-serif-sm text-muted">It may be for someone else in your family, or your doula is no longer linked.</p>
          <Link href="/my-doula" className="mt-6 inline-block font-mono text-xs text-accent underline underline-offset-4">
            Your doula
          </Link>
        </main>
      </>
    );
  }

  const l = send.lesson;
  const done = await prisma.doulaDone.findUnique({ where: { lessonId_linkId: { lessonId: l.id, linkId: send.linkId } }, select: { doneAt: true, checks: true } });
  const by = send.link.doula.displayName;
  const folded = faithFold(l.faith, me?.voice);
  const body = (
    <LessonView
      l={l}
      by={by}
      checklist={l.kind === "CHECKLIST" ? <LessonChecklist lessonId={l.id} items={l.checklist} initial={(done?.checks ?? []).filter((c) => l.checklist.includes(c))} /> : undefined}
    />
  );

  return (
    <>
      <SiteHeader active="doula" />
      <main className="mx-auto max-w-3xl px-6 pb-16 pt-6">
        <Link href="/my-doula" className="font-mono text-xs text-muted hover:text-ink">
          ← Your doula
        </Link>

        {send.note && (
          <figure className="mt-5 border-l-2 border-accent/50 pl-4">
            <blockquote className="whitespace-pre-line prose-serif-sm text-ink">{send.note}</blockquote>
            <figcaption className="mt-1 font-mono text-[0.62rem] uppercase tracking-widest text-muted">{by.split(/\s+/)[0]}</figcaption>
          </figure>
        )}

        <div className="mt-6">
          {folded ? (
            <details className="rounded-2xl border border-border bg-surface p-5" data-testid="faith-fold">
              <summary className="cursor-pointer font-serif text-lg text-ink">{FAITH_FOLD_LABEL}</summary>
              <div className="mt-5">{body}</div>
            </details>
          ) : (
            body
          )}
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-4 border-t border-border pt-5">
          <MarkDone lessonId={l.id} done={!!done?.doneAt} />
          <p className="prose-serif-xs text-muted">{by.split(/\s+/)[0]} can see whether it&rsquo;s done, so she knows where you are.</p>
        </div>
        <p className="mt-6 prose-serif-xs text-muted">Written by your doula, as she wrote it. For anything about your health, ask your midwife or doctor.</p>
      </main>
    </>
  );
}
