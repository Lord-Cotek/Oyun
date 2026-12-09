"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { HOUR, allowAll, callerIp } from "@/lib/rate-limit";
import { hashPassword, passwordProblem } from "@/lib/password";
import { sendConfirmEmail, sendDoulaInviteEmail } from "@/lib/email";
import { makeConfirmLink } from "@/lib/email-confirm";
import { notify } from "@/lib/notify";
import { voiceOf } from "@/lib/voice";
import { cleanText, cleanWebsite, doulaLine, doulaOf, newDoulaCode } from "@/lib/doula";
import { cleanEmail, confirmedAccountFor, inviteExpiry, newInviteToken } from "@/lib/clinician-invite";

const SITE_DEFAULT = "https://oyun.cotek.app";
type Result = { ok: boolean; error?: string; message?: string };

function readProfile(fd: FormData) {
  return {
    displayName: cleanText(fd.get("displayName"), 80),
    practice: cleanText(fd.get("practice"), 120),
    area: cleanText(fd.get("area"), 120),
    bio: cleanText(fd.get("bio"), 1200, true),
    training: cleanText(fd.get("training"), 600, true),
    phone: cleanText(fd.get("phone"), 40),
    website: cleanWebsite(fd.get("website")),
    declared: fd.get("declared") === "on",
  };
}

const DECLARE =
  "Please confirm you are a doula and will use what families share only to support them.";

async function me() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/doula");
  const doula = await doulaOf(session.user.id);
  return { userId: session.user.id, email: session.user.email ?? null, doula };
}

/** A doula new to Oyun: an account, her own choice of voice, and a doula code in one step. */
export async function registerDoula(_prev: unknown, fd: FormData): Promise<Result> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  const p = readProfile(fd);
  if (!p.displayName) return { ok: false, error: "Please enter your name as families will see it." };
  if (!email || !email.includes("@")) return { ok: false, error: "Please enter a valid email address." };
  const pw = passwordProblem(password);
  if (pw) return { ok: false, error: pw };
  if (!p.declared) return { ok: false, error: DECLARE };
  if (!(await allowAll([[`signup:ip:${callerIp()}`, 10, HOUR]]))) {
    return { ok: false, error: "Too many new accounts from here just now. Please try again in a little while." };
  }
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) {
    return { ok: false, error: "An account with this email already exists. Sign in, then set up your doula account." };
  }
  const code = await newDoulaCode();
  const user = await prisma.user.create({
    data: {
      email,
      name: p.displayName,
      passwordHash: await hashPassword(password),
      // Her own choice, asked on the form, as at any other sign-up.
      voice: voiceOf(String(fd.get("voice") ?? "")),
      doula: {
        create: {
          displayName: p.displayName,
          practice: p.practice,
          area: p.area,
          bio: p.bio,
          training: p.training,
          phone: p.phone,
          website: p.website,
          code,
        },
      },
    },
    select: { id: true },
  });
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? SITE_DEFAULT;
  await makeConfirmLink(user.id, email, site)
    .then((link) => sendConfirmEmail({ to: email, name: p.displayName, link }))
    .catch(() => {});
  return { ok: true };
}

/**
 * Already in Oyun — as a mother, a partner, or in somebody's circle: add a
 * doula account beside it. Her choice of voice comes with her; the setup page
 * tells her so (doulaVoiceNote).
 */
export async function becomeDoula(fd: FormData): Promise<Result> {
  const { userId, doula } = await me();
  const p = readProfile(fd);
  if (!p.displayName) return { ok: false, error: "Please enter your name as families will see it." };
  if (!p.declared) return { ok: false, error: DECLARE };
  if (!doula) {
    await prisma.doula.create({
      data: {
        userId,
        displayName: p.displayName,
        practice: p.practice,
        area: p.area,
        bio: p.bio,
        training: p.training,
        phone: p.phone,
        website: p.website,
        code: await newDoulaCode(),
      },
    });
  }
  revalidatePath("/doula");
  return { ok: true };
}

export async function updateDoulaProfile(_prev: unknown, fd: FormData): Promise<Result> {
  const { doula } = await me();
  if (!doula) return { ok: false, error: "There is no doula account here." };
  const p = readProfile(fd);
  if (!p.displayName) return { ok: false, error: "Please enter your name as families will see it." };
  await prisma.doula.update({
    where: { id: doula.id },
    data: {
      displayName: p.displayName,
      practice: p.practice,
      area: p.area,
      bio: p.bio,
      training: p.training,
      phone: p.phone,
      website: p.website,
    },
  });
  revalidatePath("/doula");
  revalidatePath("/my-doula");
  return { ok: true, message: "Saved." };
}

/**
 * Invite a mother by email.
 *
 * She gets an email with a private link. If she already has a confirmed Oyun
 * account, the invitation also waits for her in the app and she is told in
 * the bell. Nothing about her is shown to the doula until she accepts — not
 * even whether she has an account.
 */
export async function inviteFamily(input: { email: string; motherName?: string; note?: string }): Promise<Result> {
  const { userId, email: myEmail, doula } = await me();
  if (!doula) return { ok: false, error: "Set up your doula account first." };
  const email = cleanEmail(input.email);
  if (!email) return { ok: false, error: "Please enter the mother's email address." };
  if (myEmail && email === myEmail.toLowerCase()) return { ok: false, error: "That is your own email address." };
  if (!(await allowAll([[`doula-invite:${userId}`, 30, HOUR], [`doula-invite-day:${userId}`, 120, 24 * HOUR]]))) {
    return { ok: false, error: "That is a lot of invitations in a short time. Please try again a little later." };
  }
  const open = await prisma.doulaInvite.findFirst({
    where: { doulaId: doula.id, email, acceptedAt: null, cancelledAt: null, declinedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true },
  });
  if (open) return { ok: false, error: "There is already an open invitation to that address. You can send it again from the list." };

  const { raw, hash } = newInviteToken();
  const expiresAt = inviteExpiry();
  const motherName = cleanText(input.motherName, 80);
  const note = cleanText(input.note, 800, true);
  await prisma.doulaInvite.create({
    data: { doulaId: doula.id, email, motherName, note, tokenHash: hash, expiresAt },
  });
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? SITE_DEFAULT;
  const sent = await sendDoulaInviteEmail({
    to: email,
    motherName,
    doulaName: doula.displayName,
    doulaLine: doulaLine(doula),
    doulaEmail: myEmail,
    note,
    link: `${site}/my-doula/invite/${raw}`,
    expires: expiresAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }),
  });
  const account = await confirmedAccountFor(email);
  if (account) {
    await notify({
      userId: account.id,
      type: "doula",
      title: `${doula.displayName} would like to be your doula`,
      body: "See the invitation, and choose what to share, if anything.",
      href: "/my-doula",
    });
  }
  revalidatePath("/doula");
  return sent
    ? { ok: true, message: `Invitation sent to ${email}.` }
    : { ok: true, message: `Invitation made, but the email could not be sent just now. You can send it again from the list.` };
}

/** Send an open invitation again, with a fresh link and a fresh fortnight. */
export async function resendFamilyInvite(inviteId: string): Promise<Result> {
  const { userId, email: myEmail, doula } = await me();
  if (!doula) return { ok: false, error: "There is no doula account here." };
  if (!(await allowAll([[`doula-invite:${userId}`, 30, HOUR]]))) {
    return { ok: false, error: "Please wait a few minutes before sending again." };
  }
  const inv = await prisma.doulaInvite.findFirst({
    where: { id: String(inviteId), doulaId: doula.id, acceptedAt: null, cancelledAt: null, declinedAt: null },
  });
  if (!inv) return { ok: false, error: "That invitation is no longer open." };
  const { raw, hash } = newInviteToken();
  const expiresAt = inviteExpiry();
  await prisma.doulaInvite.update({ where: { id: inv.id }, data: { tokenHash: hash, expiresAt, sentAt: new Date() } });
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? SITE_DEFAULT;
  const sent = await sendDoulaInviteEmail({
    to: inv.email,
    motherName: inv.motherName,
    doulaName: doula.displayName,
    doulaLine: doulaLine(doula),
    doulaEmail: myEmail,
    note: inv.note,
    link: `${site}/my-doula/invite/${raw}`,
    expires: expiresAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }),
  });
  revalidatePath("/doula");
  return sent ? { ok: true, message: "Sent again." } : { ok: false, error: "The email could not be sent just now. Please try again later." };
}

export async function cancelFamilyInvite(inviteId: string): Promise<Result> {
  const { doula } = await me();
  if (!doula) return { ok: false, error: "There is no doula account here." };
  await prisma.doulaInvite.updateMany({
    where: { id: String(inviteId), doulaId: doula.id, acceptedAt: null, cancelledAt: null },
    data: { cancelledAt: new Date() },
  });
  revalidatePath("/doula");
  return { ok: true };
}

/** Stop working with a family. It ends at once; the mother is told. */
export async function endFamily(linkId: string): Promise<Result> {
  const { doula } = await me();
  if (!doula) return { ok: false, error: "There is no doula account here." };
  const link = await prisma.doulaLink.findFirst({
    where: { id: String(linkId), doulaId: doula.id, endedAt: null },
    select: { id: true, grantedById: true, journey: { select: { ownerId: true } } },
  });
  if (!link) return { ok: false, error: "That family is no longer linked to you." };
  await prisma.doulaLink.update({ where: { id: link.id }, data: { endedAt: new Date(), endedBy: "DOULA" } });
  await notify({
    userId: link.journey.ownerId,
    type: "doula",
    title: `${doula.displayName} has ended your link in Oyun`,
    body: "She can no longer see anything you shared.",
    href: "/my-doula",
  });
  revalidatePath("/doula");
  return { ok: true };
}
