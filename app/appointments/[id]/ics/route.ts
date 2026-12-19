import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveMembership } from "@/lib/data";
import { appointmentTitle } from "@/lib/appointments";
import { icsFilename, toIcs } from "@/lib/invitations";

export const dynamic = "force-dynamic";

const SITE = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ?? "https://oyun.cotek.app";

/**
 * One appointment as a file the phone puts into its own calendar — the one
 * people actually look at. Unlike an invitation this is not a public link:
 * the same two people as the book, signed in, and nobody else.
 *
 * Times go out floating (see toIcs): the appointment is kept as the time on
 * the letter, and a calendar should show 09:30 wherever the phone is.
 * Only the name, the place and a link go into the file: never the notes or
 * the questions, because a calendar is often shared with a workplace.
 */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user?.id) return new Response("Sign in first.", { status: 401 });
  const active = await getActiveMembership(session.user.id);
  if (!active || (active.role !== "MOTHER" && active.role !== "PARTNER")) return new Response("Not found", { status: 404 });
  const a = await prisma.appointment.findFirst({
    where: { id: params.id, journeyId: active.journey.id, cancelledAt: null },
    select: { id: true, kind: true, title: true, at: true, hasTime: true, where: true, who: true },
  });
  if (!a) return new Response("Not found", { status: 404 });

  const name = appointmentTitle(a.kind, a.title);
  const body = toIcs({
    // Stable, so adding it again after a change updates the same entry.
    uid: `oyun-appointment-${a.id}@cotek.app`,
    prodId: "-//COTEK//Oyun//EN",
    title: name,
    at: a.at,
    hasTime: a.hasTime,
    endsAt: a.hasTime ? new Date(a.at.getTime() + 3_600_000) : null,
    where: a.where,
    description: a.who ? `Ask for ${a.who}.` : null,
    url: `${SITE}/appointments/${a.id}`,
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${icsFilename(name)}"`,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
