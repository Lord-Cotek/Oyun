"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { getActiveMembership } from "@/lib/data";
import { notify } from "@/lib/notify";
import { isHousehold } from "@/lib/roles";
import { earliestBirthDate } from "@/lib/birth";
import { MilestoneKind } from "@prisma/client";

const DAY = 24 * 60 * 60 * 1000;

/**
 * The "birth moment" — one step that ties everything together:
 * records the actual birth date (correcting the timeline), creates a profile
 * for each baby, logs the BIRTH milestone, and — if chosen — tells the circle.
 *
 * ── Whenever the baby comes ──────────────────────────────────────────────
 * A birth is logged on the day it happens, not on the day it was expected.
 * Anything from 20 weeks up to today is accepted. The due date as it stood is
 * kept in `estimatedDueDate`, so an early baby's weeks at birth and corrected
 * age can still be counted (lib/birth.ts).
 *
 * ── Either of them can log it ────────────────────────────────────────────
 * The mother may be in theatre, or in no state to type. Her partner is in the
 * household and has the same say here: whoever logs it, the other one is
 * always told, and the circle is told only if the one logging chose to share.
 */
export async function recordBirth(formData: FormData) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/journey");
  const active = await getActiveMembership(session.user.id);
  if (!active || !isHousehold(active.role)) redirect("/journey");
  if (active.journey.status !== "ACTIVE") redirect("/journey");

  const journeyId = active.journey.id;

  // Two phones, one birth: if the other parent got there first, there is
  // nothing to do but show them what they logged.
  const already = await prisma.milestone.count({
    where: { journeyId, kind: MilestoneKind.BIRTH },
  });
  if (already > 0) redirect("/journey?born=1");

  const dateStr = String(formData.get("birthDate") ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) throw new Error("Please enter the birth date.");
  const birthDate = new Date(`${dateStr}T00:00:00.000Z`);
  if (Number.isNaN(birthDate.getTime())) throw new Error("That date isn't valid.");

  // The due date as it stands now. If a birth was somehow logged and undone
  // before, the first due date is the one to keep.
  const estimatedDueDate = active.journey.estimatedDueDate ?? active.journey.dueDate;

  // A day's grace either side: the browser's today and the server's are not
  // always the same day.
  if (birthDate.getTime() > Date.now() + DAY) {
    throw new Error("The birth date can't be in the future.");
  }
  if (birthDate.getTime() < earliestBirthDate(estimatedDueDate).getTime() - DAY) {
    throw new Error("That date is before 20 weeks. Please check the date.");
  }

  const timeStr = String(formData.get("birthTime") ?? "").trim();
  const birthTime = /^\d{2}:\d{2}$/.test(timeStr) ? timeStr : null;

  const babyCount = Math.max(1, active.journey.babyCount);
  const names: string[] = [];
  for (let i = 0; i < babyCount; i++) {
    const n = String(formData.get(`name${i}`) ?? "").trim();
    if (n) names.push(n.slice(0, 80));
  }
  const share = String(formData.get("share") ?? "") === "on";
  const specialCare = String(formData.get("specialCare") ?? "") === "on";

  await prisma.$transaction([
    // The due date doubles as the pivot — set it to the true arrival so the
    // journey's month count is accurate from here on.
    prisma.journey.update({
      where: { id: journeyId },
      data: {
        dueDate: birthDate,
        estimatedDueDate,
        birthTime,
        birthLoggedById: session.user.id,
        specialCare,
        // One free-text field, as lib/babies.ts asks: "Ebun and Tobi".
        babyName: names.length ? names.join(" and ") : active.journey.babyName,
      },
    }),
    prisma.milestone.create({
      data: { journeyId, kind: MilestoneKind.BIRTH, occurredAt: birthDate },
    }),
    ...names.map((name) =>
      prisma.child.create({
        data: { journeyId, name, birthDate },
      }),
    ),
  ]);

  const who = names.length
    ? names.join(" & ")
    : babyCount > 1
      ? "The babies"
      : "The baby";
  const plural = names.length > 1 || (!names.length && babyCount > 1);
  const arrived = `${who} ${plural ? "have" : "has"} arrived! 🎉`;
  const me = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { name: true },
  });
  const myName = me?.name?.trim().split(/\s+/)[0] || null;

  const others = await prisma.membership.findMany({
    where: { journeyId, userId: { not: session.user.id } },
    select: { userId: true, role: true },
  });
  await Promise.all(
    others
      // The other parent always hears; the circle only when shared.
      .filter((m) => isHousehold(m.role) || share)
      .map((m) =>
        notify({
          userId: m.userId,
          type: "invite_accepted",
          title: arrived,
          body:
            isHousehold(m.role) && myName
              ? `${myName} logged the birth on Oyun. Rejoice and give thanks — a new life is here.`
              : "Rejoice and give thanks — a new life is here.",
          href: "/journey",
          email: true,
        }),
      ),
  );

  revalidatePath("/journey");
  revalidatePath("/child");
  revalidatePath("/care");
  redirect("/journey?born=1");
}

/**
 * Special care, on and off. Either parent can change it; it is never shown
 * to the circle.
 */
export async function setSpecialCare(formData: FormData) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/journey");
  const active = await getActiveMembership(session.user.id);
  if (!active || !isHousehold(active.role)) redirect("/journey");

  const on = String(formData.get("on") ?? "") === "1";
  await prisma.journey.update({
    where: { id: active.journey.id },
    data: { specialCare: on },
  });
  revalidatePath("/journey");
}
