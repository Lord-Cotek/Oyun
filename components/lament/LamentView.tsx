import { prisma } from "@/lib/prisma";
import { getJourneyMembers } from "@/lib/data";
import { griefWordIn } from "@/lib/voice-content";
import { isGeneral } from "@/lib/voice";
import { Card } from "@/components/ui/Card";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { OyunMark } from "@/components/ui/OyunMark";
import { Verse } from "@/components/ui/Verse";
import { Button } from "@/components/ui/Button";
import { RemembranceForm } from "@/components/lament/RemembranceForm";
import { Reactions } from "@/components/Reactions";
import { getReactionsFor } from "@/lib/reactions";
import { REMEMBRANCE_EMOJIS } from "@/lib/remembrance";
import { BeginAgain } from "@/components/lament/BeginAgain";

/** The mother's grief companion — memorial, lament, the circle drawn near. */
export async function LamentView({
  journeyId,
  babyName,
  lossAt,
  viewerName,
  voice,
  viewerId,
}: {
  journeyId: string;
  babyName: string | null;
  lossAt: Date | null;
  viewerName: string | null;
  /** How Oyun speaks to her — see lib/voice.ts. Without religious content
   *  the memorial says the same true things without claiming God for them. */
  voice?: string | null;
  /** Whoever is reading, for their own reactions under each word. */
  viewerId?: string;
}) {
  const general = isGeneral(voice);
  const lament = griefWordIn(voice);
  const [members, remembrances] = await Promise.all([
    getJourneyMembers(journeyId),
    prisma.remembrance.findMany({
      where: { journeyId },
      orderBy: { createdAt: "desc" },
      include: { author: { select: { name: true } } },
      take: 50,
    }),
  ]);
  const supporters = members.filter((m) => m.role !== "MOTHER");

  // A heart or a hug under each word, so a word left in grief is answered.
  const remReactions = await getReactionsFor("REMEMBRANCE", remembrances.map((r) => r.id), viewerId ?? "");

  return (
    <main className="mx-auto max-w-shell px-6 py-10">
      {/* Memorial */}
      <div className="animate-fade-up text-center">
        <OyunMark size={44} className="mx-auto mb-6 text-ink" />
        <Eyebrow className="mb-3 text-accent2">{general ? "Always your child" : "Held in the hands of God"}</Eyebrow>
        <h1 className="font-serif text-4xl leading-tight text-ink md:text-5xl">
          {babyName ? `In memory of ${babyName}` : "In memory of your little one"}
        </h1>
        <p className="mt-4 font-mono text-xs uppercase tracking-widest text-muted">
          {lossAt
            ? lossAt.toLocaleDateString(undefined, {
                year: "numeric",
                month: "long",
                day: "numeric",
              })
            : general
              ? "Known and loved"
              : "Known and loved by their Maker"}
        </p>
        <p className="mx-auto mt-6 max-w-prose prose-serif-sm text-muted">
          {general
            ? "There are no words that make this right, and we will not pretend otherwise. Your child was real, and loved, and is worth remembering for as long as you want to remember them. We are so sorry. You do not walk this alone."
            : "There are no words that make this right, and we will not pretend otherwise. Your child was fully known and fully loved by God before they were known by anyone else. We are so sorry. You do not walk this alone."}
        </p>
      </div>

      <div className="mt-12 grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <div className="space-y-4">
          <Card className="p-8">
            <Eyebrow className="mb-4 text-accent2">
              {general ? `A word for today · ${lament.ref}` : "A word for today"}
            </Eyebrow>
            {/* Oyun's own words carry no reference, so no quotation marks. */}
            <Verse text={lament.text} reference={general ? "" : lament.ref} size="lg" />
            <p className="mt-6 border-t border-border pt-6 prose-serif-sm text-muted">
              {lament.reflection}
            </p>
          </Card>

          <Card className="p-8">
            <Eyebrow className="mb-4">Words of remembrance</Eyebrow>
            <p className="mb-5 prose-serif-xs text-muted">
              A place to keep what you and those who love you want to remember —
              {general ? "a name spoken, a memory, a hope held." : "a name spoken, a prayer, a hope held."} These are yours to keep.
            </p>
            <RemembranceForm />
            <div id="remembrance" className="notif-target mt-6 space-y-3 border-t border-border pt-5">
              {remembrances.length === 0 ? (
                <p className="prose-serif-xs text-muted">
                  Nothing written yet. When you or your circle are ready, a first
                  word can be very small.
                </p>
              ) : (
                remembrances.map((r) => (
                  <div key={r.id} className="rounded-lg border border-border bg-bg p-4">
                    <p className="whitespace-pre-wrap font-serif text-base leading-relaxed text-ink">
                      {r.body}
                    </p>
                    <p className="mt-3 font-mono text-xs uppercase tracking-widest text-muted">
                      {r.author.name ?? "A loved one"} ·{" "}
                      {r.createdAt.toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                      })}
                    </p>
                    <div className="mt-3">
                      <Reactions
                        targetType="REMEMBRANCE"
                        targetId={r.id}
                        initial={remReactions[r.id] ?? { counts: {}, mine: [] }}
                        only={REMEMBRANCE_EMOJIS}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="border-accent2/30 bg-accent2/[0.05] p-6">
            <Eyebrow className="mb-3 text-accent2">You are not alone</Eyebrow>
            {supporters.length > 0 ? (
              <>
                <p className="mb-4 prose-serif-xs text-muted">
                  These people have been told, and they are with you. Let them
                  near — you do not have to be strong, or to have words.
                </p>
                <ul className="space-y-2">
                  {supporters.map((m) => (
                    <li key={m.id} className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent2/15 font-serif text-sm text-accent2">
                        {(m.user.name ?? "?").charAt(0).toUpperCase()}
                      </span>
                      <span className="font-mono text-sm text-ink">
                        {m.user.name ?? m.user.email}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <>
                <p className="mb-4 prose-serif-xs text-muted">
                  {general
                    ? "Please don’t carry this by yourself. Invite someone to walk with you — a partner, a friend, someone who will simply be present."
                    : "Please don’t carry this by yourself. Invite someone to walk with you — a spouse, a friend, someone from your church who will simply be present."}
                </p>
                <Button href="/circle" variant="ghost" className="w-full">
                  Invite someone near
                </Button>
              </>
            )}
          </Card>

          {general ? (
            <Card className="p-6">
              <Eyebrow className="mb-3">Let people in</Eyebrow>
              <p className="prose-serif-xs text-muted">
                Grief was never meant to be carried in private. Tell the people who love you, and let them sit
                with you. Your midwife or doctor can also put you in touch with someone who supports parents
                after a loss — asking is a strength, not a failure.
              </p>
            </Card>
          ) : (
            <Card className="p-6">
              <Eyebrow className="mb-3">Lean on the Body</Eyebrow>
              <p className="prose-serif-xs text-muted">
                Tell your pastor and your church. Grief was never meant to be
                private. The people of God are meant to weep with those who weep
                (Romans 12:15) — let them.
              </p>
            </Card>
          )}

          <Card className="p-6">
            <Eyebrow className="mb-3 text-accent2">Agbebi is here</Eyebrow>
            <p className="prose-serif-xs text-muted">
              {general ? "If you want to talk," : "If you want to pray,"} or simply not be alone with your thoughts,
              Agbebi will sit with you — gently, and for as long as you need. She
              is the quiet mark in the corner.
            </p>
          </Card>
        </div>
      </div>

      <div className="mt-12 border-t border-border pt-8">
        <BeginAgain />
      </div>
    </main>
  );
}
