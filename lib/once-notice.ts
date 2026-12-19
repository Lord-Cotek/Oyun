import { prisma } from "@/lib/prisma";

/**
 * Claim the right to send one notice to one person, named by a key
 * ("labour:<journeyId>:2027-02-10", "loss-due:<journeyId>:2027"). True the
 * first time, false for ever after: the unique [userId, key] decides, so two
 * taps, two cron sweeps or two servers racing still send it once.
 *
 * Claimed BEFORE the send. A notice that fails after the claim is lost
 * rather than repeated, which for "labour has started" or a remembrance is
 * the right way round: twice is worse than a quiet miss of one push (the
 * bell row is written regardless — see lib/notify.ts).
 */
export async function onceNotice(userId: string, key: string): Promise<boolean> {
  try {
    await prisma.onceNotice.create({ data: { userId, key: key.slice(0, 190) } });
    return true;
  } catch {
    return false;
  }
}

/** Give a claim back — when nothing was actually sent after all. */
export async function releaseOnce(userId: string, key: string): Promise<void> {
  await prisma.onceNotice.deleteMany({ where: { userId, key: key.slice(0, 190) } }).catch(() => {});
}
