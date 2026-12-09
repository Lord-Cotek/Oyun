"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { HOUR, allowAll } from "@/lib/rate-limit";
import { notify } from "@/lib/notify";
import { doulaOf } from "@/lib/doula";
import { releaseCourses } from "@/lib/doula-release";
import { NOTE_MAX, cleanLesson, faithFold, lessonNotice, lessonVisibleTo } from "@/lib/doula-lessons";
import { firstName } from "@/lib/names";

type Result = { ok: boolean; error?: string; id?: string; message?: string };

async function me() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/doula/library");
  const doula = await doulaOf(session.user.id);
  return { userId: session.user.id, doula };
}

const NONE = { ok: false as const, error: "Set up your doula account first." };

function refresh(id?: string) {
  revalidatePath("/doula/library");
  if (id) revalidatePath(`/doula/library/${id}`);
  revalidatePath("/my-doula");
}

export async function createLesson(input: Record<string, unknown>): Promise<Result> {
  const { userId, doula } = await me();
  if (!doula) return NONE;
  if (!(await allowAll([[`doula-lesson:${userId}`, 60, HOUR]]))) return { ok: false, error: "That is a lot of lessons in an hour. Please try again later." };
  const c = cleanLesson(input);
  if (!c.ok) return c;
  const l = await prisma.doulaLesson.create({ data: { doulaId: doula.id, ...c.data }, select: { id: true } });
  refresh(l.id);
  return { ok: true, id: l.id };
}

/** Editing a lesson changes it for every family that has it — it is one lesson. */
export async function updateLesson(id: string, input: Record<string, unknown>): Promise<Result> {
  const { doula } = await me();
  if (!doula) return NONE;
  const c = cleanLesson(input);
  if (!c.ok) return c;
  // A lesson families already have can't go back to being a draft.
  if (c.data.draft && (await prisma.doulaSend.count({ where: { lessonId: String(id) } })) > 0) c.data.draft = false;
  const done = await prisma.doulaLesson.updateMany({ where: { id: String(id), doulaId: doula.id }, data: c.data });
  if (!done.count) return { ok: false, error: "That lesson is not yours to change." };
  refresh(String(id));
  // Ready now? Anything a course was holding back for it goes out.
  if (!c.data.draft) await releaseCourses({ lessonId: String(id) }).catch(() => {});
  return { ok: true, id: String(id), message: "Saved." };
}

/** Put a lesson away, or bring it back. Families who have it keep it either way. */
export async function setLessonArchived(id: string, archived: boolean): Promise<Result> {
  const { doula } = await me();
  if (!doula) return NONE;
  await prisma.doulaLesson.updateMany({ where: { id: String(id), doulaId: doula.id }, data: { archivedAt: archived ? new Date() : null } });
  refresh(String(id));
  return { ok: true };
}

/**
 * Send a lesson to families. Only to her own live families; a family that
 * already has it is passed over rather than told twice. Each person it is
 * for hears about it in their bell, in their own words: a lesson folded for
 * them (faith content, and they chose Oyun without) does not have its title
 * said aloud.
 */
export async function sendLesson(input: { lessonId: string; linkIds: string[]; note?: string }): Promise<Result> {
  const { userId, doula } = await me();
  if (!doula) return NONE;
  if (!(await allowAll([[`doula-send:${userId}`, 300, HOUR]]))) return { ok: false, error: "That is a lot of sending in an hour. Please try again later." };
  const lesson = await prisma.doulaLesson.findFirst({ where: { id: String(input.lessonId), doulaId: doula.id }, select: { id: true, title: true, audience: true, faith: true, draft: true } });
  if (!lesson) return { ok: false, error: "That lesson is not yours." };
  if (lesson.draft) return { ok: false, error: "Finish writing it first: untick “Still writing”." };
  const ids = [...new Set(Array.isArray(input.linkIds) ? input.linkIds.map(String) : [])].slice(0, 200);
  const links = await prisma.doulaLink.findMany({
    where: { id: { in: ids }, doulaId: doula.id, endedAt: null },
    select: {
      id: true,
      partnerSees: true,
      journey: { select: { memberships: { where: { role: { in: ["MOTHER", "PARTNER"] } }, select: { role: true, user: { select: { id: true, voice: true } } } } } },
    },
  });
  if (links.length === 0) return { ok: false, error: "Choose at least one family." };
  const note = String(input.note ?? "").replace(/\r\n?/g, "\n").trim().slice(0, NOTE_MAX) || null;
  const already = new Set(
    (await prisma.doulaSend.findMany({ where: { lessonId: lesson.id, linkId: { in: links.map((l) => l.id) } }, select: { linkId: true } })).map((s) => s.linkId),
  );
  const fresh = links.filter((l) => !already.has(l.id));
  if (fresh.length) {
    await prisma.doulaSend.createMany({ data: fresh.map((l) => ({ lessonId: lesson.id, linkId: l.id, note })) });
    const first = (firstName(doula.displayName) ?? "Your doula");
    for (const l of fresh) {
      for (const m of l.journey.memberships) {
        if (!lessonVisibleTo(lesson.audience, m.role, l.partnerSees)) continue;
        const words = lessonNotice(first, lesson.title, faithFold(lesson.faith, m.user.voice));
        await notify({ userId: m.user.id, type: "doula", title: words.title, body: words.body, href: `/my-doula/lesson/${lesson.id}` });
      }
    }
  }
  refresh(lesson.id);
  return {
    ok: true,
    message:
      fresh.length === 0
        ? "Those families already have it."
        : `Sent to ${fresh.length} ${fresh.length === 1 ? "family" : "families"}${already.size ? `; ${already.size} already had it` : ""}.`,
  };
}
