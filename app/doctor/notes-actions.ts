"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { HOUR, allowAll } from "@/lib/rate-limit";
import { clinicianAccess } from "@/lib/clinician";
import { cleanNote, tellHousehold } from "@/lib/clinician-notes";
import { testTitle } from "@/lib/doctor-tests";

type Result = { ok: boolean; error?: string };

/**
 * A doctor writes to a patient — a new note (about one of her tests, or in
 * general) or a reply in a thread they started. Only while she shares with
 * them. See lib/clinician-notes.ts.
 */
export async function writeClinicianNote(input: { linkId: string; checkId?: string | null; rootId?: string | null; body: string }): Promise<Result> {
  const session = await auth();
  if (!session?.user?.id) return { ok: false, error: "Please sign in again." };
  const link = await clinicianAccess(session.user.id, String(input.linkId ?? ""));
  if (!link) return { ok: false, error: "Her records are no longer shared with you." };
  const body = cleanNote(input.body);
  if (!body) return { ok: false, error: "Write a note first." };
  if (!(await allowAll([[`cnote:${session.user.id}`, 40, HOUR], [`cnote-day:${session.user.id}`, 300, 24 * HOUR]]))) {
    return { ok: false, error: "That is a lot of notes in a short while. Please try again later." };
  }

  let rootId: string | null = null;
  let checkId: string | null = null;
  let checkTitle: string | null = null;
  if (input.rootId) {
    // A reply: only in a thread of this doctor's with this patient.
    const root = await prisma.clinicianNote.findFirst({
      where: { id: String(input.rootId).slice(0, 64), linkId: link.id, journeyId: link.journeyId, rootId: null },
      select: { id: true, checkId: true, checkTitle: true },
    });
    if (!root) return { ok: false, error: "That note is no longer there." };
    ({ id: rootId, checkId, checkTitle } = root);
  } else if (input.checkId) {
    const check = await prisma.prenatalCheck.findFirst({
      where: { id: String(input.checkId).slice(0, 64), journeyId: link.journeyId },
      select: { id: true, title: true, key: true },
    });
    if (!check) return { ok: false, error: "That test is no longer on her list." };
    checkId = check.id;
    checkTitle = testTitle(check);
  }

  await prisma.clinicianNote.create({
    data: {
      journeyId: link.journeyId,
      linkId: link.id,
      rootId,
      checkId,
      checkTitle,
      authorId: session.user.id,
      byClinician: true,
      authorName: link.clinician.displayName,
      body,
    },
  });
  await tellHousehold(link.journeyId, link.clinician.displayName, { onTest: !!checkId, reply: !!rootId });
  revalidatePath(`/doctor/p/${link.id}`);
  return { ok: true };
}

/** A doctor takes back a note of their own, while they can still see it. */
export async function removeClinicianNote(linkId: string, noteId: string): Promise<Result> {
  const session = await auth();
  if (!session?.user?.id) return { ok: false, error: "Please sign in again." };
  const link = await clinicianAccess(session.user.id, String(linkId ?? ""));
  if (!link) return { ok: false, error: "Her records are no longer shared with you." };
  const r = await prisma.clinicianNote.updateMany({
    where: { id: String(noteId).slice(0, 64), linkId: link.id, authorId: session.user.id, byClinician: true, removedAt: null },
    data: { removedAt: new Date(), body: "" },
  });
  if (!r.count) return { ok: false, error: "That note is no longer there." };
  revalidatePath(`/doctor/p/${link.id}`);
  return { ok: true };
}
