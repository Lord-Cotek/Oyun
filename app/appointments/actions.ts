"use server";

import { redirect } from "next/navigation";
import { appointmentPath, prayerPath } from "@/lib/open-item";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { getActiveMembership } from "@/lib/data";
import { notify } from "@/lib/notify";
import {
  toKind,
  appointmentTitle,
  whenLabel,
  TITLE_MAX,
  TEXT_MAX,
} from "@/lib/appointments";

export type AppointmentResult = { ok: boolean; error?: string };

/**
 * The appointment book belongs to the household — the mother and whoever is
 * walking beside her. A scan date is health information, and the wider circle
 * of relatives and friends has no business with it unless she chooses to name
 * it on the prayer wall herself.
 */
async function requireHousehold() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/appointments");
  const active = await getActiveMembership(session.user.id);
  if (!active) redirect("/onboarding");
  if (active.role !== "MOTHER" && active.role !== "PARTNER") {
    redirect("/journey");
  }
  return { userId: session.user.id, active };
}

/**
 * Tell the other half of the household about a change, once. Whoever made
 * it already knows. Only the name and the day go in the words — never the
 * outcome itself, because a lock screen is read over shoulders; the
 * appointment opens on a tap.
 */
async function tellTheOther(journeyId: string, userId: string, title: string, href: string) {
  const others = await prisma.membership.findMany({
    where: { journeyId, userId: { not: userId }, role: { in: ["MOTHER", "PARTNER"] } },
    select: { userId: true },
  });
  for (const o of others) {
    await notify({ userId: o.userId, type: "appointment", title, href, journeyId }).catch(() => {});
  }
}

/** "Sam" — the first name of whoever made the change, for the other's notice. */
async function firstName(userId: string): Promise<string> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  return u?.name?.trim().split(/\s+/)[0] || "Your partner";
}

function refresh() {
  revalidatePath("/appointments");
  revalidatePath("/journey");
}

/**
 * Read a date, and an hour if one was given.
 *
 * Stored as UTC from the wall-clock values typed in, so what somebody enters
 * is exactly what they later read back. A hospital letter says "Tuesday at
 * 09:30" — it does not mean 09:30 in a timezone, it means the time written on
 * the letter, and shifting that by an offset would be actively harmful.
 */
function readWhen(
  rawDate: string,
  rawTime: string,
): { at: Date; hasTime: boolean } | null {
  const date = rawDate.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const time = rawTime.trim();
  const hasTime = /^\d{2}:\d{2}$/.test(time);
  const at = new Date(`${date}T${hasTime ? time : "00:00"}:00.000Z`);
  if (Number.isNaN(at.getTime())) return null;
  return { at, hasTime };
}

export async function addAppointment(
  formData: FormData,
): Promise<AppointmentResult> {
  const { userId, active } = await requireHousehold();

  const when = readWhen(
    String(formData.get("date") ?? ""),
    String(formData.get("time") ?? ""),
  );
  if (!when) return { ok: false, error: "Give the date it is on." };

  const kind = toKind(formData.get("kind"));
  const text = (k: string, max = TEXT_MAX) =>
    String(formData.get(k) ?? "").trim().slice(0, max) || null;

  const appt = await prisma.appointment.create({
    data: {
      journeyId: active.journey.id,
      createdById: userId,
      kind,
      title: text("title", TITLE_MAX),
      at: when.at,
      hasTime: when.hasTime,
      where: text("where", 200),
      who: text("who", 200),
      notes: text("notes"),
      questions: text("questions"),
    },
    select: { id: true, kind: true, title: true, at: true, hasTime: true },
  });

  // Tell the other half of the household, once. Whoever typed it in already
  // knows, and does not need telling about their own keystrokes.
  const others = await prisma.membership.findMany({
    where: {
      journeyId: active.journey.id,
      userId: { not: userId },
      role: { in: ["MOTHER", "PARTNER"] },
    },
    select: { userId: true },
  });
  const name = appointmentTitle(appt.kind, appt.title);
  for (const o of others) {
    await notify({
      userId: o.userId,
      type: "appointment",
      title: `${name} — ${whenLabel(appt.at, appt.hasTime)}.`,
      href: appointmentPath(appt.id),
      journeyId: active.journey.id,
    }).catch(() => {});
  }

  refresh();
  return { ok: true };
}

export async function editAppointment(
  id: string,
  formData: FormData,
): Promise<AppointmentResult> {
  const { userId, active } = await requireHousehold();
  const existing = await prisma.appointment.findFirst({
    where: { id, journeyId: active.journey.id },
    select: { id: true, at: true, hasTime: true, where: true },
  });
  if (!existing) return { ok: false, error: "That appointment is gone." };

  const when = readWhen(
    String(formData.get("date") ?? ""),
    String(formData.get("time") ?? ""),
  );
  if (!when) return { ok: false, error: "Give the date it is on." };

  const text = (k: string, max = TEXT_MAX) =>
    String(formData.get(k) ?? "").trim().slice(0, max) || null;

  // A moved appointment gets its reminders back. If it was pushed from
  // Tuesday to next month, the week-ahead note that already went is worthless
  // and the new date deserves its own — so the stamps are cleared whenever
  // the date actually changes.
  const moved = when.at.getTime() !== existing.at.getTime();

  const updated = await prisma.appointment.update({
    where: { id },
    select: { kind: true, title: true, at: true, hasTime: true, where: true },
    data: {
      kind: toKind(formData.get("kind")),
      title: text("title", TITLE_MAX),
      at: when.at,
      hasTime: when.hasTime,
      where: text("where", 200),
      who: text("who", 200),
      notes: text("notes"),
      questions: text("questions"),
      ...(moved
        ? {
            remindedWeekAt: null,
            remindedDayAt: null,
            remindedMorningAt: null,
          }
        : {}),
    },
  });
  // The other one is told when the day, the hour or the place changed —
  // the things that change their plans. A corrected spelling is not news.
  if (moved || updated.hasTime !== existing.hasTime || (updated.where ?? "") !== (existing.where ?? "")) {
    const name = appointmentTitle(updated.kind, updated.title);
    await tellTheOther(
      active.journey.id,
      userId,
      `${await firstName(userId)} changed ${name}: now ${whenLabel(updated.at, updated.hasTime)}${updated.where ? `, at ${updated.where}` : ""}.`,
      appointmentPath(id),
    );
  }
  refresh();
  return { ok: true };
}

/** It happened — and what came of it, if you want it kept. */
export async function markAttended(
  id: string,
  rawOutcome?: string,
): Promise<AppointmentResult> {
  const { userId, active } = await requireHousehold();
  const appt = await prisma.appointment.findFirst({
    where: { id, journeyId: active.journey.id },
    select: { id: true, kind: true, title: true, attendedAt: true, outcome: true },
  });
  if (!appt) return { ok: false, error: "That appointment is gone." };

  const outcome = (rawOutcome ?? "").trim().slice(0, TEXT_MAX) || null;
  await prisma.appointment.update({
    where: { id },
    data: {
      attendedAt: new Date(),
      cancelledAt: null,
      outcome,
    },
  });
  // Whoever was not in the room wants to know how it went — once. Tapping
  // "done" again, or tidying the words already written, is not news: they
  // hear when it is first marked done, and when how it went is first written.
  const firstDone = !appt.attendedAt;
  const firstOutcome = !!outcome && !appt.outcome;
  if (firstDone || firstOutcome) {
    const name = appointmentTitle(appt.kind, appt.title);
    await tellTheOther(
      active.journey.id,
      userId,
      outcome ? `${await firstName(userId)} wrote down how ${name} went.` : `${await firstName(userId)} marked ${name} as done.`,
      appointmentPath(id),
    );
  }
  refresh();
  return { ok: true };
}

export async function reopenAppointment(id: string): Promise<AppointmentResult> {
  const { active } = await requireHousehold();
  const appt = await prisma.appointment.findFirst({
    where: { id, journeyId: active.journey.id },
    select: { id: true },
  });
  if (!appt) return { ok: true };
  await prisma.appointment.update({
    where: { id },
    data: { attendedAt: null, cancelledAt: null },
  });
  refresh();
  return { ok: true };
}

export async function cancelAppointment(id: string): Promise<AppointmentResult> {
  const { userId, active } = await requireHousehold();
  const appt = await prisma.appointment.findFirst({
    where: { id, journeyId: active.journey.id },
    select: { id: true, kind: true, title: true, at: true, hasTime: true, cancelledAt: true },
  });
  if (!appt) return { ok: true };
  await prisma.appointment.update({
    where: { id },
    data: { cancelledAt: new Date() },
  });
  if (!appt.cancelledAt) {
    await tellTheOther(
      active.journey.id,
      userId,
      `${appointmentTitle(appt.kind, appt.title)} (${whenLabel(appt.at, appt.hasTime)}) was cancelled.`,
      appointmentPath(id),
    );
  }
  refresh();
  return { ok: true };
}

export async function deleteAppointment(id: string): Promise<AppointmentResult> {
  const { active } = await requireHousehold();
  const appt = await prisma.appointment.findFirst({
    where: { id, journeyId: active.journey.id },
    select: { id: true },
  });
  if (!appt) return { ok: true };
  await prisma.appointment.delete({ where: { id } });
  refresh();
  return { ok: true };
}

/**
 * Ask the circle to pray for it.
 *
 * Shares the name and the day, and nothing else — never the notes, never the
 * consultant, never why. The circle is not given a medical record; it is
 * given something to pray about. Whoever asks can edit the wording on the
 * prayer wall afterwards like any other request.
 */
export async function askCircleToPray(id: string): Promise<AppointmentResult> {
  const { userId, active } = await requireHousehold();
  const appt = await prisma.appointment.findFirst({
    where: { id, journeyId: active.journey.id },
    select: { kind: true, title: true, at: true, hasTime: true },
  });
  if (!appt) return { ok: false, error: "That appointment is gone." };

  const name = appointmentTitle(appt.kind, appt.title);
  const journeyId = active.journey.id;
  const title = `${name} — ${whenLabel(appt.at, appt.hasTime)}`;

  // Asked twice (a double tap, or the button pressed again later) is one
  // request on the wall and one notice to the circle, not two.
  const already = await prisma.prayerRequest.findFirst({
    where: { journeyId, authorId: userId, title, answeredAt: null },
    select: { id: true },
  });
  if (already) {
    refresh();
    revalidatePath("/prayer");
    return { ok: true };
  }

  const request = await prisma.prayerRequest.create({
    data: { journeyId, authorId: userId, title, body: null },
  });

  // The circle is told as it is for any new request on the wall
  // (app/prayer/actions.ts) — the same words the request itself carries,
  // the appointment's name and day, and nothing more.
  try {
    const [others, actor] = await Promise.all([
      prisma.membership.findMany({
        where: { journeyId, userId: { not: userId } },
        select: { userId: true },
      }),
      prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
    ]);
    const who = actor?.name?.trim() || "Someone in your circle";
    await Promise.allSettled(
      others.map((m) =>
        notify({
          userId: m.userId,
          type: "encouragement",
          title: `${who} asked for prayer: ${title}`,
          plain: { title: `${who} asked for support: ${title}` },
          href: prayerPath(request.id),
          journeyId,
        }),
      ),
    );
  } catch {
    // The request is on the wall whether or not anyone could be told.
  }
  refresh();
  revalidatePath("/prayer");
  return { ok: true };
}

