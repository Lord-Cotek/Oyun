import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveMembership } from "@/lib/data";
import { SiteHeader } from "@/components/SiteHeader";
import { Thread } from "@/components/doula/Thread";
import { MessageBox } from "@/components/doula/MessageBox";
import { AutoRefresh } from "@/components/doula/AutoRefresh";
import { firstName } from "@/lib/names";

export const metadata: Metadata = { title: "Messages with your doula", robots: { index: false } };
export const dynamic = "force-dynamic";

/**
 * The family's thread with their doula: the mother, and her partner if she
 * let him in. Only through this journey's live link.
 */
export default async function FamilyMessages({ params }: { params: { link: string } }) {
  const session = await auth();
  if (!session?.user?.id) redirect(`/sign-in?callbackUrl=/my-doula/messages/${params.link}`);
  const active = await getActiveMembership(session.user.id);
  if (!active) redirect("/onboarding");
  const role = active.role;
  const link =
    role === "MOTHER" || role === "PARTNER"
      ? await prisma.doulaLink.findFirst({
          where: { id: params.link, journeyId: active.journey.id, endedAt: null },
          select: {
            id: true,
            partnerSees: true,
            doula: { select: { userId: true, displayName: true } },
            journey: { select: { memberships: { where: { role: { in: ["MOTHER", "PARTNER"] } }, select: { user: { select: { id: true, name: true } } } } } },
          },
        })
      : null;
  if (!link || (role === "PARTNER" && !link.partnerSees)) {
    return (
      <>
        <SiteHeader active="doula" />
        <main className="mx-auto max-w-xl px-6 py-20 text-center">
          <h1 className="font-serif text-3xl text-ink">This conversation isn&rsquo;t here for you.</h1>
          <Link href="/my-doula" className="mt-6 inline-block font-mono text-xs text-accent underline underline-offset-4">
            Your doula
          </Link>
        </main>
      </>
    );
  }
  const [messages, me] = await Promise.all([
    prisma.doulaMessage.findMany({ where: { linkId: link.id }, orderBy: { createdAt: "desc" }, take: 200, select: { id: true, fromId: true, fromDoula: true, body: true, createdAt: true } }),
    prisma.user.findUnique({ where: { id: session.user.id }, select: { timeZone: true } }),
  ]);
  await prisma.doulaRead.upsert({ where: { linkId_userId: { linkId: link.id, userId: session.user.id } }, create: { linkId: link.id, userId: session.user.id }, update: { readAt: new Date() } });
  const names: Record<string, string> = Object.fromEntries(link.journey.memberships.map((m) => [m.user.id, m.user.name?.trim().split(/\s+/)[0] || "Family"]));
  names[link.doula.userId] = (firstName(link.doula.displayName) ?? "Your doula");
  return (
    <>
      <SiteHeader active="doula" />
      <main className="mx-auto max-w-2xl px-6 pb-16 pt-6">
        <AutoRefresh seconds={20} />
        <Link href="/my-doula" className="font-mono text-xs text-muted hover:text-ink">
          ← Your doula
        </Link>
        <h1 className="mt-3 font-serif text-3xl text-ink">{link.doula.displayName}</h1>
        <p className="mt-1 prose-serif-xs text-muted">
          {role === "MOTHER" && link.partnerSees ? "Your partner sees this conversation too." : role === "PARTNER" ? "A conversation with you both." : "Between you and your doula."}
        </p>
        <div className="mt-6 space-y-5">
          <Thread messages={messages.reverse()} me={session.user.id} names={names} tz={me?.timeZone || "UTC"} />
          <MessageBox linkId={link.id} side="family" />
        </div>
      </main>
    </>
  );
}
