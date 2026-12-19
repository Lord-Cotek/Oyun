import { firstName as firstNameOf } from "@/lib/names";
import {
  getLatestMotherCheckIn,
  getOpenNudges,
  getSupportSummary,
  ownsJourney,
} from "@/lib/data";
import { getReactionsFor } from "@/lib/reactions";
import { prisma } from "@/lib/prisma";
import { Reactions } from "@/components/Reactions";
import { walkStage, STAGE_LABEL } from "@/lib/accountability";
import { circleDailyIn, circleWeeklyIn } from "@/lib/voice-content";
import { isGeneral } from "@/lib/voice";
import { type Stage } from "@/lib/journey";
import { MOOD_META } from "@/lib/moods";
import { Card } from "@/components/ui/Card";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { Verse } from "@/components/ui/Verse";
import { PageHero } from "@/components/ui/PageHero";
import { Icon } from "@/components/ui/Icon";
import { Pressable } from "@/components/ui/Pressable";
import { type Role } from "@prisma/client";
import { supporterFraming } from "@/lib/roles";
import { type FeedPost } from "@/lib/feed-query";
import { LatestFromFamily } from "@/components/feed/LatestFromFamily";
import { JourneyProgress } from "@/components/JourneyProgress";
import { SupportActions } from "@/components/journey/SupportActions";
import { mySupportToday, supportRecipients } from "@/lib/support-notes";
import { NudgeList } from "@/components/journey/NudgeList";
import { EncouragementBox } from "@/components/journey/EncouragementBox";

const MOOD_TONE_TEXT: Record<string, string> = {
  negative: "text-negative",
  accent2: "text-accent2",
  muted: "text-ink",
  accent: "text-accent",
  positive: "text-positive",
};

/**
 * The home of everyone walking alongside — an accountability partner, a close
 * relative, a dear friend. They see life as the family shares it, they can
 * rejoice and pray, and they can send a word. They never see the household's
 * private rooms (letters, her care journal, family worship).
 *
 * The welcome is shaped by why they came: an accountability partner is here
 * for spiritual friendship, a grandmother is here to see the baby. Same
 * access, same call to pray — different framing.
 */
export async function AccountabilityView({
  journeyId,
  circleSeesChild = false,
  userId,
  role,
  motherName,
  stage,
  stageLabel,
  progress,
  born,
  week,
  month,
  familyPosts = [],
  todayLabel,
  voice,
}: {
  journeyId: string;
  circleSeesChild?: boolean;
  userId: string;
  role: Role;
  motherName: string;
  stage: Stage;
  stageLabel: string;
  progress: number;
  born: boolean;
  week?: number;
  month?: number;
  familyPosts?: FeedPost[];
  todayLabel?: string;
  /** How Oyun speaks to this reader — see lib/voice.ts. `stage` arrives
   *  already in this voice; the circle's own guidance is chosen here. */
  voice?: string | null;
}) {
  const general = isGeneral(voice);
  const [herMood, nudges, support, me, hasOwnJourney, recipients] = await Promise.all([
    getLatestMotherCheckIn(journeyId, "CIRCLE"),
    getOpenNudges(journeyId, userId),
    getSupportSummary(journeyId, userId),
    prisma.user.findUnique({ where: { id: userId }, select: { name: true, timeZone: true } }),
    ownsJourney(userId),
    supportRecipients(journeyId),
  ]);
  // What they have already marked today, in their own day — and her husband,
  // whom the circle may pray for too.
  const mineToday = await mySupportToday(journeyId, userId, me?.timeZone ?? null);
  const husband = recipients.partners[0] ?? null;
  const idileUrl = process.env.NEXT_PUBLIC_IDILE_URL;
  // Only when she has opened her mood to the circle — see Journey.moodAudience.
  const latest = herMood.checkIn;
  const moodHidden = herMood.hidden;
  const mood = latest ? MOOD_META[latest.mood] : null;
  const latestReactions = latest
    ? (await getReactionsFor("CHECKIN", [latest.id], userId))[latest.id]
    : null;
  const stageKey = walkStage({ born, week, month });
  const today = circleDailyIn(voice, stageKey);
  const thisWeek = circleWeeklyIn(voice, stageKey);
  const firstName = firstNameOf(me?.name);
  const framing = supporterFraming(role, motherName, voice);

  return (
    <main className="mx-auto max-w-shell px-6 pb-10">
      <PageHero
        greeting={firstName ? `Hello, ${firstName}.` : undefined}
        eyebrow={`${framing.eyebrow} · ${stageLabel}`}
        title={framing.title}
      >
        <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div id="how-she-is" className="notif-target rounded-xl border border-border bg-bg/50 p-6">
            <Eyebrow className="mb-3">How {motherName} is</Eyebrow>
            {mood ? (
              <>
                <p className={`font-serif text-2xl ${MOOD_TONE_TEXT[mood.tone]}`}>
                  {mood.label}
                </p>
                <p className="mt-2 prose-serif-xs text-muted">
                  {/* Her words only when she chose to share them. */}
                  {latest?.shareNote && latest.note?.trim() ? `"${latest.note}"` : mood.blurb}
                </p>
                {latest && latestReactions && (
                  <div className="mt-4 border-t border-border pt-4">
                    <p className="mb-2 font-mono text-xs uppercase tracking-widest text-muted">
                      Let them know you saw
                    </p>
                    <Reactions
                      targetType="CHECKIN"
                      targetId={latest.id}
                      initial={latestReactions}
                    />
                  </div>
                )}
              </>
            ) : (
              <p className="prose-serif-xs text-muted">
                {moodHidden
                  ? general
                    ? `${motherName} keeps how she is close to home for now. A word from you is always welcome.`
                    : `${motherName} keeps how she is close to home for now. A word or a prayer from you is always welcome.`
                  : <>{motherName} hasn&rsquo;t shared a check-in yet. When she does, you&rsquo;ll see it here — a cue to reach out.</>}
              </p>
            )}
          </div>

          <div className="rounded-xl border border-accent/30 bg-accent/[0.08] p-6">
            <p className="eyebrow mb-2 text-accent">
              Today · {STAGE_LABEL[stageKey]}
            </p>
            <p className="font-serif text-xl leading-snug text-ink">
              {today.text}
            </p>
            <p className="mt-3 border-t border-accent/20 pt-3 font-mono text-xs leading-relaxed text-muted">
              {general ? (
                today.verse.text
              ) : (
                <>
                  “{today.verse.text}”
                  <span className="mt-1 block uppercase tracking-widest text-accent">
                    {today.verse.ref}
                  </span>
                </>
              )}
            </p>
          </div>
        </div>
      </PageHero>

      <div className="mt-6">
        <JourneyProgress progress={progress} label={stageLabel} />
      </div>

      <Card className="mt-4 border-accent2/30 bg-accent2/[0.05] p-8">
        <Eyebrow className="mb-3">This week</Eyebrow>
        <p className="font-serif text-xl leading-snug text-ink">
          {thisWeek.text}
        </p>
        <div className="mt-5 border-t border-border pt-5">
          <Verse text={thisWeek.verse.text} reference={thisWeek.verse.ref} />
        </div>
      </Card>

      {/* Life as the family shares it — the reason most people are here. */}
      <div className="mt-6">
        <LatestFromFamily posts={familyPosts} greeting={todayLabel} plain={general} />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Pressable
          href="/life"
          press="row"
          className="surface-premium flex items-center justify-between rounded-2xl border border-border p-5 hover:border-accent/50"
        >
          <div>
            <p className="font-serif text-lg text-ink">Life</p>
            <p className="font-mono text-xs uppercase tracking-widest text-muted">
              Share, react, and reply
            </p>
          </div>
          <span className="font-mono text-accent">→</span>
        </Pressable>
        <Pressable
          href="/prayer"
          press="row"
          className="surface-premium flex items-center justify-between rounded-2xl border border-border p-5 hover:border-accent/50"
        >
          <div>
            <p className="font-serif text-lg text-ink">{general ? "Support wall" : "Prayer wall"}</p>
            <p className="font-mono text-xs uppercase tracking-widest text-muted">
              What to carry for them
            </p>
          </div>
          <span className="font-mono text-accent">→</span>
        </Pressable>
        {/* Only when she has opened the children's pages to the circle —
            see lib/child-access.ts. */}
        {circleSeesChild && (
          <>
            <Pressable
              href="/child"
              press="row"
              className="surface-premium flex items-center justify-between rounded-2xl border border-border p-5 hover:border-accent/50"
            >
              <div>
                <p className="font-serif text-lg text-ink">The little ones</p>
                <p className="font-mono text-xs uppercase tracking-widest text-muted">
                  Firsts, and memories to add
                </p>
              </div>
              <span className="font-mono text-accent">→</span>
            </Pressable>
            <Pressable
              href="/letters"
              press="row"
              className="surface-premium flex items-center justify-between rounded-2xl border border-border p-5 hover:border-accent/50"
            >
              <div>
                <p className="font-serif text-lg text-ink">Write to the baby</p>
                <p className="font-mono text-xs uppercase tracking-widest text-muted">
                  A letter they will keep
                </p>
              </div>
              <span className="font-mono text-accent">→</span>
            </Pressable>
          </>
        )}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <div className="min-w-0 space-y-4">
          <Card className="p-8">
            <Eyebrow className="mb-3">Send them a word</Eyebrow>
            <p className="mb-4 prose-serif-xs text-muted">
              {general
                ? `A sentence of encouragement, sent to ${motherName}. Short and real is better than long and perfect.`
                : `A sentence of Scripture or encouragement, sent to ${motherName}. Keep pointing them past yourself, to the Lord.`}
            </p>
            <EncouragementBox toName={motherName} verseRef={general ? undefined : stage.verse.ref} />
          </Card>

          <Card className="p-8">
            <Eyebrow className="mb-3">{general ? "Hold them in mind" : "Pray for them"}</Eyebrow>
            <p className="prose-serif-sm text-muted">
              {stage.prayerPoint}
            </p>
            <div className="mt-6 border-t border-border pt-5">
              <Verse text={stage.verse.text} reference={stage.verse.ref} />
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="p-8">
            <SupportActions
              giver="CIRCLE"
              partnerName={husband?.name ?? null}
              prayedToday={mineToday.prayed.toIds.length > 0}
              reachedOutToday={mineToday.reachedOut.toIds.length > 0}
              myWord={mineToday.prayed.text ?? mineToday.reachedOut.text}
              streak={support.streak}
              prayedLast7={support.prayedLast7}
              motherName={motherName}
              voice={voice}
            />
          </Card>

          <Card>
            <Eyebrow className="mb-3">Your reminders</Eyebrow>
            <NudgeList
              motherName={motherName}
              nudges={nudges.map((n) => ({
                id: n.id,
                text: n.text,
                dueAt: n.dueAt.toISOString(),
              }))}
            />
          </Card>

          {((idileUrl && !general) || !hasOwnJourney) && (
            <Card className="border-accent2/30 bg-accent2/[0.05]">
              <Eyebrow className="mb-3">And your own home</Eyebrow>
              <p className="mb-4 prose-serif-xs text-muted">
                You are carrying someone else&rsquo;s season well. Your own
                family is worth tending too.
              </p>
              <div className="space-y-2">
                {/* Ìdílé is written for families of faith — offered to the
                    faith voice only until it has the same choice. */}
                {idileUrl && !general && (
                  <a
                    href={idileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-3 rounded-lg border border-border bg-bg px-4 py-3 transition-colors hover:border-accent"
                  >
                    <span className="min-w-0">
                      <span className="block font-serif text-base text-ink">
                        Ìdílé — for your household
                      </span>
                      <span className="block font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
                        Family worship, prayer &amp; discipleship
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-accent">→</span>
                  </a>
                )}
                {!hasOwnJourney && (
                  <Pressable
                    href="/onboarding"
                    press="row"
                    className="flex items-center justify-between gap-3 rounded-lg border border-border bg-bg px-4 py-3 hover:border-accent"
                  >
                    <span className="min-w-0">
                      <span className="block font-serif text-base text-ink">
                        Expecting yourself?
                      </span>
                      <span className="block font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
                        {/* The fear is never "can I?" — it is "will I lose
                            this?". Somebody who has prayed for a friend for six
                            months will not press a button that might take that
                            away, so the line says what stays rather than what
                            is added. Nothing does go away: a person may belong
                            to any number of journeys and move between them. */}
                        Start your own — you stay in {motherName}&rsquo;s circle
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-accent">→</span>
                  </Pressable>
                )}
              </div>
            </Card>
          )}

          {general ? (
            <Card>
              <div className="mb-3 flex items-center gap-2 text-accent">
                <Icon name="users" size={16} />
                <span className="eyebrow">Point them to their people</span>
              </div>
              <p className="prose-serif-xs text-muted">
                No one person can carry a family. Keep encouraging {born ? "them" : "the two of them"} towards
                the wider circle — other friends, family, and the parents around them — not only towards you.
              </p>
            </Card>
          ) : (
            <Card>
              <div className="mb-3 flex items-center gap-2 text-accent">
                <Icon name="church" size={16} />
                <span className="eyebrow">Point them to the Body</span>
              </div>
              <p className="prose-serif-xs text-muted">
                {born ? "This family" : "This couple"} was made for the church, not
                just for you. Keep encouraging them towards their local congregation,
                their pastor, and the ordinary means of grace.
              </p>
            </Card>
          )}
        </div>
      </div>
    </main>
  );
}
