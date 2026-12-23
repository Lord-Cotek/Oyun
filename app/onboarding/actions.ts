"use server";

import { redirect } from "next/navigation";
import { markConfirmed } from "@/lib/email-confirm";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { notify } from "@/lib/notify";
import { ACTIVE_JOURNEY_COOKIE } from "@/lib/data";
import { Role } from "@prisma/client";

/** Remember which journey to show after creating/joining one. */
function setActiveJourney(journeyId: string) {
  cookies().set(ACTIVE_JOURNEY_COOKIE, journeyId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
}

/** Mother creates her journey. `dueDate` is the due date, or the birth date if already born. */
export async function createJourney(formData: FormData) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const dateStr = String(formData.get("dueDate") ?? "").trim();
  const babyName = String(formData.get("babyName") ?? "").trim() || null;
  const name = String(formData.get("name") ?? "").trim();
  const babyCount = Math.min(4, Math.max(1, parseInt(String(formData.get("babyCount") ?? "1"), 10) || 1));

  if (!dateStr) throw new Error("A due date (or birth date) is required.");
  const dueDate = new Date(dateStr);
  if (Number.isNaN(dueDate.getTime())) throw new Error("That date isn't valid.");

  // A mother owns only one journey at a time — but a supporter in someone's
  // circle may still start her own. Only bounce those who already own one.
  const owned = await prisma.journey.findFirst({
    where: { ownerId: session.user.id },
    select: { id: true },
  });
  if (owned) {
    setActiveJourney(owned.id);
    redirect("/journey");
  }

  // Asked on this form only of somebody who was never asked at sign-up (a
  // clinician starting a journey of their own) — see app/onboarding/page.tsx.
  const voice = String(formData.get("voice") ?? "");
  if (name || voice === "FAITH" || voice === "GENERAL") {
    await prisma.user.update({
      where: { id: session.user.id },
      data: {
        ...(name ? { name } : {}),
        ...(voice === "FAITH" || voice === "GENERAL" ? { voice } : {}),
      },
    });
  }

  const journey = await prisma.journey.create({
    data: {
      ownerId: session.user.id,
      dueDate,
      babyName,
      babyCount,
      memberships: {
        create: { userId: session.user.id, role: Role.MOTHER },
      },
    },
  });

  setActiveJourney(journey.id);
  revalidatePath("/journey");
  // Came from a doctor's code (see /doctor/c/[code]): straight on to sharing
  // with them, now there is a journey to share. Only that one page, never an
  // address from the form taken on trust.
  const next = safeNext(String(formData.get("next") ?? ""));
  if (next) redirect(next);
  redirect(`/journey?welcome=1&j=${journey.id.slice(0, 6)}`);
}

/** The one place onboarding may send somebody on to, other than home. */
function safeNext(raw: string): string | null {
  return /^\/health\/doctor(\?code=[A-Za-z0-9-]{1,12})?$/.test(raw) ? raw : null;
}

/** Partner / accountability accepts an emailed invite. */
export async function acceptInvite(formData: FormData) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const token = String(formData.get("token") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  if (!token) throw new Error("Missing invite token.");

  const invite = await prisma.invite.findUnique({
    where: { token },
    include: { journey: { include: { owner: { select: { id: true, name: true } } } } },
  });
  if (!invite) throw new Error("This invite could not be found.");
  if (invite.acceptedAt) throw new Error("This invite has already been used.");

  const me = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { email: true, name: true },
  });

  // Guard 1: the journey owner can never accept an invite to their own journey.
  if (invite.journey.owner.id === session.user.id) {
    throw new Error("You own this journey — you don't need an invitation to it.");
  }
  // Guard 2: only the person the invite was addressed to may accept it. This
  // stops a signed-in user (e.g. the mother) accepting someone else's invite.
  if (!me?.email || me.email.toLowerCase() !== invite.email.toLowerCase()) {
    throw new Error(
      `This invitation was sent to ${invite.email}. Please sign in with that email to accept it.`,
    );
  }
  // The link was emailed to this address and the account's address matches
  // it: opening it is proof the address is theirs. See lib/email-confirm.ts.
  await markConfirmed(session.user.id);
  // Guard 3: never overwrite an existing role (especially not a MOTHER).
  const existingMembership = await prisma.membership.findUnique({
    where: {
      journeyId_userId: { journeyId: invite.journeyId, userId: session.user.id },
    },
  });
  if (existingMembership) {
    // Already a member — just mark the invite used, don't change their role.
    await prisma.invite.update({ where: { token }, data: { acceptedAt: new Date() } });
    setActiveJourney(invite.journeyId);
    redirect("/journey");
  }

  // A journey may only have one husband/partner.
  if (invite.role === Role.PARTNER) {
    const existingPartner = await prisma.membership.findFirst({
      where: { journeyId: invite.journeyId, role: Role.PARTNER },
    });
    if (existingPartner) {
      throw new Error("This journey already has a husband/partner.");
    }
  }

  if (name) {
    await prisma.user.update({
      where: { id: session.user.id },
      data: { name },
    });
  }

  const motherName = invite.journey.owner.name ?? "her";
  const joinerName = name || session.user.name || "Someone you invited";
  const soon = new Date();
  soon.setDate(soon.getDate() + 1);

  await prisma.$transaction([
    prisma.membership.upsert({
      where: {
        journeyId_userId: { journeyId: invite.journeyId, userId: session.user.id },
      },
      create: {
        journeyId: invite.journeyId,
        userId: session.user.id,
        role: invite.role,
      },
      update: { role: invite.role },
    }),
    prisma.invite.update({
      where: { token },
      data: { acceptedAt: new Date() },
    }),
    // Seed the first gentle nudge for the new supporter.
    prisma.nudge.create({
      data: {
        journeyId: invite.journeyId,
        userId: session.user.id,
        text: `Check in on ${motherName} today — a message, a call, a small kindness.`,
        dueAt: soon,
      },
    }),
  ]);

  // Let the two who keep the journey know their circle grew — the owner as
  // always (by email too), and the other of the two in the app. Never the
  // person who has just joined.
  const keepers = await prisma.membership
    .findMany({
      where: {
        journeyId: invite.journeyId,
        role: { in: [Role.MOTHER, Role.PARTNER] },
        userId: { notIn: [session.user.id, invite.journey.owner.id] },
      },
      select: { userId: true },
    })
    .catch(() => [] as { userId: string }[]);
  await Promise.allSettled([
    notify({
      userId: invite.journey.owner.id,
      type: "invite_accepted",
      title: `${joinerName} joined your journey.`,
      body: "They can now support and pray for you each week.",
      plain: { title: `${joinerName} joined your journey.`, body: "They can now support you each week." },
      href: "/circle",
      email: true,
      journeyId: invite.journeyId,
    }),
    ...keepers.map((k) =>
      notify({
        userId: k.userId,
        type: "invite_accepted",
        title: `${joinerName} joined your journey.`,
        body: "They can now support and pray for you each week.",
        plain: { title: `${joinerName} joined your journey.`, body: "They can now support you each week." },
        href: "/circle",
        journeyId: invite.journeyId,
      }),
    ),
  ]);

  setActiveJourney(invite.journeyId);
  revalidatePath("/journey");
  revalidatePath("/circle");
  redirect("/journey?welcome=1");
}
