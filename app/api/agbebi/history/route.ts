import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveMembership } from "@/lib/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** What the chat shows on opening: the last few turns, enough to pick up from. */
const SHOW = 30;
/** What is kept at all, per person and journey. Older turns are let go. */
const KEEP = 200;

/**
 * One person's conversation with Agbebi in the journey in view — theirs
 * alone. Not her partner's, not the circle's: each person's chat is their
 * own, whoever's journey it is.
 */
async function mine() {
  const session = await auth();
  if (!session?.user?.id) return null;
  const active = await getActiveMembership(session.user.id);
  if (!active) return null;
  return { userId: session.user.id, journeyId: active.journey.id };
}

export async function GET() {
  const a = await mine();
  if (!a) return NextResponse.json({ messages: [] }, { status: 401 });
  const rows = await prisma.agbebiMessage.findMany({
    where: { userId: a.userId, journeyId: a.journeyId },
    orderBy: { createdAt: "desc" },
    take: SHOW,
    select: { role: true, content: true },
  });
  // Tidy as we read: beyond KEEP, the oldest go. Best-effort.
  prisma.agbebiMessage
    .findMany({ where: { userId: a.userId, journeyId: a.journeyId }, orderBy: { createdAt: "desc" }, skip: KEEP, select: { id: true } })
    .then((old) => (old.length ? prisma.agbebiMessage.deleteMany({ where: { id: { in: old.map((o) => o.id) } } }) : null))
    .catch(() => {});
  // A history that starts with an answer reads oddly; start on a question.
  const list = rows.reverse();
  while (list.length && list[0].role !== "user") list.shift();
  return NextResponse.json(
    { messages: list.map((r) => ({ role: r.role === "assistant" ? "assistant" : "user", content: r.content })) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** "Start afresh": every message of this person's in this journey, gone. */
export async function DELETE() {
  const a = await mine();
  if (!a) return NextResponse.json({ ok: false }, { status: 401 });
  await prisma.agbebiMessage.deleteMany({ where: { userId: a.userId, journeyId: a.journeyId } });
  return NextResponse.json({ ok: true });
}
