"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { HOUR, allowAll } from "@/lib/rate-limit";
import { notify } from "@/lib/notify";
import { doulaOf } from "@/lib/doula";
import { OUTLINES, cleanRelease, starterBody } from "@/lib/doula-courses";
import { releaseCourses } from "@/lib/doula-release";
import { firstName } from "@/lib/names";

type Result = { ok: boolean; error?: string; id?: string; message?: string };

async function me() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/doula/courses");
  const doula = await doulaOf(session.user.id);
  return { userId: session.user.id, doula };
}
const NONE = { ok: false as const, error: "Set up your doula account first." };
const clean = (v: unknown, max: number) => String(v ?? "").replace(/\r\n?/g, "\n").trim().slice(0, max);

function refresh(id?: string) {
  revalidatePath("/doula/courses");
  if (id) revalidatePath(`/doula/courses/${id}`);
  revalidatePath("/doula/library");
  revalidatePath("/my-doula");
}

/**
 * A new course — blank, or from a starter outline. An outline's lessons are
 * made as drafts of headings in her library: hers to write, and sent to
 * nobody until she marks each one ready.
 */
export async function createCourse(input: { title?: string; about?: string; outline?: string }): Promise<Result> {
  const { userId, doula } = await me();
  if (!doula) return NONE;
  if (!(await allowAll([[`doula-course:${userId}`, 20, HOUR]]))) return { ok: false, error: "That is a lot of courses in an hour. Please try again later." };
  const outline = OUTLINES.find((o) => o.key === input.outline) ?? null;
  const title = clean(input.title, 140).replace(/\s+/g, " ") || outline?.title || "";
  if (!title) return { ok: false, error: "Give the course a name." };
  const about = clean(input.about, 2000) || outline?.about || null;
  const course = await prisma.$transaction(async (tx) => {
    const c = await tx.doulaCourse.create({ data: { doulaId: doula.id, title, about }, select: { id: true } });
    if (outline) {
      let position = 0;
      for (const it of outline.items) {
        const l = await tx.doulaLesson.create({
          data: { doulaId: doula.id, title: it.title, kind: "ARTICLE", body: starterBody(it.headings), draft: true },
          select: { id: true },
        });
        await tx.doulaCourseItem.create({ data: { courseId: c.id, lessonId: l.id, position: position++, release: it.release, releaseAt: it.at } });
      }
    }
    return c;
  });
  refresh(course.id);
  return { ok: true, id: course.id };
}

export async function updateCourse(id: string, input: { title?: string; about?: string }): Promise<Result> {
  const { doula } = await me();
  if (!doula) return NONE;
  const title = clean(input.title, 140).replace(/\s+/g, " ");
  if (!title) return { ok: false, error: "Give the course a name." };
  const done = await prisma.doulaCourse.updateMany({ where: { id: String(id), doulaId: doula.id }, data: { title, about: clean(input.about, 2000) || null } });
  if (!done.count) return { ok: false, error: "That course is not yours." };
  refresh(String(id));
  return { ok: true, message: "Saved." };
}

/** Put away: nothing more is released. Lessons families already have stay with them. */
export async function setCourseArchived(id: string, archived: boolean): Promise<Result> {
  const { doula } = await me();
  if (!doula) return NONE;
  await prisma.doulaCourse.updateMany({ where: { id: String(id), doulaId: doula.id }, data: { archivedAt: archived ? new Date() : null } });
  if (!archived) await releaseCourses({ courseId: String(id) }).catch(() => {});
  refresh(String(id));
  return { ok: true };
}

/** Add a lesson from her library. It reaches families when they join, until she re-times it. */
export async function addCourseItem(courseId: string, lessonId: string): Promise<Result> {
  const { doula } = await me();
  if (!doula) return NONE;
  const [course, lesson] = await Promise.all([
    prisma.doulaCourse.findFirst({ where: { id: String(courseId), doulaId: doula.id }, select: { id: true, _count: { select: { items: true } } } }),
    prisma.doulaLesson.findFirst({ where: { id: String(lessonId), doulaId: doula.id }, select: { id: true } }),
  ]);
  if (!course || !lesson) return { ok: false, error: "That isn't yours." };
  if (course._count.items >= 80) return { ok: false, error: "A course holds up to 80 lessons." };
  const exists = await prisma.doulaCourseItem.findUnique({ where: { courseId_lessonId: { courseId: course.id, lessonId: lesson.id } }, select: { id: true } });
  if (exists) return { ok: false, error: "That lesson is already in this course." };
  await prisma.doulaCourseItem.create({ data: { courseId: course.id, lessonId: lesson.id, position: course._count.items, release: "WEEK", releaseAt: 30 } });
  await releaseCourses({ courseId: course.id }).catch(() => {});
  refresh(course.id);
  return { ok: true };
}

/** When an item reaches families. Anything now due goes out at once. */
export async function setCourseItem(itemId: string, input: { release: string; releaseAt?: number | string | null }): Promise<Result> {
  const { doula } = await me();
  if (!doula) return NONE;
  const item = await prisma.doulaCourseItem.findFirst({ where: { id: String(itemId), course: { doulaId: doula.id } }, select: { id: true, courseId: true } });
  if (!item) return { ok: false, error: "That isn't yours." };
  await prisma.doulaCourseItem.update({ where: { id: item.id }, data: cleanRelease(input.release, input.releaseAt) });
  await releaseCourses({ courseId: item.courseId }).catch(() => {});
  refresh(item.courseId);
  return { ok: true, message: "Saved." };
}

/** Out of the course. The lesson stays in her library, and with families who have it. */
export async function removeCourseItem(itemId: string): Promise<Result> {
  const { doula } = await me();
  if (!doula) return NONE;
  const item = await prisma.doulaCourseItem.findFirst({ where: { id: String(itemId), course: { doulaId: doula.id } }, select: { id: true, courseId: true } });
  if (!item) return { ok: false, error: "That isn't yours." };
  await prisma.doulaCourseItem.delete({ where: { id: item.id } });
  refresh(item.courseId);
  return { ok: true };
}

/**
 * Add families to a course: only her own live families. Each is told once,
 * in their bell, and receives at once whatever is already due for where they
 * are — the rest follows as the weeks come.
 */
export async function enrolFamilies(courseId: string, linkIds: string[]): Promise<Result> {
  const { userId, doula } = await me();
  if (!doula) return NONE;
  if (!(await allowAll([[`doula-enrol:${userId}`, 200, HOUR]]))) return { ok: false, error: "Please try again later." };
  const course = await prisma.doulaCourse.findFirst({ where: { id: String(courseId), doulaId: doula.id, archivedAt: null }, select: { id: true, title: true } });
  if (!course) return { ok: false, error: "That course is not yours, or it is put away." };
  const ids = [...new Set((Array.isArray(linkIds) ? linkIds : []).map(String))].slice(0, 200);
  const links = await prisma.doulaLink.findMany({
    where: { id: { in: ids }, doulaId: doula.id, endedAt: null },
    select: { id: true, partnerSees: true, journey: { select: { memberships: { where: { role: { in: ["MOTHER", "PARTNER"] } }, select: { role: true, userId: true } } } } },
  });
  if (!links.length) return { ok: false, error: "Choose at least one family." };
  const already = new Set((await prisma.doulaEnrol.findMany({ where: { courseId: course.id, linkId: { in: links.map((l) => l.id) } }, select: { linkId: true } })).map((e) => e.linkId));
  const fresh = links.filter((l) => !already.has(l.id));
  if (!fresh.length) return { ok: true, message: "Those families are already on it." };
  await prisma.doulaEnrol.createMany({ data: fresh.map((l) => ({ courseId: course.id, linkId: l.id })), skipDuplicates: true });
  const out = await releaseCourses({ courseId: course.id, linkIds: fresh.map((l) => l.id), quiet: true });
  const first = (firstName(doula.displayName) ?? "Your doula");
  for (const l of fresh) {
    for (const m of l.journey.memberships) {
      if (m.role === "PARTNER" && !l.partnerSees) continue;
      await notify({ userId: m.userId, type: "doula", title: `${first} added you to a course`, body: course.title, href: "/my-doula" }).catch(() => {});
    }
  }
  refresh(course.id);
  return {
    ok: true,
    message: `Added ${fresh.length} ${fresh.length === 1 ? "family" : "families"}${out.released ? `; ${out.released} ${out.released === 1 ? "lesson" : "lessons"} reached them now` : ""}.`,
  };
}

/** Take a family off a course. Nothing more is released; what they have stays. */
export async function unenrolFamily(courseId: string, linkId: string): Promise<Result> {
  const { doula } = await me();
  if (!doula) return NONE;
  await prisma.doulaEnrol.deleteMany({ where: { courseId: String(courseId), linkId: String(linkId), course: { doulaId: doula.id } } });
  refresh(String(courseId));
  return { ok: true };
}
