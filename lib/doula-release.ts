import { prisma } from "@/lib/prisma";
import { notify } from "@/lib/notify";
import { classNotice, classWhen, familyPosition, isReleased } from "@/lib/doula-courses";
import { faithFold, lessonNotice, lessonVisibleTo } from "@/lib/doula-lessons";
import type { Budget } from "@/lib/cron-run";
import { firstName } from "@/lib/names";

/**
 * Course lessons reaching families — see lib/doula-courses.ts.
 *
 * Each due item becomes an ordinary send, made one at a time so a send that
 * already exists (sent by hand, or by an earlier run) is simply passed over:
 * running this twice, or from two places at once, releases nothing twice.
 * Called by the daily run, when a family joins a course, and when she marks
 * a lesson ready or re-times an item — so "at week 32" means week 32, not
 * the next morning after it.
 *
 * Only live links, only courses not put away, only lessons that are not
 * drafts or put away.
 */
export async function releaseCourses(
  opts: { linkIds?: string[]; courseId?: string; lessonId?: string; quiet?: boolean; budget?: Budget } = {},
): Promise<{ released: number; told: number }> {
  const enrols = await prisma.doulaEnrol.findMany({
    where: {
      ...(opts.linkIds ? { linkId: { in: opts.linkIds } } : {}),
      ...(opts.courseId ? { courseId: opts.courseId } : {}),
      ...(opts.lessonId ? { course: { items: { some: { lessonId: opts.lessonId } } } } : {}),
      link: { endedAt: null },
      course: { archivedAt: null },
    },
    take: 2000,
    select: {
      linkId: true,
      course: {
        select: {
          id: true,
          title: true,
          doula: { select: { displayName: true } },
          items: {
            where: { lesson: { draft: false, archivedAt: null } },
            select: { release: true, releaseAt: true, lesson: { select: { id: true, title: true, audience: true, faith: true } } },
          },
        },
      },
      link: {
        select: {
          partnerSees: true,
          journey: {
            select: {
              dueDate: true,
              status: true,
              memberships: { where: { role: { in: ["MOTHER", "PARTNER"] } }, select: { role: true, user: { select: { id: true, voice: true } } } },
            },
          },
        },
      },
    },
  });

  let released = 0;
  let told = 0;
  const now = new Date();
  for (const e of enrols) {
    if (opts.budget?.out()) {
      opts.budget.stopped();
      break;
    }
    const pos = familyPosition(e.link.journey.dueDate, e.link.journey.status, now);
    const due = e.course.items.filter((i) => isReleased(i.release, i.releaseAt, pos));
    if (!due.length) continue;
    const have = new Set(
      (await prisma.doulaSend.findMany({ where: { linkId: e.linkId, lessonId: { in: due.map((i) => i.lesson.id) } }, select: { lessonId: true } })).map((s) => s.lessonId),
    );
    const fresh: (typeof due)[number]["lesson"][] = [];
    for (const i of due) {
      if (have.has(i.lesson.id)) continue;
      try {
        await prisma.doulaSend.create({ data: { lessonId: i.lesson.id, linkId: e.linkId, courseId: e.course.id } });
        fresh.push(i.lesson);
        released++;
      } catch (err) {
        // Already there — another run got to it first. Anything else is real.
        if ((err as { code?: string })?.code !== "P2002") throw err;
      }
    }
    if (!fresh.length || opts.quiet) continue;
    const first = (firstName(e.course.doula.displayName) ?? "Your doula");
    for (const m of e.link.journey.memberships) {
      const mine = fresh.filter((l) => lessonVisibleTo(l.audience, m.role, e.link.partnerSees));
      if (!mine.length) continue;
      const words =
        mine.length === 1
          ? lessonNotice(first, mine[0].title, faithFold(mine[0].faith, m.user.voice))
          : { title: `${first} shared ${mine.length} lessons with you`, body: `From “${e.course.title}”` };
      await notify({ userId: m.user.id, type: "doula", title: words.title, body: words.body, href: mine.length === 1 ? `/my-doula/lesson/${mine[0].id}` : "/my-doula" }).catch(() => {});
      told++;
    }
  }
  return { released, told };
}

/**
 * A reminder for each class starting in the next day, to the families going
 * and only them. Each class is claimed before anyone is told (an update that
 * succeeds only while it is unclaimed), so the hourly run, a retry or two
 * runs at once remind nobody twice. Moving a class unclaims it.
 */
export async function remindDoulaClasses(now: Date = new Date()): Promise<{ classes: number; told: number }> {
  const due = await prisma.doulaClass.findMany({
    where: { cancelledAt: null, remindedAt: null, startsAt: { gt: new Date(now.getTime() + 2 * 3_600_000), lte: new Date(now.getTime() + 26 * 3_600_000) } },
    take: 200,
    select: { id: true },
  });
  let classes = 0;
  let told = 0;
  for (const { id } of due) {
    const claimed = await prisma.doulaClass.updateMany({ where: { id, remindedAt: null, cancelledAt: null }, data: { remindedAt: now } });
    if (!claimed.count) continue;
    classes++;
    const k = await prisma.doulaClass.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        startsAt: true,
        faith: true,
        audience: true,
        doula: { select: { displayName: true } },
        seats: {
          where: { answer: "YES", link: { endedAt: null } },
          select: {
            link: {
              select: {
                partnerSees: true,
                journey: { select: { memberships: { where: { role: { in: ["MOTHER", "PARTNER"] } }, select: { role: true, user: { select: { id: true, voice: true, timeZone: true } } } } } },
              },
            },
          },
        },
      },
    });
    if (!k) continue;
    const first = (firstName(k.doula.displayName) ?? "Your doula");
    for (const s of k.seats) {
      for (const m of s.link.journey.memberships) {
        if (!lessonVisibleTo(k.audience, m.role, s.link.partnerSees)) continue;
        const w = classNotice(first, "reminder", k.title, classWhen(k.startsAt, m.user.timeZone || "UTC"), faithFold(k.faith, m.user.voice));
        await notify({ userId: m.user.id, type: "doula", title: w.title, body: w.body, href: `/my-doula#class-${k.id}` }).catch(() => {});
        told++;
      }
    }
  }
  return { classes, told };
}
