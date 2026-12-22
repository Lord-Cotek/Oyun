import { prisma } from "@/lib/prisma";
import { notify } from "@/lib/notify";

/**
 * The doula the birth form offers to tell: her latest live link. Her
 * partner is offered it only where she let him into that link
 * (DoulaLink.partnerSees), so the form never names a doula he can't see.
 */
export async function linkedDoulaName(journeyId: string, forPartner: boolean): Promise<string | null> {
  const link = await prisma.doulaLink.findFirst({
    where: { journeyId, endedAt: null, ...(forPartner ? { partnerSees: true } : {}) },
    orderBy: { createdAt: "desc" },
    select: { doula: { select: { displayName: true } } },
  });
  return link?.doula.displayName ?? null;
}

/**
 * When the birth is logged and the box to tell her doula was left ticked,
 * each doula on a live link hears that the baby has arrived. Push and the
 * bell only, never email, and no detail beyond the arrival itself.
 */
export async function tellDoulasBirth(journeyId: string, motherName: string | null | undefined, babyCount: number): Promise<void> {
  const links = await prisma.doulaLink.findMany({
    where: { journeyId, endedAt: null },
    select: { id: true, doula: { select: { userId: true } } },
  });
  const mother = motherName?.trim().split(/\s+/)[0] || "A family you walk with";
  await Promise.all(
    links.map((l) =>
      notify({
        userId: l.doula.userId,
        type: "doula",
        title: `${mother}'s ${babyCount > 1 ? "babies have" : "baby has"} arrived`,
        body: "The birth has been logged on Oyun.",
        // The family's own page, as the labour notice does (lib/doula-labour.ts).
        href: `/doula/f/${l.id}`,
      }).catch(() => {}),
    ),
  );
}
