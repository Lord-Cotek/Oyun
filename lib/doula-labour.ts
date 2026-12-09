import { prisma } from "@/lib/prisma";
import { notify } from "@/lib/notify";
import { labourStarting } from "@/lib/doula-rules";

/**
 * When she starts timing contractions after a gap, each doula she shares
 * her contractions with is told — the one thing in labour a doula most needs
 * to know, and only if she chose it (DoulaLink.shareLabour). Never more than
 * once per stretch: a contraction within two hours of the last one is not a
 * start. Called by the timer; a failure here never stops the timer.
 */
export async function tellDoulasLabour(journeyId: string, contractionId: string, startedAt: Date): Promise<number> {
  const before = await prisma.contraction.findFirst({
    where: { journeyId, id: { not: contractionId }, startedAt: { lt: startedAt } },
    orderBy: { startedAt: "desc" },
    select: { startedAt: true },
  });
  if (!labourStarting(before?.startedAt, startedAt)) return 0;
  const links = await prisma.doulaLink.findMany({
    where: { journeyId, endedAt: null, shareLabour: true },
    select: { id: true, doula: { select: { userId: true } }, journey: { select: { owner: { select: { name: true } } } } },
  });
  for (const l of links) {
    const first = l.journey.owner.name?.trim().split(/\s+/)[0] || "Your mother";
    await notify({
      userId: l.doula.userId,
      type: "doula",
      title: `${first} is timing contractions`,
      body: "She chose to share them with you. Open to follow along.",
      href: `/doula/f/${l.id}?tab=labour`,
      // Push and the bell only, never email: an email would hand a named
      // mother's labour to the mail provider, and health stays out of
      // third-party hands.
    }).catch(() => {});
  }
  return links.length;
}
