import type { Metadata } from "next";
import { isGeneral } from "@/lib/voice";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getActiveMembership, getOnePrayer } from "@/lib/data";
import { followToItsJourney } from "@/lib/journey-hop";
import { SiteHeader } from "@/components/SiteHeader";
import { BackLink } from "@/components/ui/BackLink";
import { PrayerCard } from "@/components/prayer/PrayerCard";
import { PrayerUpdates } from "@/components/prayer/PrayerUpdates";
import { LetThemKnowPrayed } from "@/components/prayer/LetThemKnowPrayed";
import { prayedNames, prayerUpdates } from "@/lib/prayer-wall";
import { prisma } from "@/lib/prisma";

/**
 * One prayer request, on a page of its own.
 *
 * ── Why ──────────────────────────────────────────────────────────────────
 * The room holds the fifty newest and nothing older, and I measured what
 * `/prayer#prayer-…` actually did on a phone: the fifty-first was not on the
 * page at all, and the newest one — which WAS on the page — sat thirteen
 * thousand pixels down a page the browser never scrolled, because a fragment
 * is acted on when the document is parsed and these cards arrive after that.
 *
 * So "Amara asked for prayer" opened a wall of other people's prayers. Here
 * it opens hers.
 *
 * ── Who may open it ──────────────────────────────────────────────────────
 * Anybody in the circle, which is the same rule as the room: a prayer request
 * is the one thing on this journey that is deliberately shared wide, because
 * being prayed for by name is the point of it. Scoped to the viewer's own
 * journey, so an id from another family is not found.
 */

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  // No title from the request itself. "Please pray — the bleeding is back"
  // has no business in a phone's tab list or a browser's history.
  return { title: "A request", robots: { index: false, follow: false } };
}

export default async function OnePrayer({
  params,
}: {
  params: { id: string };
}) {
  const session = await auth();
  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/prayer/${params.id}`);
  }
  const active = await getActiveMembership(session.user.id);
  if (!active) redirect("/onboarding");
  // A notice from another of their journeys opens that journey first.
  await followToItsJourney({
    kind: "prayer",
    id: params.id,
    userId: session.user.id,
    activeJourneyId: active.journey.id,
    path: `/prayer/${params.id}`,
  });

  const item = await getOnePrayer(
    params.id,
    active.journey.id,
    session.user.id,
    active.role === "MOTHER",
  );
  if (!item) notFound();

  // Who prayed, by name; the words and news under it; and the asker's first
  // name for the message a reader can send them from their own phone.
  const general = isGeneral(session.user.voice);
  const [names, updates, asker] = await Promise.all([
    prayedNames([item.id]),
    prayerUpdates(item.id, session.user.id),
    prisma.user.findUnique({ where: { id: item.authorId }, select: { name: true } }),
  ]);
  const mine = item.authorId === session.user.id;
  const card = { ...item, mine, prayedBy: names[item.id] ?? [], updateCount: updates.length };

  return (
    <>
      <SiteHeader active="prayer" />
      <main className="mx-auto max-w-shell px-6 pb-10">
        <BackLink href="/prayer">{isGeneral(session.user.voice) ? "All requests" : "All prayer"}</BackLink>
        <h1 className="sr-only">{isGeneral(session.user.voice) ? "A request" : "A prayer request"}</h1>
        <div className="mt-4 max-w-2xl">
          {/* The same card as the room, with the same hold-to-pray and the
              same controls — so somebody who arrived from a notification can
              pray for it right here rather than go looking for it again. */}
          <PrayerCard item={card} general={general} onItsPage />
          {!mine && !item.answered && (
            <div className="mt-3">
              <LetThemKnowPrayed
                askerFirst={asker?.name?.trim().split(/\s+/)[0] || "there"}
                title={item.title}
                senderFirst={session.user.name?.trim().split(/\s+/)[0] || ""}
                general={general}
              />
            </div>
          )}
          <PrayerUpdates
            requestId={item.id}
            items={updates}
            isAuthor={mine}
            answered={item.answered}
            general={general}
          />
        </div>
      </main>
    </>
  );
}
