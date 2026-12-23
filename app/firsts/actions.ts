"use server";

import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { notify } from "@/lib/notify";
import { childViewer, householdIds } from "@/lib/child-access";
import { milestoneTitle } from "@/lib/firsts";
import { HOUR, allowAll } from "@/lib/rate-limit";

type Result = { ok: true } | { ok: false; error: string };

// Kept here, not exported: a "use server" file exports async functions only.
const MEMORY_MAX = 1000;

/** A photograph this app stored, and nothing else — the same rule as Life. */
function cleanPhoto(raw: unknown): string | null {
  const u = String(raw ?? "").trim();
  return u.startsWith("https://") && u.includes("vercel-storage.com") ? u.slice(0, 2000) : null;
}

function refresh() {
  revalidatePath("/firsts");
  revalidatePath("/child", "layout");
}

/**
 * A memory added to a first — a few words, a photograph, or both.
 *
 * Anybody who may see the firsts may add one: the two of them always, the
 * circle while the parents have opened the children's pages to them
 * (lib/child-access.ts). It never changes the first itself, which stays the
 * parents' to edit. The two of them are told, unless it was one of them.
 */
export async function addMilestoneMemory(formData: FormData): Promise<Result> {
  const session = await auth();
  if (!session?.user?.id) return { ok: false, error: "Please sign in again." };
  const viewer = await childViewer(session.user.id);
  if (!viewer) return { ok: false, error: "The firsts are not shared with you." };

  const milestoneId = String(formData.get("milestoneId") ?? "").slice(0, 64);
  const text = String(formData.get("text") ?? "").replace(/\r\n?/g, "\n").trim().slice(0, MEMORY_MAX) || null;
  const photoUrl = cleanPhoto(formData.get("photoUrl"));
  if (!text && !photoUrl) return { ok: false, error: "Add a few words or a photo." };

  const m = await prisma.milestone.findFirst({
    where: { id: milestoneId, journeyId: viewer.journeyId },
    select: { id: true, kind: true, title: true },
  });
  if (!m) return { ok: false, error: "That first is no longer here." };
  if (!(await allowAll([[`memory:${session.user.id}`, 30, HOUR]]))) {
    return { ok: false, error: "That is a lot of memories in a short while. Please try again later." };
  }

  await prisma.milestoneMemory.create({ data: { milestoneId: m.id, userId: session.user.id, text, photoUrl } });

  const me = await prisma.user.findUnique({ where: { id: session.user.id }, select: { name: true } });
  const who = me?.name?.trim().split(/\s+/)[0] || "Someone";
  for (const id of await householdIds(viewer.journeyId)) {
    if (id === session.user.id) continue;
    await notify({
      userId: id,
      type: "milestone_memory",
      title: `${who} added a memory to “${milestoneTitle(m.kind, m.title)}”.`,
      href: `/firsts#milestone-${m.id}`,
      journeyId: viewer.journeyId,
    }).catch(() => {});
  }
  refresh();
  return { ok: true };
}

/**
 * Taking a memory away: whoever added it, or either parent — the firsts are
 * theirs to keep, and a memory on one is kept with it. Nobody else.
 */
export async function deleteMilestoneMemory(memoryId: string): Promise<Result> {
  const session = await auth();
  if (!session?.user?.id) return { ok: false, error: "Please sign in again." };
  const viewer = await childViewer(session.user.id);
  if (!viewer) return { ok: false, error: "The firsts are not shared with you." };
  const mem = await prisma.milestoneMemory.findFirst({
    where: { id: String(memoryId ?? "").slice(0, 64), milestone: { journeyId: viewer.journeyId } },
    select: { id: true, userId: true },
  });
  if (!mem) return { ok: false, error: "That memory is no longer here." };
  if (mem.userId !== session.user.id && !viewer.household) {
    return { ok: false, error: "Only whoever added it, or the parents, can remove it." };
  }
  await prisma.milestoneMemory.delete({ where: { id: mem.id } });
  refresh();
  return { ok: true };
}
