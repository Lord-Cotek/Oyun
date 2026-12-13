import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { doulaOf, doulaVoiceNote } from "@/lib/doula";
import { familyList, sharesLine } from "@/lib/doula-db";
import { CopyText } from "@/components/doctor/CopyText";
import { DoulaProfileForm, InviteFamilyForm, InviteRowActions } from "@/components/doula/DoulaForms";
import { firstName } from "@/lib/names";

export const metadata: Metadata = { title: "Families" };
export const dynamic = "force-dynamic";

const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * The doula's home: the families she works with, the invitations still out,
 * her code, and her profile as families see it.
 */
export default async function DoulaHome() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/doula");
  const doula = await doulaOf(session.user.id);
  if (!doula) redirect("/doula/join");

  const [families, invites, me] = await Promise.all([
    familyList(doula.id),
    prisma.doulaInvite.findMany({
      where: { doulaId: doula.id, acceptedAt: null, cancelledAt: null, declinedAt: null },
      orderBy: { sentAt: "desc" },
      take: 50,
      select: { id: true, email: true, motherName: true, sentAt: true, expiresAt: true },
    }),
    prisma.user.findUnique({ where: { id: session.user.id }, select: { voice: true } }),
  ]);
  const now = new Date();
  // New messages from each family since she last read their thread.
  const reads = new Map(
    (await prisma.doulaRead.findMany({ where: { userId: session.user.id, linkId: { in: families.map((f) => f.linkId) } }, select: { linkId: true, readAt: true } })).map((r) => [r.linkId, r.readAt]),
  );
  const unread = new Map(
    await Promise.all(
      families.map(async (f) => {
        const since = reads.get(f.linkId);
        const n = await prisma.doulaMessage.count({ where: { linkId: f.linkId, fromDoula: false, ...(since ? { createdAt: { gt: since } } : {}) } });
        return [f.linkId, n] as const;
      }),
    ),
  );

  return (
    <main className="mx-auto max-w-4xl px-4 pb-16 pt-6 sm:px-6">
      <p className="eyebrow text-accent">Your families</p>
      <h1 className="mt-1 font-serif text-3xl text-ink">Hello, {firstName(doula.displayName) ?? "there"}.</h1>

      <section aria-labelledby="families" className="mt-6">
        <h2 id="families" className="sr-only">
          Families
        </h2>
        {families.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface p-6">
            <p className="font-serif text-xl text-ink">No families yet.</p>
            <p className="mt-1 max-w-prose prose-serif-sm text-muted">
              Invite a mother by email below, or give her your code. She chooses what to share with you when she accepts.
            </p>
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {families.map((f) => (
              <li key={f.linkId}>
                <Link href={`/doula/f/${f.linkId}`} className="block rounded-2xl border border-border bg-surface p-5 transition-colors hover:border-accent">
                  <p className="font-serif text-xl text-ink">
                    {f.name}
                    {f.partner ? <span className="text-muted"> &amp; {f.partner}</span> : null}
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-muted">
                    {f.stage}
                    {!f.born && !f.loss ? ` · due ${day(f.dueDate)}` : ""}
                  </p>
                  <p className="mt-2 prose-serif-xs text-muted">{sharesLine(f.shares)}</p>
                  {(unread.get(f.linkId) ?? 0) > 0 && (
                    <p className="mt-2 font-mono text-[0.6875rem] uppercase tracking-widest text-accent" data-testid="family-unread">
                      {unread.get(f.linkId)} new {unread.get(f.linkId) === 1 ? "message" : "messages"}
                    </p>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="invite" className="mt-8 rounded-2xl border border-border bg-surface p-5">
        <h2 id="invite" className="font-serif text-xl text-ink">
          Invite a family
        </h2>
        <p className="mb-4 mt-1 prose-serif-xs text-muted">You invite the mother. She decides whether her partner joins in.</p>
        <InviteFamilyForm />
        {invites.length > 0 && (
          <div className="mt-6 border-t border-border pt-4">
            <p className="eyebrow mb-2 text-muted">Waiting for an answer</p>
            <ul className="divide-y divide-border/70">
              {invites.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0 prose-serif-sm text-ink">
                    {i.motherName ? `${i.motherName} · ` : ""}
                    <span className="break-all">{i.email}</span>
                    <span className="block font-mono text-[0.6875rem] text-muted">
                      Sent {day(i.sentAt)} · {i.expiresAt > now ? `open until ${day(i.expiresAt)}` : "expired"}
                    </span>
                  </span>
                  <InviteRowActions inviteId={i.id} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section aria-labelledby="code" className="mt-6 rounded-2xl border border-border bg-surface p-5">
        <h2 id="code" className="font-serif text-xl text-ink">
          Your doula code
        </h2>
        <p className="mt-1 prose-serif-xs text-muted">
          A mother who already uses Oyun can type this under “Your doula” to join you.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <span className="font-mono text-2xl tracking-widest text-ink" data-testid="doula-code">
            {doula.code}
          </span>
          <CopyText value={doula.code} />
        </div>
      </section>

      <details className="mt-6 rounded-2xl border border-border bg-surface p-5">
        <summary className="cursor-pointer font-serif text-xl text-ink">Your profile, as families see it</summary>
        <div className="mt-4">
          <DoulaProfileForm
            profile={{
              displayName: doula.displayName,
              practice: doula.practice,
              area: doula.area,
              bio: doula.bio,
              training: doula.training,
              phone: doula.phone,
              website: doula.website,
            }}
          />
          <p className="mt-4 prose-serif-xs text-muted">{doulaVoiceNote(me?.voice, false)}</p>
        </div>
      </details>
    </main>
  );
}
