"use server";

import { prisma } from "@/lib/prisma";
import { notify } from "@/lib/notify";
import { prayingScope } from "@/lib/praying-scope";
import { onceNotice } from "@/lib/once-notice";

/**
 * "Let them know": telling someone on the family's prayer list that they are
 * being prayed for, when they are in this circle on Oyun. Anyone else is told
 * by the family themselves, with a message the page drafts for them
 * (WhatsApp, text or email), so nothing leaves the app without their own tap.
 *
 * Once a day per name and person (OnceNotice), so a second tap never sends a
 * second notice. Only the two who keep the list can send it, as with every
 * other change to the list. The same shape as Ìdílé's app/worship/tell-actions.ts.
 */
type Result = { ok: true; name: string; already: boolean } | { ok: false; error: string };

const snip = (t: string | null | undefined, max = 90) => {
  const s = (t ?? "").trim();
  return s ? (s.length > max ? `${s.slice(0, max)}…` : s) : undefined;
};

export async function tellPrayingFor(id: string, userId: string): Promise<Result> {
  const scope = await prayingScope();
  if (!scope) return { ok: false, error: "Please sign in again." };
  if (!scope.canKeep) return { ok: false, error: "Only those who keep the family's prayers can send this." };

  const row = await prisma.prayingFor.findFirst({
    where: { id: String(id).slice(0, 40), ...scope.owner, answeredAt: null, stoppedAt: null },
    select: { id: true, name: true, request: true },
  });
  if (!row) return { ok: false, error: "That name is no longer on the list." };

  const target = String(userId).slice(0, 40);
  if (target === scope.userId) return { ok: false, error: "That's you. Pick someone else." };
  const member = await prisma.membership.findFirst({
    where: { journeyId: scope.owner.journeyId, userId: target },
    select: { user: { select: { name: true } } },
  });
  if (!member) return { ok: false, error: "They're not in this circle on Oyun any more." };

  const me = await prisma.user.findUnique({ where: { id: scope.userId }, select: { name: true } });
  const first = me?.name?.trim().split(/\s+/)[0] || "Someone";
  const theirName = member.user.name?.trim().split(/\s+/)[0] || row.name;

  const day = new Date().toISOString().slice(0, 10);
  if (!(await onceNotice(target, `tell-praying:${row.id}:${day}`))) {
    return { ok: true, name: theirName, already: true };
  }

  const said = snip(row.request);
  await notify({
    userId: target,
    type: "prayer",
    title: `${first} and the family are praying for you 🙏`,
    body: said ? `${first} let you know. ${said}` : `${first} let you know.`,
    // Their own voice: the same news, plainly, for someone who chose Oyun
    // without religious content (lib/voice.ts).
    plain: {
      title: `${first} and the family are thinking of you`,
      body: said ? `${first} let you know. ${said}` : `${first} let you know.`,
    },
    href: "/journey",
  });
  return { ok: true, name: theirName, already: false };
}
