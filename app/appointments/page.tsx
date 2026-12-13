import type { Metadata } from "next";
import { isGeneral } from "@/lib/voice";
import { openRegistryUrl } from "@/lib/registry-db";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getActiveMembership } from "@/lib/data";
import {
  getUpcomingAppointments,
  getPastAppointments,
} from "@/lib/appointments-db";
import { SiteHeader } from "@/components/SiteHeader";
import { PageHero } from "@/components/ui/PageHero";
import { Card } from "@/components/ui/Card";
import { Verse } from "@/components/ui/Verse";
import { AppointmentBook } from "@/components/appointments/AppointmentBook";
import { DiaryBook, OwnDays, type DayRow } from "@/components/dates/DiaryBook";
import { getDiary } from "@/lib/events-db";
import { getHostInvitations } from "@/lib/invitations-db";
import { toInviteRow, toDayRow } from "@/lib/day-rows";
import { type InviteRow } from "@/components/dates/InvitePanel";

export const metadata: Metadata = {
  title: "Appointments",
  description: "Scans, checks and clinics — kept, and remembered for you.",
  robots: { index: false },
};

export default async function AppointmentsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/appointments");
  const active = await getActiveMembership(session.user.id);
  if (!active) redirect("/onboarding");

  // The appointment book is the household's. A scan date is health
  // information, and the wider circle sees it only if she names it herself on
  // the prayer wall.
  if (active.role !== "MOTHER" && active.role !== "PARTNER") {
    redirect("/journey");
  }
  // Everybody in this journey, so a surprise can be planned with one of them.
  // Names only — this is a picker, not a directory.
  const housemates = (
    await prisma.membership.findMany({
      where: { journeyId: active.journey.id },
      select: { userId: true, user: { select: { name: true, email: true } } },
    })
  ).map((m: { userId: string; user: { name: string | null; email: string | null } | null }) => ({
    userId: m.userId,
    name: m.user?.name?.trim() || m.user?.email || "Somebody",
  }));


  const [upcoming, past, diary, invitations, sharedPhotos, registryUrl] = await Promise.all([
    getUpcomingAppointments(active.journey.id, session.user.id),
    getPastAppointments(active.journey.id, session.user.id),
    getDiary(active.journey.id, session.user.id),
    getHostInvitations(active.journey.id),
    // For the invitation's picture picker. Family-only posts are excluded at
    // the query, not in the map: a photograph kept from the circle must not
    // reach a list of candidates for a page sent to strangers.
    prisma.post.findMany({
      where: {
        journeyId: active.journey.id,
        householdOnly: false,
        mediaUrls: { isEmpty: false },
      },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: { mediaUrls: true },
    }),
    // So the invitation can offer this family's own registry in one tap.
    openRegistryUrl(active.journey.id),
  ]);

  /**
   * What the invitation's picture picker offers before the camera roll.
   *
   * The same rule as the journey's own cover — see app/journey/page.tsx.
   * Videos are dropped: this becomes an <img> on the invitation and a still
   * frame in a WhatsApp preview, and neither can play one.
   */
  const coverChoices = Array.from(
    new Set(
      sharedPhotos
        .flatMap((p) => p.mediaUrls)
        .filter((u) => !/\.(mp4|m4v|mov|webm|ogg)(\?|#|$)/i.test(u)),
    ),
  ).slice(0, 18);

  const byEvent = new Map<string, InviteRow>(
    invitations.map((i) => [i.eventId, toInviteRow(i, { registryUrl })]),
  );

  const rows: DayRow[] = diary.map((d) =>
    toDayRow(d, byEvent.get(d.sourceId) ?? null),
  );

  // For the "start from" buttons on a new day: the baby's name and, once
  // recorded, the birth — so a naming ceremony lands on the eighth day.
  const birth = await prisma.milestone.findFirst({
    where: { journeyId: active.journey.id, kind: "BIRTH" },
    orderBy: { occurredAt: "desc" },
    select: { occurredAt: true },
  });
  // How Oyun speaks to this reader — see lib/voice.ts.
  const general = isGeneral(session.user.voice);
  const preset = { babyName: active.journey.babyName, birthISO: birth?.occurredAt.toISOString() ?? null, general };

  return (
    <>
      <SiteHeader active="appointments" />
      <main className="mx-auto max-w-shell px-6 pb-10">
        <PageHero
          eyebrow="Your dates"
          title="Every day that is coming, and what to ask when you get there."
          lede="Scans, checks and clinics — with the questions you mean to ask written down before you walk in. And the days you arrange yourself: a class, a shower, a morning with the other mothers, which you can send a link to. You will be reminded the day before, and on the morning itself when there is a time."
        />

        {/* ── Three parts, in the order the questions get asked ──────────
            The month first, because "what is that week like" is the question
            a calendar exists to answer, and both kinds of day are on it.
            Then the two kinds, each in its own place with its own name: the
            ones she is called to, and the ones she arranges. Holding both in
            one list was what made people ask which was which. */}
        <Card className="mt-8 p-8">
          <DiaryBook rows={rows} canEdit preset={preset} />
        </Card>

        <Card className="mt-6 p-8">
          <h2 className="font-serif text-2xl text-ink">Appointments</h2>
          <p className="prose-serif-xs mb-5 mt-1.5 text-muted">
            Scans, checks, tests and clinics — the days somebody else set, with
            the questions you mean to ask written down before you walk in.
          </p>
          <AppointmentBook upcoming={upcoming} past={past} general={general} />
        </Card>

        <Card className="mt-6 p-8">
          <OwnDays days={rows} canEdit housemates={housemates} coverChoices={coverChoices} preset={preset} />
        </Card>

        <div className="mt-6 rounded-2xl border border-border bg-surface/60 p-6">
          <p className="font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
            About the reminders
          </p>
          <ul className="mt-2 space-y-1.5 prose-serif-xs text-muted">
            <li>
              <span className="text-ink">The day before</span>, for everything —
              the one that actually saves a morning.
            </li>
            <li>
              <span className="text-ink">On the morning</span>, only when the
              letter gave a time — at the hour you chose for your morning note,
              in your own time zone. Otherwise there is nothing useful to add.
            </li>
            <li>
              <span className="text-ink">A week ahead</span>, only for scans,
              consultants and classes — the ones that may need time off, a lift,
              or somebody to sit with the children.
            </li>
            <li>
              Three at most, and usually two. Push and email both, unless you
              have turned email off in settings. Move a date and its reminders
              start again from the new one.
            </li>
            <li>
              Only you and whoever is walking beside you are told. Nobody else
              in the circle sees any of this.
            </li>
          </ul>
        </div>

        {!general && (
          <div className="mt-8">
            <Verse
              text="Commit your deeds to the LORD, and your plans shall succeed."
              reference="Proverbs 16:3"
            />
          </div>
        )}
      </main>
    </>
  );
}
