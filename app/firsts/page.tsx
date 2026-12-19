import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveMembership } from "@/lib/data";
import { childViewer } from "@/lib/child-access";
import { SiteHeader } from "@/components/SiteHeader";
import { Card } from "@/components/ui/Card";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { PageHero } from "@/components/ui/PageHero";
import { StatPill } from "@/components/ui/StatPill";
import { Reveal } from "@/components/ui/Reveal";
import { MilestoneForm } from "@/components/care/MilestoneForm";
import { FirstsTimeline } from "@/components/firsts/FirstsTimeline";

export const metadata: Metadata = {
  title: "The firsts",
  description: "Every first, remembered.",
  robots: { index: false },
};

export default async function FirstsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/firsts");

  const active = await getActiveMembership(session.user.id);
  if (!active) redirect("/onboarding");
  // A father remembers the first smile too — and should be able to write it
  // down himself, not ask for it to be written down for him. The circle may
  // look and add a memory, once the parents open the children's pages to
  // them (lib/child-access.ts); keeping and changing firsts stays theirs.
  const viewer = await childViewer(session.user.id);
  if (!viewer) redirect("/journey");
  const household = viewer.household;

  const journeyId = active.journey.id;

  const [milestones, children] = await Promise.all([
    prisma.milestone.findMany({
      where: { journeyId },
      orderBy: { occurredAt: "desc" },
      include: {
        child: { select: { id: true, name: true } },
        memories: {
          orderBy: { createdAt: "asc" },
          take: 50,
          select: { id: true, text: true, photoUrl: true, createdAt: true, userId: true, user: { select: { name: true } } },
        },
      },
    }),
    prisma.child.findMany({
      where: { journeyId },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  const withPhotos = milestones.filter((m) => m.photoUrls.length > 0).length;
  const photoCount = milestones.reduce((n, m) => n + m.photoUrls.length, 0);

  // Only posts that still exist — a shared first whose post was deleted can
  // be shared again rather than linking to nothing.
  const sharedIds = milestones.map((m) => m.postId).filter((x): x is string => !!x);
  const livePosts = new Set(
    sharedIds.length
      ? (
          await prisma.post.findMany({
            where: { id: { in: sharedIds }, journeyId },
            select: { id: true },
          })
        ).map((p) => p.id)
      : [],
  );

  const items = milestones.map((m) => ({
    id: m.id,
    kind: m.kind,
    title: m.title,
    note: m.note,
    occurredAt: m.occurredAt.toISOString(),
    photoUrls: m.photoUrls,
    childId: m.child?.id ?? null,
    childName: m.child?.name ?? null,
    postId: m.postId && livePosts.has(m.postId) ? m.postId : null,
    memories: m.memories.map((x) => ({
      id: x.id,
      text: x.text,
      photoUrl: x.photoUrl,
      authorId: x.userId,
      authorName: x.user.name?.trim().split(/\s+/)[0] || "Someone",
      at: x.createdAt.toISOString(),
    })),
  }));

  return (
    <>
      <SiteHeader active="firsts" />
      <main className="mx-auto max-w-shell px-6 pb-10">
        <PageHero
          eyebrow="The firsts"
          title="Every first, remembered."
          lede={
            household
              ? "The little moments go by quickly — the first kick, the first cry, the first smile. Keep them here with a date, a note, and a photo you can open and hold onto."
              : "The little moments the family has kept, shared with you. Add a memory of your own to any of them — a few words, or a photo."
          }
        />

        <div className="mt-6 grid grid-cols-3 gap-3">
          <Reveal>
            <StatPill label="Firsts" value={milestones.length} hint="moments kept" />
          </Reveal>
          <Reveal delay={70}>
            <StatPill label="With photos" value={withPhotos} hint="have a picture" />
          </Reveal>
          <Reveal delay={140}>
            <StatPill label="Photos" value={photoCount} hint="tap to view" />
          </Reveal>
        </div>

        <div className={`mt-10 grid gap-4 ${household ? "lg:grid-cols-[1.5fr_1fr]" : ""}`}>
          <Card className="p-8">
            <Eyebrow className="mb-5">The timeline</Eyebrow>
            <FirstsTimeline milestones={items} children={children} viewerId={session.user.id} readOnly={!household} />
          </Card>

          {household && (
            <Card className="h-fit p-8">
              <Eyebrow className="mb-4">Remember a first</Eyebrow>
              <MilestoneForm children={children} />
            </Card>
          )}
        </div>
      </main>
    </>
  );
}
