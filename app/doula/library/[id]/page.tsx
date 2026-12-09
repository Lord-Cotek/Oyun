import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { doulaOf } from "@/lib/doula";
import { familyList } from "@/lib/doula-db";
import { AUDIENCES, isLessonKind } from "@/lib/doula-lessons";
import { LessonView } from "@/components/doula/LessonView";
import { LessonEditor } from "@/components/doula/LessonEditor";
import { ArchiveLesson, SendLesson } from "@/components/doula/SendLesson";

export const metadata: Metadata = { title: "Lesson" };
export const dynamic = "force-dynamic";

/** One lesson: how families see it, who has it, sending it on, and changing it. */
export default async function LessonPage({ params, searchParams }: { params: { id: string }; searchParams: { edit?: string } }) {
  const session = await auth();
  if (!session?.user?.id) redirect(`/sign-in?callbackUrl=/doula/library/${params.id}`);
  const doula = await doulaOf(session.user.id);
  if (!doula) redirect("/doula/join");
  const l = await prisma.doulaLesson.findFirst({
    where: { id: params.id, doulaId: doula.id },
    include: {
      sends: { where: { link: { endedAt: null } }, select: { linkId: true } },
      dones: { where: { link: { endedAt: null } }, select: { linkId: true, doneAt: true } },
    },
  });
  if (!l) notFound();

  const families = await familyList(doula.id);
  const has = new Set(l.sends.map((s) => s.linkId));
  const done = new Set(l.dones.filter((d) => d.doneAt).map((d) => d.linkId));
  const rows = families.map((f) => ({ linkId: f.linkId, name: f.partner ? `${f.name} & ${f.partner}` : f.name, has: has.has(f.linkId), done: done.has(f.linkId) }));
  const editing = searchParams.edit === "1";

  return (
    <main className="mx-auto max-w-5xl px-4 pb-16 pt-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/doula/library" className="font-mono text-xs text-muted hover:text-ink">
          ← Your library
        </Link>
        <div className="flex items-center gap-4">
          {l.archivedAt && <span className="font-mono text-[0.62rem] uppercase tracking-widest text-muted">Put away</span>}
          <ArchiveLesson lessonId={l.id} archived={!!l.archivedAt} />
        </div>
      </div>

      {editing ? (
        <div className="mt-4 max-w-3xl">
          <h1 className="mb-6 font-serif text-3xl text-ink">Change this lesson</h1>
          <LessonEditor
            id={l.id}
            initial={{
              title: l.title,
              kind: isLessonKind(l.kind) ? l.kind : "ARTICLE",
              body: l.body ?? "",
              url: l.url ?? "",
              mediaUrl: l.mediaUrl ?? "",
              imageUrl: l.imageUrl ?? "",
              checklist: l.checklist.join("\n"),
              faith: l.faith,
              audience: l.audience,
              draft: l.draft,
            }}
          />
          <Link href={`/doula/library/${l.id}`} className="mt-4 inline-block font-mono text-xs text-muted underline underline-offset-4">
            Back without changing
          </Link>
        </div>
      ) : (
        <div className="mt-4 grid gap-8 lg:grid-cols-[1.4fr_1fr]">
          <div className="min-w-0">
            <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[0.62rem] uppercase tracking-widest text-muted">
              <span>For {AUDIENCES.find((a) => a.key === l.audience)?.label.toLowerCase() ?? "both of them"}</span>
              {l.faith && <span>Includes faith content</span>}
              {l.draft && <span className="text-accent">Still writing</span>}
              <Link href={`/doula/library/${l.id}?edit=1`} className="text-accent underline underline-offset-4">
                Change it
              </Link>
            </div>
            <div className="rounded-2xl border border-border bg-surface p-5">
              <LessonView l={l} />
            </div>
            {l.faith && (
              <p className="mt-3 max-w-prose prose-serif-xs text-muted">
                Families who chose Oyun without faith content see this folded away with a label, and open it if they wish.
                You aren&rsquo;t told who chose what.
              </p>
            )}
          </div>
          <section aria-labelledby="send" className="h-fit rounded-2xl border border-border bg-surface p-5">
            <h2 id="send" className="font-serif text-xl text-ink">
              Send to families
            </h2>
            <p className="mb-4 mt-1 prose-serif-xs text-muted">They hear about it in Oyun and find it under &ldquo;Your doula&rdquo;.</p>
            {l.draft ? (
              <p className="prose-serif-sm text-muted">
                Still being written. When it&rsquo;s ready,{" "}
                <Link href={`/doula/library/${l.id}?edit=1`} className="text-accent underline underline-offset-4">
                  open it
                </Link>{" "}
                and untick &ldquo;Still writing&rdquo;.
              </p>
            ) : (
              <SendLesson lessonId={l.id} families={rows} />
            )}
          </section>
        </div>
      )}
    </main>
  );
}
