"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { HOUR, MINUTE, allowAll } from "@/lib/rate-limit";
import { notify } from "@/lib/notify";
import { doulaAccess } from "@/lib/doula";
import { VISIT_MAX, cleanMessage, cleanVisitDay, messageNotice } from "@/lib/doula-rules";
import { firstName } from "@/lib/names";

type Result = { ok: boolean; error?: string; message?: string };
const GONE = { ok: false as const, error: "This family is no longer linked to you." };

async function who() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/doula");
  return session.user.id;
}

function refresh(linkId: string) {
  revalidatePath(`/doula/f/${linkId}`);
  revalidatePath("/doula");
  revalidatePath("/my-doula");
  revalidatePath(`/my-doula/messages/${linkId}`);
}

/** A message from the doula to a family she works with. The family is told there is one, not what it says. */
export async function sendDoulaMessage(linkId: string, body: string): Promise<Result> {
  const userId = await who();
  const link = await doulaAccess(userId, String(linkId));
  if (!link) return GONE;
  if (!(await allowAll([[`doula-msg:${userId}`, 20, MINUTE], [`doula-msg-h:${userId}`, 300, HOUR]]))) return { ok: false, error: "That is a lot of messages. Please wait a moment." };
  const text = cleanMessage(body);
  if (!text) return { ok: false, error: "Write something first." };
  await prisma.doulaMessage.create({ data: { linkId: link.id, fromId: userId, fromDoula: true, body: text } });
  await prisma.doulaRead.upsert({ where: { linkId_userId: { linkId: link.id, userId } }, create: { linkId: link.id, userId }, update: { readAt: new Date() } });
  const family = await prisma.membership.findMany({ where: { journeyId: link.journey.id, role: { in: ["MOTHER", "PARTNER"] } }, select: { role: true, userId: true } });
  const first = (firstName(link.doula.displayName) ?? "Your doula");
  for (const m of family) {
    if (m.role === "PARTNER" && !link.partnerSees) continue;
    const w = messageNotice(first);
    await notify({ userId: m.userId, type: "doula", title: w.title, body: w.body, href: `/my-doula/messages/${link.id}` }).catch(() => {});
  }
  refresh(link.id);
  return { ok: true };
}

/**
 * A visit note: the day, what happened, and whether the family may read it.
 * Sharing it tells the family once; changing a shared note does not ring
 * again.
 */
export async function saveVisit(input: { linkId: string; id?: string; day: string; body: string; share: boolean }): Promise<Result> {
  const userId = await who();
  const link = await doulaAccess(userId, String(input.linkId));
  if (!link) return GONE;
  if (!(await allowAll([[`doula-visit:${userId}`, 60, HOUR]]))) return { ok: false, error: "Please try again later." };
  const day = cleanVisitDay(input.day);
  if (!day) return { ok: false, error: "Choose the day of the visit." };
  const body = cleanMessage(input.body, VISIT_MAX);
  if (!body) return { ok: false, error: "Write the note first." };
  let wasShared = false;
  if (input.id) {
    const v = await prisma.doulaVisit.findFirst({ where: { id: String(input.id), linkId: link.id }, select: { id: true, sharedAt: true } });
    if (!v) return { ok: false, error: "That note isn't here." };
    wasShared = !!v.sharedAt;
    await prisma.doulaVisit.update({ where: { id: v.id }, data: { day, body, sharedAt: input.share ? v.sharedAt ?? new Date() : null } });
  } else {
    await prisma.doulaVisit.create({ data: { linkId: link.id, day, body, sharedAt: input.share ? new Date() : null } });
  }
  if (input.share && !wasShared) {
    const family = await prisma.membership.findMany({ where: { journeyId: link.journey.id, role: { in: ["MOTHER", "PARTNER"] } }, select: { role: true, userId: true } });
    const first = (firstName(link.doula.displayName) ?? "Your doula");
    for (const m of family) {
      if (m.role === "PARTNER" && !link.partnerSees) continue;
      await notify({ userId: m.userId, type: "doula", title: `${first} shared a note from her visit`, body: "Open Oyun to read it.", href: "/my-doula#visits" }).catch(() => {});
    }
  }
  refresh(link.id);
  return { ok: true, message: input.share ? "Saved and shared with the family." : "Saved. Only you can see it." };
}

export async function deleteVisit(linkId: string, id: string): Promise<Result> {
  const userId = await who();
  const link = await doulaAccess(userId, String(linkId));
  if (!link) return GONE;
  await prisma.doulaVisit.deleteMany({ where: { id: String(id), linkId: link.id } });
  refresh(link.id);
  return { ok: true };
}
