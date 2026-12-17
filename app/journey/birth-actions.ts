"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { getActiveMembership } from "@/lib/data";
import { notify } from "@/lib/notify";
import { MilestoneKind } from "@prisma/client";
import { isHousehold } from "@/lib/roles";
import { earliestBirthDate } from "@/lib/birth";

const DAY = 24 * 60 * 60 * 1000;

/**
 * The "birth moment" — one step that ties everything together:
 * records the actual birth date (correcting the timeline), creates a profile
 * for each baby, logs the BIRTH milestone, and — if chosen — tells the circle.
 *
 * Either of the two of them may record it: on the day, he is often the one
 * holding the phone. It happens once — a second tap, by either of them,
 * finds it already done rather than making a second set of children — and
 * the due date it replaces is kept as `originalDueDate`.
 *
 * Whenever the baby comes: any day from 20 weeks to today can be logged, so
 * an early baby is logged on the day they arrive, not near a due date that
 * no longer applies. Weeks at birth and corrected age are counted from
 * `originalDueDate` (lib/birth.ts).
 *
 * Who hears: whoever logs it, the other parent is always told. The circle,
 * and her doula, only if the one logging chose to tell them.
 */
export async function recordBirth(formData: FormData) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/journey");
  const active = await getActiveMembership(session.user.id);
  if (!active || (active.role !== "MOTHER" && active.role !== "PARTNER")) redirect("/journey");

  if (active.journey.status !== "ACTIVE") redirect("/journey");

  const journeyId = active.journey.id;
  const dateStr = String(formData.get("birthDate") ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) throw new Error("Please enter the birth date.");
  const birthDate = new Date(`${dateStr}T00:00:00.000Z`);
  if (Number.isNaN(birthDate.getTime())) throw new Error("That date isn't valid.");

  // From 20 weeks to today. A day's grace either side, because the browser's
  // today and the server's are not always the same day.
  const due = active.journey.originalDueDate ?? active.journey.dueDate;
  if (birthDate.getTime() > Date.now() + DAY) {
    throw new Error("The birth date can't be in the future.");
  }
  if (birthDate.getTime() < earliestBirthDate(due).getTime() - DAY) {
    throw new Error("That date is before 20 weeks. Please check the date.");
  }

  const babyCount = Math.max(1, active.journey.babyCount);
  const names: string[] = [];
  for (let i = 0; i < babyCount; i++) {
    const n = String(formData.get(`name${i}`) ?? "").trim();
    if (n) names.push(n);
  }
  const share = String(formData.get("share") ?? "") === "on";
  const tellDoula = String(formData.get("tellDoula") ?? "") === "on";
  const specialCare = String(formData.get("specialCare") ?? "") === "on";

  const already = await prisma.milestone.count({ where: { journeyId, kind: MilestoneKind.BIRTH } });
  if (already > 0) redirect("/journey?born=1");

  await prisma.$transaction([
    // The due date doubles as the pivot — set it to the true arrival so the
    // journey's month count is accurate from here on.
    prisma.journey.update({
      where: { id: journeyId },
      data: {
        dueDate: birthDate,
        // Only the first time: the original date is the one she was given.
        ...(active.journey.originalDueDate ? {} : { originalDueDate: active.journey.dueDate }),
        babyName: names[0] ?? active.journey.babyName,
        specialCare,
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
  const title = `${who} ${names.length > 1 || (!names.length && babyCount > 1) ? "have" : "has"} arrived! 🎉`;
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
          title,
          body:
            isHousehold(m.role) && myName
              ? `${myName} logged the birth on Oyun. Rejoice and give thanks — a new life is here.`
              : "Rejoice and give thanks — a new life is here.",
          href: "/journey",
          email: true,
        }),
      ),
  );

  // Her doula, if she has one and the box was left ticked.
  if (tellDoula) {
    const links = await prisma.doulaLink.findMany({
      where: { journeyId, endedAt: null },
      select: { doula: { select: { userId: true } } },
    });
    const mother = active.journey.owner.name?.trim().split(/\s+/)[0] || "A family you walk with";
    await Promise.all(
      links.map((l) =>
        notify({
          userId: l.doula.userId,
          type: "doula",
          title: `${mother}'s ${babyCount > 1 ? "babies have" : "baby has"} arrived`,
          body: "The birth has been logged on Oyun.",
          href: "/doula",
        }).catch(() => {}),
      ),
    );
  }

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
