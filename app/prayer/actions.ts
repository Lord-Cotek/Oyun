"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { getActiveMembership } from "@/lib/data";
import { notify } from "@/lib/notify";
import { prayerPath } from "@/lib/open-item";
import { PRAYER_WORD_MAX } from "@/lib/prayer-wall-words";

async function requireMember() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/prayer");
  const active = await getActiveMembership(session.user.id);
  if (!active) redirect("/onboarding");
  return { userId: session.user.id, journeyId: active.journey.id, role: active.role };
}

export async function addPrayerRequest(formData: FormData) {
  const { userId, journeyId } = await requireMember();
  const title = String(formData.get("title") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim() || null;
  if (!title) throw new Error("Give your request a short title.");
  if (title.length > 200) throw new Error("Keep the title short.");

  const request = await prisma.prayerRequest.create({
    data: { journeyId, authorId: userId, title, body },
  });

  const [others, actor] = await Promise.all([
    prisma.membership.findMany({
      where: { journeyId, userId: { not: userId } },
      select: { userId: true },
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
  ]);
  const who = actor?.name?.trim() || "Someone in your circle";
  await Promise.all(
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

  revalidatePath("/prayer");
  revalidatePath("/journey");
  return { id: request.id };
}

export async function prayForRequest(requestId: string) {
  const { userId, journeyId } = await requireMember();
  // Ensure the request belongs to the viewer's journey.
  const req = await prisma.prayerRequest.findFirst({
    where: { id: requestId, journeyId },
    select: { id: true },
  });
  if (!req) return;

  // Saved silently until now: whoever asked never knew anyone had prayed.
  // Told once per person — a second hold on the same request finds the row
  // already there and says nothing.
  const already = await prisma.prayerPray.findUnique({
    where: { requestId_userId: { requestId, userId } },
    select: { id: true },
  });
  if (!already) {
    await prisma.prayerPray
      .create({ data: { requestId, userId } })
      .catch(() => null); // a double tap racing itself: the other one won
    const [full, me] = await Promise.all([
      prisma.prayerRequest.findUnique({ where: { id: requestId }, select: { authorId: true, title: true } }),
      prisma.user.findUnique({ where: { id: userId }, select: { name: true, voice: true } }),
    ]);
    if (full && full.authorId !== userId) {
      const who = me?.name?.trim().split(/\s+/)[0] || "Someone in your circle";
      // What they did, truthfully: "Hold to send love" is not a prayer.
      const held = me?.voice === "GENERAL";
      await notify({
        userId: full.authorId,
        type: "prayer",
        title: held ? `${who} is holding your request in mind.` : `${who} prayed for your request.`,
        body: full.title,
        plain: { title: `${who} is holding your request in mind.`, body: full.title },
        href: prayerPath(requestId),
        journeyId,
      });
    }
  }
  revalidatePath("/prayer");
  revalidatePath(`/prayer/${requestId}`);
  revalidatePath("/journey");
}

export async function markAnswered(formData: FormData) {
  const { userId, journeyId, role } = await requireMember();
  const requestId = String(formData.get("requestId") ?? "");
  const req = await prisma.prayerRequest.findFirst({
    where: { id: requestId, journeyId },
    include: { author: { select: { name: true } } },
  });
  if (!req) return;
  // Author or the mother can mark answered.
  if (req.authorId !== userId && role !== "MOTHER") return;
  // Already answered: marking it again changes nothing and tells nobody —
  // the circle has heard this good news once.
  if (req.answeredAt) return;

  const marked = await prisma.prayerRequest.updateMany({
    where: { id: requestId, answeredAt: null },
    data: { answeredAt: new Date() },
  });
  // Two presses racing each other: only the one that marked it tells anyone.
  if (marked.count === 0) return;

  // Celebrate with the circle. Those who prayed for it hear it as theirs
  // ("the request you prayed for"), once; everyone else gets the general
  // word. Never both to the same person.
  const [others, prayed] = await Promise.all([
    prisma.membership.findMany({
      where: { journeyId, userId: { not: userId } },
      select: { userId: true },
    }),
    prisma.prayerPray.findMany({
      where: { requestId, userId: { not: userId } },
      select: { userId: true },
    }),
  ]);
  const prayedIds = new Set(prayed.map((p) => p.userId));
  await Promise.all([
    ...[...prayedIds].map((id) =>
      notify({
        userId: id,
        type: "prayer_answered",
        title: `The request you prayed for is answered: ${req.title}`,
        body: "Give thanks — God has heard.",
        plain: { title: `Good news on a request you held: ${req.title}`, body: "Marked as resolved — worth remembering together." },
        href: prayerPath(req.id),
        journeyId,
      }),
    ),
    ...others
      .filter((m) => !prayedIds.has(m.userId))
      .map((m) =>
        notify({
          userId: m.userId,
          type: "encouragement",
          title: `Answered prayer: ${req.title}`,
          body: "Give thanks — God has heard.",
          plain: { title: `Good news: ${req.title}`, body: "Marked as resolved — worth remembering together." },
          href: prayerPath(req.id),
          journeyId,
        }),
      ),
  ]);

  revalidatePath("/prayer");
  // Its own page (a notice opens it) and the journey's prayer summary too.
  revalidatePath(`/prayer/${requestId}`);
  revalidatePath("/journey");
}

export async function deletePrayerRequest(formData: FormData) {
  const { userId, journeyId, role } = await requireMember();
  const requestId = String(formData.get("requestId") ?? "");
  const req = await prisma.prayerRequest.findFirst({
    where: { id: requestId, journeyId },
    select: { authorId: true },
  });
  if (!req) return;
  if (req.authorId !== userId && role !== "MOTHER") return;
  await prisma.prayerRequest.delete({ where: { id: requestId } });
  revalidatePath("/prayer");
  revalidatePath(`/prayer/${requestId}`);
  revalidatePath("/journey");
  // Deleted from its own page: that page is now a 404, so go to the wall.
  // The card does not say where it is, so the page it was sent from does.
  const from = headers().get("referer") ?? "";
  if (formData.get("from") === "detail" || from.includes(`/prayer/${requestId}`)) {
    redirect("/prayer");
  }
}

/** The asker's own words, changed by the asker. */
export async function editPrayerRequest(formData: FormData): Promise<{ ok: true } | { ok: false; error: string }> {
  const { userId, journeyId } = await requireMember();
  const id = String(formData.get("id") ?? "");
  const title = String(formData.get("title") ?? "").trim().slice(0, 200);
  if (!title) return { ok: false, error: "A request needs a few words." };
  const r = await prisma.prayerRequest.updateMany({
    where: { id, journeyId, authorId: userId },
    data: { title, body: String(formData.get("body") ?? "").trim().slice(0, 4000) || null },
  });
  if (r.count === 0) return { ok: false, error: "Only whoever asked can change it." };
  revalidatePath("/prayer");
  revalidatePath(`/prayer/${id}`);
  return { ok: true };
}

/**
 * A short word on a request, or — from whoever asked — news of it.
 *
 * The wall could hold a request and a count and nothing else, so "the scan
 * went well" had nowhere to go but a new request. A WORD tells the asker;
 * an UPDATE from the asker tells everyone who prayed for it.
 */
export async function addPrayerUpdate(
  formData: FormData,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { userId, journeyId } = await requireMember();
  const requestId = String(formData.get("requestId") ?? "").slice(0, 40);
  const text = String(formData.get("text") ?? "").trim();
  if (!text) return { ok: false, error: "Write a few words first." };
  if (text.length > PRAYER_WORD_MAX) return { ok: false, error: "Keep it short — a line or two." };

  const req = await prisma.prayerRequest.findFirst({
    where: { id: requestId, journeyId },
    select: { id: true, authorId: true, title: true },
  });
  if (!req) return { ok: false, error: "That request is no longer here." };
  const kind = req.authorId === userId ? "UPDATE" : "WORD";

  const made = await prisma.prayerUpdate.create({ data: { requestId, userId, kind, text } });

  const me = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  const who = me?.name?.trim().split(/\s+/)[0] || "Someone in your circle";
  const preview = text.length > 140 ? `${text.slice(0, 140)}…` : text;
  const href = `${prayerPath(requestId)}#update-${made.id}`;
  if (kind === "WORD") {
    await notify({
      userId: req.authorId,
      type: "prayer_update",
      title: `${who} wrote on your request: ${req.title}`,
      body: preview,
      href,
      journeyId,
    });
  } else {
    const prayed = await prisma.prayerPray.findMany({
      where: { requestId, userId: { not: userId } },
      select: { userId: true },
    });
    await Promise.all(
      prayed.map((p) =>
        notify({
          userId: p.userId,
          type: "prayer_update",
          title: `News from ${who} on a request you prayed for: ${req.title}`,
          body: preview,
          plain: { title: `News from ${who} on a request you held: ${req.title}`, body: preview },
          href,
          journeyId,
        }),
      ),
    );
  }

  revalidatePath(`/prayer/${requestId}`);
  revalidatePath("/prayer");
  return { ok: true };
}

/** Take back your own word or update. Nobody else's. */
export async function deletePrayerUpdate(id: string): Promise<{ ok: boolean }> {
  const { userId, journeyId } = await requireMember();
  const row = await prisma.prayerUpdate.findFirst({
    where: { id: String(id).slice(0, 40), userId, request: { journeyId } },
    select: { id: true, requestId: true },
  });
  if (!row) return { ok: false };
  await prisma.prayerUpdate.delete({ where: { id: row.id } });
  revalidatePath(`/prayer/${row.requestId}`);
  revalidatePath("/prayer");
  return { ok: true };
}
