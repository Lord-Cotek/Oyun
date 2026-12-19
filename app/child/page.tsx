import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveMembership } from "@/lib/data";
import { isHousehold } from "@/lib/roles";
import { SiteHeader } from "@/components/SiteHeader";
import { Card } from "@/components/ui/Card";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { StatPill } from "@/components/ui/StatPill";
import { Reveal } from "@/components/ui/Reveal";
import { PageHero } from "@/components/ui/PageHero";
import { EmptyState } from "@/components/ui/EmptyState";
import { ChildForm } from "@/components/child/ChildForm";
import { ChildCard } from "@/components/child/ChildCard";
import Link from "next/link";
import { Avatar } from "@/components/ui/Avatar";
import { childViewer } from "@/lib/child-access";

export const metadata: Metadata = {
  title: "Nursery",
  description: "Your children's profiles.",
  robots: { index: false },
};

function ageLabel(birthDate: Date | null): string | null {
  if (!birthDate) return null;
  const months =
    (new Date().getFullYear() - birthDate.getFullYear()) * 12 +
    (new Date().getMonth() - birthDate.getMonth());
  if (months < 0) return "on the way";
  if (months < 1) return "newborn";
  if (months < 24) return `${months} month${months === 1 ? "" : "s"} old`;
  const years = Math.floor(months / 12);
  return `${years} year${years === 1 ? "" : "s"} old`;
}

export default async function ChildPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/child");

  const active = await getActiveMembership(session.user.id);
  if (!active) redirect("/onboarding");
  // The nursery belongs to both parents: he adds, edits and names his own
  // children. Gate on the household, never on one role. The circle may look
  // — and only look — once the parents open it to them (lib/child-access.ts).
  const viewer = await childViewer(session.user.id);
  if (!viewer) redirect("/journey");
  const household = isHousehold(active.role);

  const children = await prisma.child.findMany({
    where: { journeyId: active.journey.id },
    orderBy: { createdAt: "asc" },
    include: { _count: { select: { milestones: true } } },
  });

  const expecting = active.journey.babyCount;
  const firstsKept = children.reduce((n, c) => n + c._count.milestones, 0);

  return (
    <>
      <SiteHeader active="nursery" />
      <main className="mx-auto max-w-shell px-6 pb-10">
        <PageHero
          eyebrow="The nursery"
          title={!household ? "The little ones." : children.length > 0 ? "Your little ones." : "Meet your little one."}
          lede={
            !household
              ? "Their names, their firsts and the photographs the family has kept — shared with you to look at and add a memory to."
              : expecting > 1
              ? `You told us you're expecting ${expecting}. Add a profile for each — their name, their firsts, a photo to hold onto.`
              : "Keep their profile here — name, birth day, a photo, and the firsts you don't want to forget."
          }
        />

        {children.length > 0 && (
          <div className="mt-6 grid grid-cols-3 gap-3">
            <Reveal>
              <StatPill label="Little ones" value={children.length} hint="in the nursery" />
            </Reveal>
            <Reveal delay={70}>
              <StatPill label="Firsts kept" value={firstsKept} hint="across them all" />
            </Reveal>
            <Reveal delay={140}>
              <StatPill label="Expecting" value={expecting} hint={household ? "on your journey" : "on this journey"} />
            </Reveal>
          </div>
        )}

        <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_1fr]">
          <div className="min-w-0 space-y-4">
            {children.length === 0 ? (
              <EmptyState
                title="A place is ready for them."
                verse={
                  session.user.voice === "GENERAL"
                    ? undefined
                    : {
                        text: "Behold, children are a heritage of the LORD. The fruit of the womb is his reward.",
                        reference: "Psalm 127:3",
                      }
                }
                action={
                  household ? (
                    <p className="font-mono text-xs uppercase tracking-widest text-accent">
                      Add their profile &rarr;
                    </p>
                  ) : undefined
                }
              >
                {household
                  ? "Add your first little one alongside — name, a photo, their firsts. You can always come back and add another (twins and multiples welcome)."
                  : "The family has not added a profile yet. Their page will be here when they do."}
              </EmptyState>
            ) : !household ? (
              // The circle's view: a way in to each child, nothing to change.
              children.map((c) => (
                <Card key={c.id} className="p-6">
                  <Link href={`/child/${c.id}`} className="flex items-center gap-4">
                    <Avatar name={c.name} photoUrl={c.photoUrl} tone="accent2" size={56} />
                    <span className="min-w-0">
                      <span className="block font-serif text-2xl leading-tight text-ink hover:text-accent">{c.name}</span>
                      <span className="mt-1 block font-mono text-xs uppercase tracking-widest text-muted">
                        {ageLabel(c.birthDate) ?? "Little one"} · {c._count.milestones} {c._count.milestones === 1 ? "first" : "firsts"}
                      </span>
                    </span>
                  </Link>
                </Card>
              ))
            ) : (
              children.map((c) => (
                <ChildCard
                  key={c.id}
                  child={{
                    id: c.id,
                    name: c.name,
                    sex: c.sex,
                    birthDate: c.birthDate ? c.birthDate.toISOString().slice(0, 10) : null,
                    photoUrl: c.photoUrl,
                    note: c.note,
                    ageLabel: ageLabel(c.birthDate),
                    firsts: c._count.milestones,
                  }}
                />
              ))
            )}
          </div>

          {household ? (
            <Card className="h-fit min-w-0 p-8">
              <Eyebrow className="mb-4">Add a child</Eyebrow>
              <ChildForm />
            </Card>
          ) : (
            <Card className="h-fit min-w-0 p-8">
              <Eyebrow className="mb-4">Shared with you</Eyebrow>
              <p className="prose-serif-sm text-muted">
                {active.journey.owner.name?.split(" ")[0] ?? "The family"} has opened the children&rsquo;s pages to the
                circle. You can look at their firsts and the year book, add a memory to a first, and{" "}
                <Link href="/letters" className="text-accent underline underline-offset-4">write a letter to them</Link>.
              </p>
              <p className="mt-3 font-mono text-xs">
                <Link href="/firsts" className="text-accent underline underline-offset-4">See the firsts →</Link>
              </p>
            </Card>
          )}
        </div>
      </main>
    </>
  );
}
