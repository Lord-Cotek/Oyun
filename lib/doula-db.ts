import { prisma } from "@/lib/prisma";
import { computePosition, gestationLabel } from "@/lib/stage";

/**
 * What a doula's family list shows about each family — only live links, and
 * only facts any doula of hers may see: her name, her stage, what she shares.
 * Nothing from the records themselves is read here.
 */
export async function familyList(doulaId: string) {
  const links = await prisma.doulaLink.findMany({
    where: { doulaId, endedAt: null },
    orderBy: { createdAt: "desc" },
    include: {
      journey: {
        select: {
          id: true,
          dueDate: true,
          status: true,
          babyCount: true,
          owner: { select: { name: true, email: true } },
          memberships: { where: { role: "PARTNER" }, select: { user: { select: { name: true } } }, take: 1 },
        },
      },
      views: { orderBy: { at: "desc" }, take: 1, select: { at: true } },
    },
  });
  const now = new Date();
  return links.map((l) => {
    const pos = computePosition(l.journey.dueDate, now);
    return {
      linkId: l.id,
      name: l.journey.owner.name?.trim() || l.journey.owner.email || "A mother",
      partner: l.partnerSees ? l.journey.memberships[0]?.user.name?.trim() || null : null,
      stage:
        l.journey.status === "LOSS"
          ? "Pregnancy loss recorded"
          : pos.born
            ? `Month ${pos.month} after birth`
            : gestationLabel(pos.week ?? 0, pos.dayInWeek ?? 0),
      week: pos.born ? null : pos.week ?? null,
      dueDate: l.journey.dueDate,
      born: pos.born,
      loss: l.journey.status === "LOSS",
      since: l.createdAt,
      lastViewed: l.views[0]?.at ?? null,
      shares: {
        birthPrep: l.shareBirthPrep,
        appointments: l.shareAppointments,
        health: l.shareHealth,
        labour: l.shareLabour,
      },
    };
  });
}

/** What she shares, as a short line for a list. */
export function sharesLine(s: { birthPrep: boolean; appointments: boolean; health: boolean; labour: boolean }): string {
  const parts = [
    s.birthPrep ? "birth preferences" : null,
    s.appointments ? "appointments" : null,
    s.health ? "health report" : null,
    s.labour ? "contractions on the day" : null,
  ].filter(Boolean);
  return parts.length ? `Shares ${parts.join(", ")}` : "Shares no records — lessons and messages only";
}
