import { prisma } from "@/lib/prisma";
import type { Role } from "@prisma/client";
import { ageLabel, earlyArrival } from "@/lib/birth";
import { moodVisibleTo } from "@/lib/data";
import { appointmentTitle } from "@/lib/appointments";
import { showLength, showWeight } from "@/lib/growth";

/**
 * What Agbebi is told about this family right now — a few short lines for
 * the live context (lib/agbebi.ts), read from the database on every message
 * and never from the phone.
 *
 * ── Who is told what ─────────────────────────────────────────────────────
 * Only what the person asking may already see in Oyun:
 *  - the children's names, sex and age: the two parents, and the circle
 *    only once she has let them see the children's pages;
 *  - appointments, jabs and the latest growth: the two parents only — a
 *    scan date and a weight are health;
 *  - her last three check-in moods: by Journey.moodAudience (the one rule,
 *    lib/data.ts moodVisibleTo), and her own to her. Never a note.
 *
 * Kept short on purpose: at most a dozen lines, a few hundred tokens.
 */
const DAY = 86_400_000;
const MAX_LINES = 12;

const fmtDay = (d: Date) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export async function agbebiFamilyContext(input: {
  userId: string;
  role: Role;
  journey: { id: string; ownerId: string; status: string; originalDueDate: Date | null; circleSeesChild: boolean; moodAudience: string };
  now?: Date;
}): Promise<string[]> {
  const { role, journey: j } = input;
  const now = input.now ?? new Date();
  // After a loss Agbebi is told of the grief, not of a schedule.
  if (j.status !== "ACTIVE") return [];
  const household = role === "MOTHER" || role === "PARTNER";
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const lines: string[] = [];

  const [children, appts, moods] = await Promise.all([
    household || j.circleSeesChild
      ? prisma.child.findMany({
          where: { journeyId: j.id },
          orderBy: [{ birthDate: "asc" }, { createdAt: "asc" }],
          take: 4,
          select: {
            id: true,
            name: true,
            sex: true,
            birthDate: true,
            ...(household
              ? {
                  growth: { orderBy: { measuredOn: "desc" as const }, take: 1, select: { measuredOn: true, weightG: true, lengthMm: true, headMm: true } },
                  jabs: {
                    where: { givenOn: null, dueOn: { gte: new Date(today.getTime() - 14 * DAY), lte: new Date(today.getTime() + 30 * DAY) } },
                    orderBy: { dueOn: "asc" as const },
                    take: 3,
                    select: { name: true, dueOn: true },
                  },
                }
              : {}),
          },
        })
      : Promise.resolve([]),
    household
      ? prisma.appointment.findMany({
          where: { journeyId: j.id, cancelledAt: null, attendedAt: null, at: { gte: today, lte: new Date(today.getTime() + 21 * DAY) } },
          orderBy: { at: "asc" },
          take: 3,
          select: { kind: true, title: true, at: true },
        })
      : Promise.resolve([]),
    role === "MOTHER" || moodVisibleTo(j.moodAudience, household ? "PARTNER" : "CIRCLE")
      ? prisma.checkIn.findMany({ where: { journeyId: j.id, userId: j.ownerId }, orderBy: { createdAt: "desc" }, take: 3, select: { mood: true, createdAt: true } })
      : Promise.resolve([]),
  ]);

  for (const c of children) {
    const born = c.birthDate && c.birthDate.getTime() <= now.getTime() ? c.birthDate : null;
    const sex = c.sex === "boy" ? "a boy" : c.sex === "girl" ? "a girl" : null;
    let age = born ? `${ageLabel(Math.floor((now.getTime() - born.getTime()) / DAY))} old` : "not yet born";
    // An early baby's milestones are read by the corrected age (lib/birth.ts).
    const early = born ? earlyArrival(j.originalDueDate, born, now) : null;
    if (early?.showCorrected && early.correctedDays >= 0) age += `, corrected age ${ageLabel(early.correctedDays)} (born early, at ${early.gestation.weeks} weeks)`;
    else if (early?.showCorrected) age += ` (born early, at ${early.gestation.weeks} weeks; corrected age starts on the due date)`;
    lines.push(`- Child: ${c.name}${sex ? `, ${sex}` : ""}, ${age}.`);
    const g = "growth" in c ? (c.growth as { measuredOn: Date; weightG: number | null; lengthMm: number | null; headMm: number | null }[])[0] : undefined;
    if (g) {
      const parts = [g.weightG ? showWeight(g.weightG, "kg") : null, g.lengthMm ? `${showLength(g.lengthMm, "cm")} long` : null, g.headMm ? `head ${showLength(g.headMm, "cm")}` : null].filter(Boolean);
      if (parts.length) lines.push(`  Last measured ${fmtDay(g.measuredOn)}: ${parts.join(", ")} (the family's own record; do not judge it against any chart).`);
    }
    const jabs = "jabs" in c ? (c.jabs as { name: string; dueOn: Date | null }[]) : [];
    if (jabs.length) lines.push(`  Jabs on their list, not yet ticked as given: ${jabs.map((x) => `${x.name}${x.dueOn ? ` (${fmtDay(x.dueOn)})` : ""}`).join("; ")}.`);
  }

  if (appts.length) lines.push(`- Coming appointments: ${appts.map((a) => `${appointmentTitle(a.kind, a.title)} on ${fmtDay(a.at)}`).join("; ")}.`);

  if (moods.length) {
    const who = role === "MOTHER" ? "Their own" : "The mother's";
    lines.push(`- ${who} last check-in moods, newest first: ${moods.map((m) => `${m.mood.toLowerCase()} (${fmtDay(m.createdAt)})`).join(", ")}. Only mention these gently, if it helps.`);
  }

  return lines.slice(0, MAX_LINES);
}
