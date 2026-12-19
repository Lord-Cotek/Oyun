import type { Metadata } from "next";
import { LetterOwnerTools } from "@/components/letters/LetterOwnerTools";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getActiveMembership, getOneLetter } from "@/lib/data";
import { followToItsJourney } from "@/lib/journey-hop";
import { isHousehold } from "@/lib/roles";
import { SiteHeader } from "@/components/SiteHeader";
import { Reactions } from "@/components/Reactions";
import { LetterReplies } from "@/components/letters/LetterReplies";
import { letterAccess } from "@/lib/letter-access";

/**
 * One letter, on a page of its own.
 *
 * ── Why ──────────────────────────────────────────────────────────────────
 * Same reason a post has one. `/letters#letter-…` needs four things to line
 * up before it works — the right tab open, the letter inside the page's
 * limit, an anchor drawn for it, and the scroll surviving whatever loads
 * afterwards — and it was failing at least two of them: letters older than
 * the page limit were never on the page, and a letter to the baby had no
 * anchor at all. So the notification opened the top of the room and left the
 * reader to find it.
 *
 * None of those four exist here.
 *
 * ── Who may open it ──────────────────────────────────────────────────────
 * The same two people the room is for. Letters are the one place in this app
 * the circle cannot follow, and a link is not a way round that: anybody else
 * is sent to the journey exactly as they are at /letters.
 */

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  // Deliberately says nothing about the letter. This title reaches a phone's
  // tab list and a browser's history, which are places a letter between two
  // people has no business appearing.
  return { title: "A letter", robots: { index: false, follow: false } };
}

export default async function OneLetter({
  params,
}: {
  params: { id: string };
}) {
  const session = await auth();
  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/letters/${params.id}`);
  }
  const active = await getActiveMembership(session.user.id);
  if (!active) redirect("/onboarding");
  // A notice from another of their journeys opens that journey first.
  await followToItsJourney({
    kind: "letter",
    id: params.id,
    userId: session.user.id,
    activeJourneyId: active.journey.id,
    path: `/letters/${params.id}`,
  });
  // The two of them; somebody in the circle only for a letter of their own
  // to the baby, while the parents allow it — lib/letter-access.ts decides.
  if (!isHousehold(active.role) && !(await letterAccess(session.user.id, params.id)).ok) redirect("/journey");

  const letter = await getOneLetter(
    params.id,
    active.journey.id,
    session.user.id,
  );
  if (!letter) notFound();

  const mine = letter.authorId === session.user.id;
  const who = mine
    ? "You"
    : letter.authorName?.trim().split(/\s+/)[0] || "Someone";

  return (
    <>
      <SiteHeader active="letters" />
      <main className="mx-auto max-w-shell px-6 pb-10">
        <Link
          href="/letters"
          className="mt-6 inline-flex min-h-11 items-center font-mono text-xs uppercase tracking-widest text-muted hover:text-accent"
        >
          ← All letters
        </Link>

        <h1 className="sr-only">A letter</h1>
        <div className="mt-4 max-w-2xl">
          {/* One surface, not a card inside a card: the letter is the card. */}
          <div>
            <div
              className={`rounded-xl border p-5 sm:p-6 ${
                mine
                  ? "border-accent/30 bg-accent/[0.05]"
                  : "border-border bg-bg"
              }`}
            >
              <p className="whitespace-pre-wrap font-serif text-base leading-relaxed text-ink">
                {letter.body}
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono text-xs uppercase tracking-widest text-muted">
                  {who} ·{" "}
                  {new Date(letter.createdAt).toLocaleDateString(undefined, {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
                  {letter.toBaby ? " · to the baby" : ""}
                </p>
                <Reactions
                  targetType="LETTER"
                  targetId={letter.id}
                  initial={letter.reactions}
                  align="end"
                />
              </div>
              {mine && <LetterOwnerTools id={letter.id} body={letter.body} />}
              <LetterReplies
                letterId={letter.id}
                replies={letter.replies}
                viewerId={session.user.id}
                fallbackName={who}
              />
            </div>
          </div>
        </div>
      </main>
    </>
  );
}
