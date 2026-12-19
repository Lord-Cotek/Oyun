"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { getActiveMembership } from "@/lib/data";
import { notify } from "@/lib/notify";
import { NUDGE_CAP, NUDGE_TEXT_MAX, parseWhen } from "@/lib/nudges";
import { wordPath } from "@/lib/open-item";
import { onceNotice } from "@/lib/once-notice";
import {
  localDayOf,
  startOfLocalDay,
  supportRecipients,
  SUPPORT_WORD_MAX,
  type SupportKind,
} from "@/lib/support-notes";

async function requireMember() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/journey");
  const active = await getActiveMembership(session.user.id);
  if (!active) redirect("/onboarding");
  return { userId: session.user.id, journeyId: active.journey.id, role: active.role };
}

export type SupportTo = "her" | "him" | "both";
export type SupportResult = { ok: true; done: boolean } | { ok: false; error: string };

/**
 * "I prayed for her" / "I reached out", for one person or both.
 *
 * Each tap ON writes a SupportNote per recipient (one per giver, recipient,
 * kind and the giver's local day) and keeps SupportDay for the streak. The
 * recipient is told only the first time that note exists that day: the old
 * toggle pushed again every time somebody tapped off and on, so a slip of the
 * thumb sent her "Ada prayed for you today" three times. OnceNotice remembers
 * the notice even after an undo deletes the note.
 *
 * Who it can go to depends on who is giving: the circle chooses her, her
 * husband, or both; her husband gives to her; she gives to him.
 */
export async function markSupport(
  kind: "prayed" | "reachedOut",
  opts: { to?: SupportTo; text?: string; undo?: boolean } = {},
): Promise<SupportResult> {
  const { userId, journeyId, role } = await requireMember();
  const me = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, voice: true, timeZone: true },
  });
  const day = localDayOf(me?.timeZone);
  const noteKind: SupportKind = kind === "prayed" ? "PRAYED" : "REACHED_OUT";
  const flagOff = kind === "prayed" ? { prayed: false } : { reachedOut: false };
  const flagOn = kind === "prayed" ? { prayed: true } : { reachedOut: true };

  if (opts.undo) {
    await prisma.supportNote.deleteMany({ where: { journeyId, fromId: userId, kind: noteKind, day } }).catch(() => {});
    await prisma.supportDay.updateMany({ where: { journeyId, userId, day }, data: flagOff });
    revalidatePath("/journey");
    return { ok: true, done: false };
  }

  const text = (opts.text ?? "").trim().slice(0, SUPPORT_WORD_MAX) || null;
  const { mother, partners } = await supportRecipients(journeyId);
  let toIds: string[] = [];
  if (role === "MOTHER") toIds = partners.map((p) => p.id);
  else if (role === "PARTNER") toIds = mother ? [mother.id] : [];
  else {
    const to = opts.to ?? "her";
    if ((to === "her" || to === "both") && mother) toIds.push(mother.id);
    if (to === "him" || to === "both") toIds.push(...partners.map((p) => p.id));
  }
  toIds = [...new Set(toIds)].filter((id) => id !== userId);
  if (toIds.length === 0) return { ok: false, error: "There's nobody to send this to yet." };

  // The streak and the weekly "prayed for her" count are about her; her own
  // prayers for him are kept as notes only, or she would count towards them.
  if (role !== "MOTHER") {
    await prisma.supportDay.upsert({
      where: { journeyId_userId_day: { journeyId, userId, day } },
      create: { journeyId, userId, day, ...flagOn },
      update: flagOn,
    });
  }

  const who = me?.name?.trim().split(/\s+/)[0] || "Someone in your circle";
  // Say what they actually did. Someone who chose Oyun without religious
  // content tapped "I held her in mind", not "I prayed" — so she is told
  // that, whichever voice she reads in (lib/voice.ts).
  const held = me?.voice === "GENERAL";
  for (const toId of toIds) {
    const where = { journeyId_fromId_toId_kind_day: { journeyId, fromId: userId, toId, kind: noteKind, day } };
    const existing = await prisma.supportNote.findUnique({ where, select: { id: true } });
    if (existing) {
      // A word added later is kept, but she is not told twice in a day.
      if (text) await prisma.supportNote.update({ where, data: { text } });
      continue;
    }
    await prisma.supportNote.create({ data: { journeyId, fromId: userId, toId, kind: noteKind, text, day } });
    const dayKey = day.toISOString().slice(0, 10);
    if (!(await onceNotice(toId, `support:${journeyId}:${userId}:${noteKind}:${dayKey}`))) continue;
    const title =
      kind === "prayed"
        ? held
          ? `${who} is holding you in mind today.`
          : `${who} prayed for you today.`
        : `${who} reached out to you today.`;
    await notify({
      userId: toId,
      type: kind === "prayed" ? "prayer" : "reached_out",
      title,
      body: text ?? undefined,
      // In the reader's own voice — lib/voice.ts. The same act, plainly named.
      plain: kind === "prayed" ? { title: `${who} is holding you in mind today.`, body: text ?? undefined } : undefined,
      href: "/journey#support-today",
    });
  }

  revalidatePath("/journey");
  return { ok: true, done: true };
}

/**
 * "Thank you" to somebody who prayed for you or reached out today: every
 * note from them to you today is marked thanked, and they are told once.
 */
export async function thankSupport(fromId: string): Promise<{ ok: boolean }> {
  const { userId, journeyId } = await requireMember();
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, timeZone: true } });
  const since = startOfLocalDay(me?.timeZone);
  const giver = String(fromId).slice(0, 40);
  const notes = await prisma.supportNote.findMany({
    where: { journeyId, toId: userId, fromId: giver, createdAt: { gte: since }, thankedAt: null },
    select: { id: true, kind: true },
  });
  if (notes.length === 0) return { ok: true };
  await prisma.supportNote.updateMany({
    where: { id: { in: notes.map((n) => n.id) } },
    data: { thankedAt: new Date() },
  });
  const who = me?.name?.trim().split(/\s+/)[0] || "She";
  const prayed = notes.some((n) => n.kind === "PRAYED");
  await notify({
    userId: giver,
    type: "support_thanks",
    title: prayed ? `${who} says thank you for praying.` : `${who} says thank you for reaching out.`,
    plain: { title: prayed ? `${who} says thank you for thinking of them.` : `${who} says thank you for reaching out.` },
    href: "/journey",
  });
  revalidatePath("/journey");
  return { ok: true };
}

/** Mark one of this week's nudges as done. */
export async function completeNudge(nudgeId: string) {
  const { userId } = await requireMember();
  // Only the nudge's owner can complete it.
  await prisma.nudge.updateMany({
    where: { id: nudgeId, userId, doneAt: null },
    data: { doneAt: new Date() },
  });
  revalidatePath("/journey");
}

/**
 * Set a reminder for yourself.
 *
 * These are nobody else's business: "ring her mum about Saturday", "order the
 * car seat". Only the person who set it ever sees it or is told about it —
 * which is what separates this from the appointment book, where the whole
 * household is reminded of a date you all have to be at.
 */
export async function setNudge(
  formData: FormData,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { userId, journeyId } = await requireMember();

  const text = String(formData.get("text") ?? "").trim();
  if (!text) return { ok: false, error: "Write what you want to remember." };
  if (text.length > NUDGE_TEXT_MAX) {
    return { ok: false, error: "Keep it to a line — it is a nudge, not a note." };
  }

  const when = String(formData.get("when") ?? "").trim();
  const dueAt = parseWhen(when);
  if (!dueAt) return { ok: false, error: "Choose a day." };

  const open = await prisma.nudge.count({ where: { journeyId, userId, doneAt: null } });
  if (open >= NUDGE_CAP) {
    return {
      ok: false,
      error: `That's ${NUDGE_CAP} already waiting. Tick one off before adding another.`,
    };
  }

  await prisma.nudge.create({ data: { journeyId, userId, text, dueAt } });
  revalidatePath("/journey");
  return { ok: true };
}

/** Drop a reminder you no longer want. Ticking it off is the usual way out. */
export async function dropNudge(nudgeId: string) {
  const { userId } = await requireMember();
  await prisma.nudge.deleteMany({ where: { id: nudgeId, userId } });
  revalidatePath("/journey");
}

/** A supporter sends a word of encouragement TO the mother (the one carrying the child). */
export async function sendEncouragement(formData: FormData) {
  const { userId, journeyId } = await requireMember();
  const body = String(formData.get("body") ?? "").trim();
  const verseRef = String(formData.get("verseRef") ?? "").trim() || null;
  if (!body) throw new Error("Write a few words first.");
  if (body.length > 1000) throw new Error("That's a little long — keep it short and warm.");

  const encouragement = await prisma.encouragement.create({
    data: { journeyId, authorId: userId, body, verseRef },
  });

  // Encouragements are FOR the mother. Notify only the journey owner (and only
  // when someone other than her wrote it) — supporters never receive these.
  const [journey, actor] = await Promise.all([
    prisma.journey.findUnique({ where: { id: journeyId }, select: { ownerId: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
  ]);
  if (journey && journey.ownerId !== userId) {
    const who = actor?.name?.trim() || "Someone in your circle";
    const preview = body.length > 140 ? `${body.slice(0, 140)}…` : body;
    await notify({
      userId: journey.ownerId,
      type: "encouragement",
      title: `${who} sent you a word of encouragement.`,
      body: preview,
      href: wordPath(encouragement.id),
      email: true,
    });
  }

  revalidatePath("/journey");
  revalidatePath("/care");
}

/**
 * Change a reminder of your own: its words, its day.
 * Only yours — the same rule as ticking it off or removing it.
 */
export async function editNudge(formData: FormData): Promise<{ ok: true } | { ok: false; error: string }> {
  const { userId } = await requireMember();
  const id = String(formData.get("id") ?? "");
  const text = String(formData.get("text") ?? "").trim();
  if (!text) return { ok: false, error: "Write what you want to remember." };
  if (text.length > NUDGE_TEXT_MAX) return { ok: false, error: "Keep it to a line — it is a nudge, not a note." };
  const dueAt = parseWhen(String(formData.get("when") ?? "").trim());
  if (!dueAt) return { ok: false, error: "Choose a day." };
  // A new day means it should be told again on that day.
  const r = await prisma.nudge.updateMany({
    where: { id, userId, doneAt: null },
    data: { text, dueAt, remindedAt: null },
  });
  if (r.count === 0) return { ok: false, error: "That reminder is no longer here." };
  revalidatePath("/journey");
  return { ok: true };
}

/** Not today: move it on by a day or a week, and it will be told again then. */
export async function snoozeNudge(id: string, days: 1 | 7): Promise<void> {
  const { userId } = await requireMember();
  if (days !== 1 && days !== 7) return;
  const r = await prisma.nudge.findFirst({ where: { id, userId, doneAt: null }, select: { dueAt: true } });
  if (!r) return;
  const base = parseWhen("today")!;
  const from = r.dueAt.getTime() > base.getTime() ? r.dueAt : base;
  await prisma.nudge.updateMany({
    where: { id, userId, doneAt: null },
    data: { dueAt: new Date(from.getTime() + days * 86_400_000), remindedAt: null },
  });
  revalidatePath("/journey");
}
