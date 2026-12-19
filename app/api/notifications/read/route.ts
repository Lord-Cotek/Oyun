import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { setNativeBadge } from "@/lib/fcm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Marks the current user's notifications read: one, when the body names it
 * (`{ "id": "…" }` — the one they just tapped), otherwise all of them ("Mark
 * all read"). Opening the bell no longer reads everything in it; a notice is
 * read when it is opened.
 */
export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  const userId = session.user.id;
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
  const one = typeof body?.id === "string" ? body.id.slice(0, 40) : null;

  const r = await prisma.notification.updateMany({
    where: { userId, readAt: null, ...(one ? { id: one } : {}) },
    data: { readAt: new Date() },
  });
  // The number on the iPhone icon follows the bell, only when something changed.
  let unread = 0;
  if (r.count > 0) {
    unread = one ? await prisma.notification.count({ where: { userId, readAt: null } }) : 0;
    await setNativeBadge(userId, unread);
  } else {
    unread = await prisma.notification.count({ where: { userId, readAt: null } });
  }

  return NextResponse.json({ ok: true, unread });
}
