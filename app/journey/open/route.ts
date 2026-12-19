import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ACTIVE_JOURNEY_COOKIE } from "@/lib/data";

export const dynamic = "force-dynamic";

/**
 * Open one of your journeys, then go to a page in it.
 *
 * Used by lib/journey-hop.ts when a notice links to something in a journey
 * other than the active one. The same cookie and the same membership check
 * as switchJourney (app/journey/switch-actions.ts); a route rather than a
 * server action because a page arrives here by redirect, not by a form.
 *
 * `to` must be a path on this site — never another site — or it is /journey.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const journeyId = url.searchParams.get("j") ?? "";
  const raw = url.searchParams.get("to") ?? "";
  const to = /^\/(?![/\\])/.test(raw) ? raw : "/journey";

  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.redirect(new URL(`/sign-in?callbackUrl=${encodeURIComponent(to)}`, url));
  }

  const member = journeyId
    ? await prisma.membership.findFirst({
        where: { journeyId, userId: session.user.id },
        select: { id: true },
      })
    : null;

  const res = NextResponse.redirect(new URL(member ? to : "/journey", url));
  if (member) {
    res.cookies.set(ACTIVE_JOURNEY_COOKIE, journeyId, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  return res;
}
