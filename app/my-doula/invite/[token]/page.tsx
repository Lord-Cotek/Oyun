import type { Metadata } from "next";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { doulaLine } from "@/lib/doula";
import { hashInviteToken } from "@/lib/clinician-invite";
import { OyunMark } from "@/components/ui/OyunMark";
import { AcceptInvite } from "@/components/my-doula/ShareChoices";

export const metadata: Metadata = { title: "An invitation from your doula", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * Where the link in a doula's invitation email lands.
 *
 * Says who is asking before anything else, then asks her to sign in (or make
 * an account) with the address it was sent to, then — if she has a journey of
 * her own — lets her choose what to share and accept. Nothing about her is
 * shown to the doula until she does.
 */
export default async function DoulaInvitePage({ params }: { params: { token: string } }) {
  const raw = String(params.token ?? "");
  const valid = raw.length >= 20 && raw.length <= 100 && /^[A-Za-z0-9_-]+$/.test(raw);
  const inv = valid
    ? await prisma.doulaInvite.findUnique({ where: { tokenHash: hashInviteToken(raw) }, include: { doula: true } })
    : null;
  const open = !!inv && !inv.acceptedAt && !inv.cancelledAt && !inv.declinedAt && inv.expiresAt > new Date();
  const session = await auth();
  const here = `/my-doula/invite/${raw}`;

  let body: React.ReactNode;
  if (!inv || !open) {
    body = (
      <>
        <h1 className="font-serif text-3xl leading-snug text-ink">
          {inv?.acceptedAt ? "This invitation has been accepted." : "This invitation is no longer open."}
        </h1>
        <p className="mt-3 prose-serif-sm text-muted">
          {inv?.acceptedAt
            ? "You can see your doula, and change what she sees, under “Your doula” in Oyun."
            : "It may have been answered, cancelled or run out. Ask your doula to send a new one."}
        </p>
        <Link href={inv?.acceptedAt ? "/my-doula" : "/"} className="mt-6 inline-block font-mono text-xs text-accent underline underline-offset-4">
          {inv?.acceptedAt ? "Open Your doula" : "Go to Oyun"}
        </Link>
      </>
    );
  } else {
    const intro = (
      <>
        <p className="eyebrow text-accent">An invitation</p>
        <h1 className="mt-2 font-serif text-3xl leading-snug text-ink">{doulaLine(inv.doula)}</h1>
        <p className="mt-2 prose-serif-sm text-ink/85">would like to be your doula in Oyun.</p>
        {inv.note && <p className="mt-4 whitespace-pre-line border-l-2 border-accent/50 pl-3 prose-serif-sm text-ink">{inv.note}</p>}
      </>
    );
    if (!session?.user?.id) {
      body = (
        <>
          {intro}
          <p className="mt-5 prose-serif-sm text-muted">Sign in, or create your free account, with {inv.email}.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link
              href={`/sign-up?callbackUrl=${encodeURIComponent(here)}&email=${encodeURIComponent(inv.email)}`}
              className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-mono text-xs font-medium text-on-accent"
            >
              Create my account
            </Link>
            <Link href={`/sign-in?callbackUrl=${encodeURIComponent(here)}`} className="inline-flex min-h-11 items-center rounded-lg border border-border px-5 font-mono text-xs text-ink">
              I already use Oyun
            </Link>
          </div>
        </>
      );
    } else {
      const me = await prisma.user.findUnique({ where: { id: session.user.id }, select: { email: true } });
      const own = await prisma.journey.findFirst({
        where: { ownerId: session.user.id, memberships: { some: { userId: session.user.id, role: "MOTHER" } } },
        orderBy: { createdAt: "desc" },
        select: { id: true, memberships: { where: { role: "PARTNER" }, select: { id: true }, take: 1 } },
      });
      if ((me?.email ?? "").toLowerCase() !== inv.email) {
        body = (
          <>
            {intro}
            <p className="mt-5 prose-serif-sm text-muted">
              This invitation was sent to {inv.email}. You are signed in with a different address. Please sign out and sign in with
              that one.
            </p>
          </>
        );
      } else if (!own) {
        body = (
          <>
            {intro}
            <p className="mt-5 prose-serif-sm text-muted">
              First, set up your pregnancy in Oyun — it takes a minute. Then come back to this link, or open “Your doula” in the
              menu, to accept.
            </p>
            <Link href="/onboarding" className="mt-4 inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-mono text-xs font-medium text-on-accent">
              Set up my pregnancy
            </Link>
          </>
        );
      } else {
        body = (
          <>
            {intro}
            <div className="mt-6">
              <AcceptInvite token={raw} doulaName={inv.doula.displayName} hasPartner={own.memberships.length > 0} />
            </div>
            <p className="mt-4 prose-serif-xs text-muted">
              You can change what she sees, or stop, at any time under “Your doula”.{" "}
              <Link href="/my-doula" className="underline underline-offset-4">
                Open Your doula
              </Link>
            </p>
          </>
        );
      }
    }
  }

  return (
    <main className="mx-auto max-w-lg px-6 py-12">
      <Link href="/" className="mb-6 flex items-center gap-2">
        <OyunMark size={26} className="text-ink" />
        <span className="font-serif text-lg text-ink">Oyun</span>
      </Link>
      <div className="rounded-2xl border border-border bg-surface p-7">{body}</div>
    </main>
  );
}
