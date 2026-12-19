import type { Metadata } from "next";
import { ageLabel, earlyArrival, weeksLabel } from "@/lib/birth";
import { TaggedPosts } from "@/components/feed/TaggedPosts";
import { postScope } from "@/lib/post-visibility";
import { mediaTypeFromUrl } from "@/lib/feed-query";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveMembership } from "@/lib/data";
import { childViewer } from "@/lib/child-access";
import { letterOpenScope } from "@/lib/letters-seal";
import { letterHref } from "@/lib/letter-access";
import { milestoneIcon, milestoneTitle } from "@/lib/firsts";
import { appointmentTitle } from "@/lib/appointments";
import { SiteHeader } from "@/components/SiteHeader";
import { BackLink } from "@/components/ui/BackLink";
import { Card } from "@/components/ui/Card";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { Avatar } from "@/components/ui/Avatar";
import { PhotoGrid } from "@/components/feed/PhotoGrid";
import { ChildCare } from "@/components/child/ChildCare";

export function generateMetadata(): Metadata {
  return { title: "A child", robots: { index: false, follow: false } };
}

/** "4 months, 2 days" — how old, exactly, for a first or for today. */
function exactAge(birth: Date, at: Date): string | null {
  if (at.getTime() < birth.getTime()) return null;
  let months = (at.getUTCFullYear() - birth.getUTCFullYear()) * 12 + (at.getUTCMonth() - birth.getUTCMonth());
  let anchor = new Date(Date.UTC(birth.getUTCFullYear(), birth.getUTCMonth() + months, birth.getUTCDate()));
  if (anchor.getTime() > at.getTime()) {
    months -= 1;
    anchor = new Date(Date.UTC(birth.getUTCFullYear(), birth.getUTCMonth() + months, birth.getUTCDate()));
  }
  const days = Math.floor((at.getTime() - anchor.getTime()) / 86_400_000);
  if (months >= 24) {
    const y = Math.floor(months / 12);
    return `${y} year${y === 1 ? "" : "s"}`;
  }
  const parts = [];
  if (months > 0) parts.push(`${months} month${months === 1 ? "" : "s"}`);
  if (days > 0 || months === 0) parts.push(`${days} day${days === 1 ? "" : "s"}`);
  return parts.join(", ");
}

const fmt = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/**
 * One child, in one place: their firsts, their photographs, the letters
 * written to them, and their own checks. The two of them only — the same
 * people the Nursery is for. A sealed letter is listed only once it opens.
 */
export default async function OneChild({ params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user?.id) redirect(`/sign-in?callbackUrl=/child/${params.id}`);
  const active = await getActiveMembership(session.user.id);
  if (!active) redirect("/onboarding");
  // The two of them; the circle too, read-only, once the parents open the
  // children's pages to them — lib/child-access.ts. `household` gates every
  // household-only part below (health, jabs, checks, editing).
  const viewer = await childViewer(session.user.id);
  if (!viewer) redirect("/journey");
  const household = viewer.household;

  const child = await prisma.child.findFirst({ where: { id: params.id, journeyId: active.journey.id } });
  if (!child) notFound();

  const [firsts, letters, checks] = await Promise.all([
    prisma.milestone.findMany({
      where: { journeyId: active.journey.id, childId: child.id },
      orderBy: { occurredAt: "desc" },
      take: 100,
    }),
    prisma.letter.findMany({
      // The circle reads only the letters they wrote themselves; the
      // parents' letters stay theirs (lib/letter-access.ts).
      where: {
        journeyId: active.journey.id,
        childId: child.id,
        AND: [letterOpenScope(session.user.id), ...(household ? [] : [{ authorId: session.user.id }])],
      },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { author: { select: { name: true } } },
    }),
    // Their own checks. Not tied to one child in the book, so only shown
    // where there is one child to be sure they are theirs.
    prisma.child.count({ where: { journeyId: active.journey.id } }).then((n) =>
      household && n === 1
        ? prisma.appointment.findMany({
            where: { journeyId: active.journey.id, kind: { in: ["BABY_CHECK", "IMMUNISATION"] }, cancelledAt: null },
            orderBy: { at: "desc" },
            take: 10,
            select: { id: true, kind: true, title: true, at: true, attendedAt: true },
          })
        : [],
    ),
  ]);

  // The Life posts this child is in — see lib/tags.ts.
  const inLife = await prisma.post.findMany({
    where: { journeyId: active.journey.id, ...postScope(active.role), tags: { some: { childId: child.id } } },
    orderBy: { createdAt: "desc" },
    take: 30,
    select: { id: true, body: true, createdAt: true, mediaUrls: true, imageUrl: true, author: { select: { name: true } } },
  });
  const born = child.birthDate && child.birthDate.getTime() <= Date.now() ? child.birthDate : null;
  // "Twelve days early": against the date she was first given, kept when the
  // birth was recorded (Journey.originalDueDate).
  const due = active.journey.originalDueDate;
  const offset = born && due ? Math.round((due.getTime() - born.getTime()) / 86_400_000) : 0;
  const earlyLate =
    offset > 0 ? `${offset} day${offset === 1 ? "" : "s"} early` : offset < 0 ? `${-offset} day${offset === -1 ? "" : "s"} late` : born && due ? "on the day" : null;
  const age = born ? exactAge(born, new Date()) : null;
  // An early baby (before 37 weeks): weeks at birth, and the corrected age
  // counted from the due date, for the first two years. See lib/birth.ts.
  const early = born ? earlyArrival(due, born) : null;
  const earlyLine = early
    ? `Born at ${weeksLabel(early.gestation.weeks, early.gestation.days)}${
        early.showCorrected
          ? early.correctedDays < 0
            ? " · corrected age starts on the due date"
            : ` · corrected age ${ageLabel(early.correctedDays)}`
          : ""
      }`
    : null;
  const photoPosts = firsts
    .filter((f) => f.photoUrls.length > 0)
    .map((f) => ({
      id: f.id,
      body: milestoneTitle(f.kind, f.title),
      author: child.name,
      when: fmt(f.occurredAt),
      media: f.photoUrls.map((url) => ({ url, type: "image" as const })),
    }));

  return (
    <>
      <SiteHeader active="nursery" />
      <main className="mx-auto max-w-shell px-6 pb-10">
        <BackLink href="/child">{household ? "Back to the Nursery" : "Back to the little ones"}</BackLink>

        <div className="mt-4 flex items-center gap-4">
          <Avatar name={child.name} photoUrl={child.photoUrl} tone="accent2" size={72} />
          <div className="min-w-0">
            <h1 className="font-serif text-3xl leading-tight text-ink">{child.name}</h1>
            <p className="mt-1 font-mono text-xs text-muted">
              {born ? `Born ${fmt(born)}${earlyLate ? ` · ${earlyLate}` : ""}${age ? ` · ${age} old` : ""}` : "On the way"}
            </p>
            {earlyLine && <p className="mt-0.5 font-mono text-xs text-muted">{earlyLine}</p>}
          </div>
        </div>

        <div className="mt-8 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
          <div className="min-w-0 space-y-4">
            <Card>
              <Eyebrow className="mb-4">Their firsts</Eyebrow>
              {firsts.length === 0 ? (
                <p className="prose-serif-sm text-muted">
                  None kept yet.{" "}
                  {household && <Link href="/firsts" className="text-accent underline underline-offset-4">Keep a first →</Link>}
                </p>
              ) : (
                <ol className="space-y-3">
                  {firsts.map((f) => (
                    <li key={f.id} className="rounded-lg border border-border bg-bg/50 p-3">
                      <p className="font-serif text-base text-ink"><span aria-hidden className="mr-1.5">{milestoneIcon(f.kind)}</span>{milestoneTitle(f.kind, f.title)}</p>
                      <p className="mt-0.5 font-mono text-xs text-muted">
                        {fmt(f.occurredAt)}
                        {born && exactAge(born, f.occurredAt) ? ` · at ${exactAge(born, f.occurredAt)}` : ""}
                      </p>
                      {f.note && <p className="mt-1.5 prose-serif-xs text-muted">{f.note}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </Card>

            {photoPosts.length > 0 && (
              <Card>
                <Eyebrow className="mb-4">Photographs</Eyebrow>
                <PhotoGrid posts={photoPosts} />
              </Card>
            )}

            <Card>
              <TaggedPosts
                name={child.name}
                posts={inLife.map((p) => ({
                  id: p.id,
                  at: p.createdAt.toISOString(),
                  author: p.author.name ?? "Someone",
                  body: p.body,
                  photo: (p.mediaUrls.length ? p.mediaUrls : p.imageUrl ? [p.imageUrl] : []).find((u) => mediaTypeFromUrl(u) === "image") ?? null,
                }))}
              />
            </Card>
          </div>

          <div className="min-w-0 space-y-4">
            <Card>
              <Eyebrow className="mb-4">Letters to {child.name.split(" ")[0]}</Eyebrow>
              {letters.length === 0 ? (
                <p className="prose-serif-sm text-muted">
                  None yet. <Link href="/letters" className="text-accent underline underline-offset-4">Write one →</Link>
                </p>
              ) : (
                <ul className="space-y-2">
                  {letters.map((l) => (
                    <li key={l.id}>
                      <Link href={letterHref(l.id)} className="block rounded-lg border border-border bg-bg/50 p-3 transition-colors hover:border-accent">
                        <p className="line-clamp-2 prose-serif-sm text-ink">{l.body}</p>
                        <p className="mt-1 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
                          {l.author?.name?.split(" ")[0] ?? "A parent"} · {fmt(l.createdAt)}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {/* Growth and jabs — the two parents only; see ChildCare. */}
            <ChildCare child={child} role={active.role} />

            {checks.length > 0 && (
              <Card>
                <Eyebrow className="mb-4">Checks and jabs</Eyebrow>
                <ul className="space-y-2">
                  {checks.map((a) => (
                    <li key={a.id} className="flex items-baseline justify-between gap-3 font-mono text-xs">
                      <span className="text-ink">{appointmentTitle(a.kind, a.title)}</span>
                      <span className="shrink-0 text-muted">
                        {fmt(a.at)}
                        {a.attendedAt ? " · done" : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        </div>
      </main>
    </>
  );
}
