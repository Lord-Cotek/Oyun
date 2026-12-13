import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { doulaOf } from "@/lib/doula";
import { AUDIENCES, kindLabel } from "@/lib/doula-lessons";

export const metadata: Metadata = { title: "Library" };
export const dynamic = "force-dynamic";

/**
 * Her library: everything she has written or gathered to teach, written once
 * and sent to as many families as she likes. Put-away lessons sit folded at
 * the bottom; families who have them keep them.
 */
export default async function DoulaLibrary() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/doula/library");
  const doula = await doulaOf(session.user.id);
  if (!doula) redirect("/doula/join");

  const lessons = await prisma.doulaLesson.findMany({
    where: { doulaId: doula.id },
    orderBy: { updatedAt: "desc" },
    take: 300,
    select: {
      id: true,
      title: true,
      kind: true,
      faith: true,
      audience: true,
      archivedAt: true,
      draft: true,
      _count: { select: { sends: { where: { link: { endedAt: null } } }, dones: { where: { doneAt: { not: null }, link: { endedAt: null } } } } },
    },
  });
  const live = lessons.filter((l) => !l.archivedAt);
  const away = lessons.filter((l) => l.archivedAt);

  const Row = ({ l }: { l: (typeof lessons)[number] }) => (
    <li>
      <Link href={`/doula/library/${l.id}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-xl border border-border bg-surface px-4 py-3 transition-colors hover:border-accent">
        <span className="min-w-0">
          <span className="block font-serif text-lg leading-snug text-ink">{l.title}</span>
          <span className="block font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
            {kindLabel(l.kind)}
            {l.audience !== "BOTH" ? ` · for ${AUDIENCES.find((a) => a.key === l.audience)?.label.toLowerCase()}` : ""}
            {l.faith ? " · faith" : ""}
            {l.draft ? " · still writing" : ""}
          </span>
        </span>
        <span className="font-mono text-xs text-muted">
          {l._count.sends ? `${l._count.sends} ${l._count.sends === 1 ? "family" : "families"} · ${l._count.dones} done` : "Not sent yet"}
        </span>
      </Link>
    </li>
  );

  return (
    <main className="mx-auto max-w-4xl px-4 pb-16 pt-6 sm:px-6">
      <p className="eyebrow text-accent">Your library</p>
      <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-serif text-3xl text-ink">What you teach</h1>
        <Link href="/doula/library/new" className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-mono text-xs font-medium text-on-accent">
          New lesson
        </Link>
      </div>
      <p className="mt-2 max-w-prose prose-serif-sm text-muted">
        Articles in your own words, videos, links, handouts and checklists. Write each once, then send it to the families it
        suits. Editing a lesson changes it for everyone who has it.
      </p>

      {live.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-border bg-surface p-6">
          <p className="font-serif text-xl text-ink">Nothing here yet.</p>
          <p className="mt-1 max-w-prose prose-serif-sm text-muted">
            Start with something you find yourself explaining to every family — what to pack, the stages of labour, a video
            on positions you like.
          </p>
        </div>
      ) : (
        <ul className="mt-6 space-y-2">{live.map((l) => <Row key={l.id} l={l} />)}</ul>
      )}

      {away.length > 0 && (
        <details className="mt-8">
          <summary className="cursor-pointer font-mono text-xs uppercase tracking-widest text-muted">Put away ({away.length})</summary>
          <ul className="mt-3 space-y-2 opacity-80">{away.map((l) => <Row key={l.id} l={l} />)}</ul>
        </details>
      )}
    </main>
  );
}
