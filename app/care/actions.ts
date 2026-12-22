"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { getActiveMembership, moodVisibleTo } from "@/lib/data";
import { MOOD_META } from "@/lib/moods";
import { checkInPath } from "@/lib/open-item";
import { notify } from "@/lib/notify";
import { letterHref } from "@/lib/letter-access";
import { MAX_PHOTOS } from "@/lib/photos";
import { babyWords } from "@/lib/babies";
import { openOnWords, readOpenOn } from "@/lib/letters-seal";
import { Mood, MilestoneKind } from "@prisma/client";
import { postWithId } from "@/app/life/actions";
import { firstPostBody, milestoneTitle } from "@/lib/firsts";

async function requireMother() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/care");
  const active = await getActiveMembership(session.user.id);
  if (!active || active.role !== "MOTHER") redirect("/journey");
  return { userId: session.user.id, journeyId: active.journey.id };
}

// Letters to the baby are a shared keepsake: either parent may write them.
async function requireParent() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/care");
  const active = await getActiveMembership(session.user.id);
  if (!active || (active.role !== "MOTHER" && active.role !== "PARTNER")) {
    redirect("/journey");
  }
  return { userId: session.user.id, journeyId: active.journey.id };
}

export async function addCheckIn(formData: FormData) {
  const { userId, journeyId } = await requireMother();
  const moodRaw = String(formData.get("mood") ?? "");
  const note = String(formData.get("note") ?? "").trim() || null;
  if (!(moodRaw in Mood)) throw new Error("Please choose how you are.");
  // Only meaningful with a note to share; an empty note shares nothing.
  const shareNote = !!note && formData.get("shareNote") === "on";

  const made = await prisma.checkIn.create({
    data: { journeyId, userId, mood: moodRaw as Mood, note, shareNote },
  });

  // The switch on the Care page promises the one beside her (and, if she
  // chose, the circle) will know how she is. Until now nobody was told; this
  // keeps the promise, and only as far as she opened it. Her note travels
  // only when she ticked it.
  const [journey, me, members] = await Promise.all([
    prisma.journey.findUnique({ where: { id: journeyId }, select: { moodAudience: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
    prisma.membership.findMany({
      where: { journeyId, userId: { not: userId } },
      select: { userId: true, role: true },
    }),
  ]);
  const audience = journey?.moodAudience ?? "HOUSEHOLD";
  if (audience !== "ME") {
    const who = me?.name?.trim().split(/\s+/)[0] || "She";
    const mood = MOOD_META[moodRaw as Mood];
    const said = shareNote && note ? (note.length > 140 ? `${note.slice(0, 140)}…` : note) : mood.blurb;
    const told = members.filter((m) =>
      moodVisibleTo(audience, m.role === "PARTNER" ? "PARTNER" : "CIRCLE"),
    );
    await Promise.all(
      told.map((m) =>
        notify({
          userId: m.userId,
          type: "checkin",
          title: `${who} checked in: ${mood.label.toLowerCase()}.`,
          body: said,
          // The check-in page is hers alone (app/care/checkin/[id]); the
          // partner and circle answer how she is from the home screen.
          href: m.role === "MOTHER" ? checkInPath(made.id) : "/journey#how-she-is",
        }),
      ),
    );
  }

  revalidatePath("/care");
  revalidatePath("/journey");
}

/**
 * Who sees how she is: her partner (as it has always been), her partner and
 * the circle, or nobody but her. Hers alone to set.
 */
export async function setMoodAudience(audience: string) {
  const { journeyId } = await requireMother();
  if (!["HOUSEHOLD", "CIRCLE", "ME"].includes(audience)) return { ok: false as const };
  await prisma.journey.update({ where: { id: journeyId }, data: { moodAudience: audience } });
  revalidatePath("/care");
  revalidatePath("/journey");
  return { ok: true as const };
}

/**
 * Letters to the baby are the parents' — and, once they have opened the
 * children's pages to the circle, a grandmother's or a friend's too
 * (lib/child-access.ts). The circle writes only to the baby, never between
 * the couple; their letters are read by the two of them and the writer.
 */
async function requireLetterWriter() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/letters");
  const active = await getActiveMembership(session.user.id);
  if (!active) redirect("/journey");
  const household = active.role === "MOTHER" || active.role === "PARTNER";
  if (!household && !active.journey.circleSeesChild) redirect("/journey");
  return { userId: session.user.id, journeyId: active.journey.id, household };
}

export async function addLetter(formData: FormData) {
  const { userId, journeyId, household } = await requireLetterWriter();
  const body = String(formData.get("body") ?? "").trim();
  // The circle's letters are always to the baby, whatever the form says.
  const toBaby = !household || String(formData.get("toBaby") ?? "true") === "true";
  if (!body) throw new Error("A letter needs a few words.");

  /**
   * Which of them it is to, when there is more than one of them.
   *
   * Checked against this journey's own children rather than trusted: the id
   * arrives from a form, and a letter filed under somebody else's child would
   * be both wrong and unreachable. Anything that does not belong here becomes
   * a letter to all of them, which is the safe reading and the old behaviour.
   */
  const asked = String(formData.get("childId") ?? "").trim();
  let childId: string | null = null;
  let childName: string | null = null;
  if (toBaby && asked && asked !== "all") {
    const child = await prisma.child.findFirst({
      where: { id: asked, journeyId },
      select: { id: true, name: true },
    });
    childId = child?.id ?? null;
    childName = child?.name ?? null;
  }

  // Sealed until a day they choose — a letter to the baby only.
  const openOn = toBaby ? readOpenOn(formData.get("openOn")) : null;
  const written = await prisma.letter.create({
    data: { journeyId, authorId: userId, body, toBaby, childId, openOn },
  });

  // Let the other parent know a new keepsake letter is waiting for them.
  if (toBaby) {
    const [author, journey] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { name: true },
      }),
      prisma.journey.findUnique({
        where: { id: journeyId },
        select: { babyCount: true },
      }),
    ]);
    const who = author?.name?.trim().split(/\s+/)[0] || "Someone";
    // Named when it was to one of them; otherwise the count decides whether
    // it is "your baby" or "your babies" — see lib/babies.ts.
    const toWhom = childName
      ? childName
      : `your ${babyWords(journey?.babyCount ?? 1).noun}`;
    const others = await prisma.membership.findMany({
      where: {
        journeyId,
        role: { in: ["MOTHER", "PARTNER"] },
        userId: { not: userId },
      },
      select: { userId: true, role: true },
    });
    for (const o of others) {
      await notify({
        userId: o.userId,
        // A letter, whoever wrote it — it sits with the diary switch.
        type: "letter",
        title: openOn
          ? `${who} wrote a sealed letter to ${toWhom} — it opens on ${openOnWords(openOn)}.`
          : `${who} wrote a letter to ${toWhom}.`,
        // A sealed letter has no page to open yet; the room shows its envelope.
        href: openOn ? "/letters" : letterHref(written.id),
        journeyId,
      }).catch(() => {});
    }
  }

  revalidatePath("/letters");
  revalidatePath("/care");
  revalidatePath("/journey");
}

async function resolveChildId(journeyId: string, raw: string): Promise<string | null> {
  const childIdRaw = raw.trim();
  if (!childIdRaw) return null;
  const child = await prisma.child.findFirst({
    where: { id: childIdRaw, journeyId },
    select: { id: true },
  });
  return child?.id ?? null;
}

/** The URLs the browser uploaded, trusted only as far as their shape. */
function photoUrlsFrom(formData: FormData): string[] {
  return formData
    .getAll("photoUrls")
    .map((u) => String(u))
    .filter((u) => u.startsWith("http"))
    .slice(0, MAX_PHOTOS);
}

export async function addMilestone(formData: FormData) {
  const { userId, journeyId } = await requireParent();
  const kindRaw = String(formData.get("kind") ?? "");
  const title = String(formData.get("title") ?? "").trim() || null;
  const note = String(formData.get("note") ?? "").trim() || null;
  const dateStr = String(formData.get("occurredAt") ?? "").trim();
  if (!(kindRaw in MilestoneKind)) throw new Error("Please choose a kind.");
  if (kindRaw === "CUSTOM" && !title) {
    throw new Error("Please name this first.");
  }
  const occurredAt = dateStr ? new Date(dateStr) : new Date();
  if (Number.isNaN(occurredAt.getTime())) throw new Error("That date isn't valid.");

  // The browser has already put these in Blob storage and is handing us the
  // URLs. They used to arrive as FILES inside this server action's body, which
  // next.config caps at 8 MB — three phone photographs and the whole request
  // was rejected. See lib/photos.ts.
  const photoUrls = photoUrlsFrom(formData);
  const childId = await resolveChildId(journeyId, String(formData.get("childId") ?? ""));

  const made = await prisma.milestone.create({
    data: { journeyId, kind: kindRaw as MilestoneKind, title, note, occurredAt, photoUrls, childId },
    select: { id: true },
  });

  // The other parent hears of it; the circle too, but only while the parents
  // have opened the children's pages to them (lib/child-access.ts) — the
  // same door that lets them see the first at all. Never the one who logged
  // it. The words are the first's name and nothing more.
  try {
    const [me, journey, members] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
      prisma.journey.findUnique({ where: { id: journeyId }, select: { circleSeesChild: true } }),
      prisma.membership.findMany({
        where: { journeyId, userId: { not: userId } },
        select: { userId: true, role: true },
      }),
    ]);
    const who = me?.name?.trim().split(/\s+/)[0] || "Someone";
    const what = milestoneTitle(kindRaw, title);
    const told = members.filter(
      (m) => m.role === "MOTHER" || m.role === "PARTNER" || !!journey?.circleSeesChild,
    );
    await Promise.allSettled(
      told.map((m) =>
        notify({
          userId: m.userId,
          type: "milestone_memory",
          title: `${who} added a first: “${what}”.`,
          href: `/firsts#milestone-${made.id}`,
          journeyId,
        }),
      ),
    );
  } catch {
    // The first is kept whether or not anyone could be told.
  }

  revalidatePath("/firsts");
  revalidatePath("/journey");
}

export async function updateMilestone(formData: FormData) {
  const { journeyId } = await requireParent();
  const id = String(formData.get("id") ?? "");
  const kindRaw = String(formData.get("kind") ?? "");
  const title = String(formData.get("title") ?? "").trim() || null;
  const note = String(formData.get("note") ?? "").trim() || null;
  const dateStr = String(formData.get("occurredAt") ?? "").trim();
  if (!(kindRaw in MilestoneKind)) throw new Error("Please choose a kind.");
  if (kindRaw === "CUSTOM" && !title) throw new Error("Please name this first.");
  const occurredAt = dateStr ? new Date(dateStr) : new Date();
  if (Number.isNaN(occurredAt.getTime())) throw new Error("That date isn't valid.");

  const childId = await resolveChildId(journeyId, String(formData.get("childId") ?? ""));

  // Compute the new photo set: keep existing minus any removed, then append new uploads.
  const existing = await prisma.milestone.findFirst({
    where: { id, journeyId },
    select: { photoUrls: true },
  });
  const removeUrls = new Set(
    formData.getAll("removePhoto").map((v) => String(v)),
  );
  const kept = (existing?.photoUrls ?? []).filter((u) => !removeUrls.has(u));
  const added = photoUrlsFrom(formData);
  const photoUrls = [...kept, ...added].slice(0, MAX_PHOTOS);

  await prisma.milestone.updateMany({
    where: { id, journeyId },
    data: {
      kind: kindRaw as MilestoneKind,
      title,
      note,
      occurredAt,
      childId,
      photoUrls,
    },
  });
  await syncSharedFirst(journeyId, id);
  revalidatePath("/firsts");
  revalidatePath("/journey");
}

export async function deleteMilestone(formData: FormData) {
  const { journeyId } = await requireParent();
  const id = String(formData.get("id") ?? "");
  const m = await prisma.milestone.findFirst({ where: { id, journeyId }, select: { postId: true } });
  await prisma.milestone.deleteMany({ where: { id, journeyId } });
  // A first shared to Life goes from Life with it: a post the circle can
  // still read about a first the parents took back would say what they
  // chose to unsay.
  if (m?.postId) {
    await prisma.post.deleteMany({ where: { id: m.postId, journeyId } }).catch(() => {});
    revalidatePath("/life");
  }
  revalidatePath("/firsts");
  revalidatePath("/journey");
}

/**
 * Keep a first's Life post saying what the first now says.
 *
 * Its words are rebuilt the way shareMilestone built them, and its photos
 * follow the first's — held to Life's own rule (this app's storage, ten at
 * most). Best-effort: a post somebody already deleted is simply left alone,
 * and a failure here never undoes the edit to the first itself.
 */
async function syncSharedFirst(journeyId: string, milestoneId: string): Promise<void> {
  try {
    const m = await prisma.milestone.findFirst({
      where: { id: milestoneId, journeyId },
      select: {
        kind: true,
        title: true,
        note: true,
        occurredAt: true,
        photoUrls: true,
        postId: true,
        child: { select: { name: true } },
      },
    });
    if (!m?.postId) return;
    const mediaUrls = m.photoUrls
      .filter((u) => u.startsWith("https://") && u.includes("vercel-storage.com"))
      .slice(0, 10);
    await prisma.post.updateMany({
      where: { id: m.postId, journeyId },
      data: {
        body: firstPostBody({
          kind: m.kind,
          title: m.title,
          note: m.note,
          childName: m.child?.name,
          occurredAt: m.occurredAt,
        }).slice(0, 4000),
        mediaUrls,
        // Photos only on a first, so no poster frames to carry over.
        posterUrls: mediaUrls.map(() => ""),
        imageUrl: null,
        editedAt: new Date(),
      },
    });
    revalidatePath("/life");
    revalidatePath(`/life/${m.postId}`);
  } catch {
    /* the first is saved; the post catches up on the next edit */
  }
}

/**
 * Tell the circle about a first — one tap, from the Firsts page.
 *
 * A first is the household's: the Firsts page is theirs alone, and the
 * grandparents never saw one unless somebody retyped it into Life. This makes
 * it a Life post of kind MILESTONE, with its note and its photographs, sent
 * through the ordinary post path so the circle is told exactly as they are
 * for any other post. The card asks before it shares, and says afterwards
 * that it has.
 *
 * Once only: a first already shared, whose post still exists, is not shared
 * again. If that post was deleted, sharing it again is allowed.
 */
export async function shareMilestone(
  milestoneId: string,
): Promise<{ ok: true; postId: string } | { ok: false; error: string }> {
  const { journeyId } = await requireParent();
  const m = await prisma.milestone.findFirst({
    where: { id: milestoneId, journeyId },
    select: {
      id: true,
      kind: true,
      title: true,
      note: true,
      occurredAt: true,
      photoUrls: true,
      postId: true,
      child: { select: { name: true } },
    },
  });
  if (!m) return { ok: false, error: "That first is no longer here." };
  if (m.postId) {
    const still = await prisma.post.findFirst({
      where: { id: m.postId, journeyId },
      select: { id: true },
    });
    if (still) return { ok: true, postId: still.id };
  }

  const made = await postWithId({
    kind: "MILESTONE",
    body: firstPostBody({
      kind: m.kind,
      title: m.title,
      note: m.note,
      childName: m.child?.name,
      occurredAt: m.occurredAt,
    }),
    mediaUrls: m.photoUrls,
  });
  if (!made) return { ok: false, error: "That didn’t share. Try again in a moment." };

  await prisma.milestone.update({ where: { id: m.id }, data: { postId: made.id } });
  revalidatePath("/firsts");
  return { ok: true, postId: made.id };
}

// ── Changing what you wrote ───────────────────────────────────────────────
// Letters and check-ins are their writer's own words. Only the writer may
// change them or take them away — not the other parent, not anybody else.

type EditResult = { ok: true } | { ok: false; error: string };

async function requireWriter() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");
  const active = await getActiveMembership(session.user.id);
  if (!active) redirect("/journey");
  return { userId: session.user.id, journeyId: active.journey.id };
}

export async function editLetter(formData: FormData): Promise<EditResult> {
  const { userId, journeyId } = await requireWriter();
  const id = String(formData.get("id") ?? "");
  const body = String(formData.get("body") ?? "").trim().slice(0, 20000);
  if (!body) return { ok: false, error: "A letter needs a few words." };
  const r = await prisma.letter.updateMany({ where: { id, journeyId, authorId: userId }, data: { body } });
  if (r.count === 0) return { ok: false, error: "Only whoever wrote it can change it." };
  revalidatePath(`/letters/${id}`);
  revalidatePath("/letters");
  revalidatePath("/care");
  return { ok: true };
}

/** Take a letter back. Its replies and reactions go with it. */
export async function deleteOwnLetter(formData: FormData): Promise<EditResult> {
  const { userId, journeyId } = await requireWriter();
  const id = String(formData.get("id") ?? "");
  const l = await prisma.letter.findFirst({ where: { id, journeyId, authorId: userId }, select: { id: true } });
  if (!l) return { ok: false, error: "Only whoever wrote it can remove it." };
  await prisma.$transaction([
    prisma.reaction.deleteMany({ where: { targetType: "LETTER", targetId: id } }),
    prisma.letter.delete({ where: { id } }),
  ]);
  revalidatePath("/letters");
  revalidatePath("/care");
  return { ok: true };
}

export async function editCheckIn(formData: FormData): Promise<EditResult> {
  const { userId, journeyId } = await requireMother();
  const id = String(formData.get("id") ?? "");
  const moodRaw = String(formData.get("mood") ?? "");
  if (!(moodRaw in Mood)) return { ok: false, error: "Choose how you were." };
  const note = String(formData.get("note") ?? "").trim().slice(0, 4000) || null;
  const r = await prisma.checkIn.updateMany({
    where: { id, journeyId, userId },
    // A note taken away cannot still be shared.
    data: { mood: moodRaw as Mood, note, ...(note ? {} : { shareNote: false }) },
  });
  if (r.count === 0) return { ok: false, error: "That check-in is no longer here." };
  revalidatePath(`/care/checkin/${id}`);
  revalidatePath("/care");
  revalidatePath("/journey");
  return { ok: true };
}

export async function deleteCheckIn(formData: FormData): Promise<EditResult> {
  const { userId, journeyId } = await requireMother();
  const id = String(formData.get("id") ?? "");
  const c = await prisma.checkIn.findFirst({ where: { id, journeyId, userId }, select: { id: true } });
  if (!c) return { ok: false, error: "That check-in is no longer here." };
  await prisma.$transaction([
    prisma.reaction.deleteMany({ where: { targetType: "CHECKIN", targetId: id } }),
    prisma.checkIn.delete({ where: { id } }),
  ]);
  revalidatePath("/care");
  revalidatePath("/journey");
  return { ok: true };
}
