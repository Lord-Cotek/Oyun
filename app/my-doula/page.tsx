import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveMembership } from "@/lib/data";
import { doulaLine, visibleToFamily } from "@/lib/doula";
import { FAITH_FOLD_LABEL, faithFold, kindLabel, lessonVisibleTo } from "@/lib/doula-lessons";
import { PEOPLE_MAX, classWhen, familyPosition, isReleased, placesLeft, releaseLabel, releaseOrder } from "@/lib/doula-courses";
import { releaseCourses } from "@/lib/doula-release";
import { Linked } from "@/components/ui/Linked";
import { ClassAnswer } from "@/components/my-doula/ClassAnswer";
import { SiteHeader } from "@/components/SiteHeader";
import { PageHero } from "@/components/ui/PageHero";
import { AcceptInvite, ChangeSharing, LinkByCode } from "@/components/my-doula/ShareChoices";
import { firstName } from "@/lib/names";

export const metadata: Metadata = { title: "Your doula", robots: { index: false } };
export const dynamic = "force-dynamic";

const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * Your doula — the family's side of lib/doula.ts.
 *
 * The mother sees every doula she works with, the invitations waiting for
 * her, and what each may see — and changes it here. Her partner sees a doula
 * she let him into, and cannot change anything. Nobody else comes here.
 */
export default async function MyDoula() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/my-doula");
  const active = await getActiveMembership(session.user.id);
  if (!active) redirect("/onboarding");
  const role = active.role;
  if (role !== "MOTHER" && role !== "PARTNER") redirect("/journey");
  const journeyId = active.journey.id;
  const isMother = role === "MOTHER";
  const motherFirst = active.journey.owner.name?.trim().split(/\s+/)[0] || "She";

  const [links, partner, me] = await Promise.all([
    prisma.doulaLink.findMany({
      where: { journeyId, endedAt: null },
      orderBy: { createdAt: "asc" },
      include: { doula: true, views: { orderBy: { at: "desc" }, take: 1, select: { at: true } } },
    }),
    prisma.membership.findFirst({ where: { journeyId, role: "PARTNER" }, select: { user: { select: { name: true } } } }),
    prisma.user.findUnique({ where: { id: session.user.id }, select: { email: true, emailVerified: true, voice: true, timeZone: true } }),
  ]);
  const shown = visibleToFamily(links, role);
  const hasPartner = !!partner;

  // Anything a course has due for this family goes out now, not tomorrow
  // morning. Safe to run on every visit: nothing is released twice.
  if (shown.length) await releaseCourses({ linkIds: shown.map((l) => l.id) }).catch(() => {});

  // What each doula has sent, as this reader may see it: a lesson for the
  // other one of them is not listed, and one with faith content is named
  // plainly, not by its title, for a reader who chose Oyun without.
  const sends = shown.length
    ? await prisma.doulaSend.findMany({
        where: { linkId: { in: shown.map((l) => l.id) } },
        orderBy: { sentAt: "desc" },
        take: 300,
        select: {
          linkId: true,
          sentAt: true,
          lesson: { select: { id: true, title: true, kind: true, audience: true, faith: true, dones: { select: { linkId: true, doneAt: true } } } },
        },
      })
    : [];
  const lessonsFor = (l: (typeof shown)[number]) =>
    sends
      .filter((s) => s.linkId === l.id && lessonVisibleTo(s.lesson.audience, role, l.partnerSees))
      .map((s) => ({
        id: s.lesson.id,
        title: faithFold(s.lesson.faith, me?.voice) ? "A lesson with faith content" : s.lesson.title,
        kind: s.lesson.kind,
        sentAt: s.sentAt,
        done: s.lesson.dones.some((d) => d.linkId === l.id && d.doneAt),
      }));
  const WEEK = 7 * 86_400_000;
  const nowMs = Date.now();
  const tz = me?.timeZone || "UTC";
  const pos = familyPosition(active.journey.dueDate, active.journey.status);

  // Courses this family is on: how far along, and what comes next.
  const enrols = shown.length
    ? await prisma.doulaEnrol.findMany({
        where: { linkId: { in: shown.map((l) => l.id) }, course: { archivedAt: null } },
        select: {
          linkId: true,
          course: { select: { id: true, title: true, about: true, items: { where: { lesson: { draft: false, archivedAt: null } }, select: { release: true, releaseAt: true, lesson: { select: { audience: true } } } } } },
        },
      })
    : [];
  const coursesFor = (l: (typeof shown)[number]) =>
    enrols
      .filter((e) => e.linkId === l.id)
      .map((e) => {
        const mine = e.course.items.filter((i) => lessonVisibleTo(i.lesson.audience, role, l.partnerSees));
        const out = mine.filter((i) => isReleased(i.release, i.releaseAt, pos));
        const next = mine.filter((i) => !isReleased(i.release, i.releaseAt, pos)).sort((a, b) => releaseOrder(a.release, a.releaseAt) - releaseOrder(b.release, b.releaseAt))[0];
        return { id: e.course.id, title: e.course.title, about: e.course.about, out: out.length, total: mine.length, next: next && !pos.loss ? releaseLabel(next.release, next.releaseAt) : null };
      });

  // Classes this family is invited to, still to come (or just cancelled).
  const seats = shown.length
    ? await prisma.doulaSeat.findMany({
        where: { linkId: { in: shown.map((l) => l.id) }, class: { startsAt: { gte: new Date(nowMs - 3 * 3_600_000) } } },
        orderBy: { class: { startsAt: "asc" } },
        take: 40,
        select: {
          linkId: true,
          answer: true,
          people: true,
          class: {
            select: {
              id: true,
              title: true,
              about: true,
              startsAt: true,
              minutes: true,
              place: true,
              onlineUrl: true,
              capacity: true,
              faith: true,
              audience: true,
              showNames: true,
              cancelledAt: true,
              seats: {
                where: { link: { endedAt: null } },
                select: { linkId: true, answer: true, people: true, link: { select: { journey: { select: { owner: { select: { name: true } } } } } } },
              },
            },
          },
        },
      })
    : [];
  // New messages for this reader, and visit notes shared with the family.
  const [myReads, visits] = shown.length
    ? await Promise.all([
        prisma.doulaRead.findMany({ where: { userId: session.user.id, linkId: { in: shown.map((l) => l.id) } }, select: { linkId: true, readAt: true } }),
        prisma.doulaVisit.findMany({ where: { linkId: { in: shown.map((l) => l.id) }, sharedAt: { not: null } }, orderBy: { day: "desc" }, take: 30, select: { id: true, linkId: true, day: true, body: true } }),
      ])
    : [[], []];
  const unreadFor = new Map(
    await Promise.all(
      shown.map(async (l) => {
        const since = myReads.find((r) => r.linkId === l.id)?.readAt;
        const n = await prisma.doulaMessage.count({ where: { linkId: l.id, fromId: { not: session.user!.id }, ...(since ? { createdAt: { gt: since } } : {}) } });
        return [l.id, n] as const;
      }),
    ),
  );
  const classesFor = (l: (typeof shown)[number]) => seats.filter((s) => s.linkId === l.id && lessonVisibleTo(s.class.audience, role, l.partnerSees));

  // Invitations waiting for her, by her confirmed address only: the address
  // is the one thing that says an invitation is hers.
  const invites =
    isMother && me?.email && me.emailVerified
      ? await prisma.doulaInvite.findMany({
          where: {
            email: me.email.toLowerCase(),
            acceptedAt: null,
            cancelledAt: null,
            declinedAt: null,
            expiresAt: { gt: new Date() },
            doula: { userId: { not: session.user.id } },
          },
          include: { doula: true },
          orderBy: { sentAt: "desc" },
          take: 10,
        })
      : [];

  return (
    <>
      <SiteHeader active="doula" />
      <main className="mx-auto max-w-3xl px-6 pb-14">
        <PageHero
          eyebrow="Your doula"
          title={isMother ? "Your doula." : `${motherFirst}'s doula.`}
          lede={
            isMother
              ? "The person supporting you through pregnancy, birth and the weeks after — her lessons, classes and messages, and what you choose to share with her."
              : `The doula ${motherFirst} works with. What she shares with her is ${motherFirst}'s to choose.`
          }
          compact
        />

        {invites.length > 0 && (
          <section aria-labelledby="waiting" className="mt-6 space-y-4">
            <h2 id="waiting" className="eyebrow text-accent">
              Waiting for your answer
            </h2>
            {invites.map((i) => (
              <div key={i.id} className="rounded-2xl border border-accent/40 bg-accent/[0.05] p-5">
                <p className="font-serif text-xl text-ink">{doulaLine(i.doula)}</p>
                <p className="mt-1 prose-serif-sm text-ink/85">would like to be your doula in Oyun.</p>
                {i.note && <p className="mt-3 whitespace-pre-line border-l-2 border-accent/50 pl-3 prose-serif-sm text-ink">{i.note}</p>}
                <div className="mt-4">
                  <AcceptInvite inviteId={i.id} doulaName={i.doula.displayName} hasPartner={hasPartner} />
                </div>
              </div>
            ))}
          </section>
        )}

        {shown.length > 0 ? (
          <div className="mt-6 space-y-6">
            {shown.map((l) => (
              <section key={l.id} aria-label={l.doula.displayName} className="rounded-2xl border border-border bg-surface p-5">
                <p className="font-serif text-2xl text-ink">{l.doula.displayName}</p>
                {(l.doula.practice || l.doula.area) && (
                  <p className="mt-0.5 font-mono text-xs text-muted">{[l.doula.practice, l.doula.area].filter(Boolean).join(" · ")}</p>
                )}
                {l.doula.bio && <p className="mt-3 max-w-prose whitespace-pre-line prose-serif-sm text-ink/90">{l.doula.bio}</p>}
                {l.doula.training && (
                  <p className="mt-2 max-w-prose whitespace-pre-line prose-serif-xs text-muted">
                    <span className="text-ink/80">Training, in her words: </span>
                    {l.doula.training}
                  </p>
                )}
                {(l.doula.phone || l.doula.website) && (
                  <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs">
                    {l.doula.phone && (
                      <a href={`tel:${l.doula.phone.replace(/[^\d+]/g, "")}`} className="text-accent underline underline-offset-4">
                        {l.doula.phone}
                      </a>
                    )}
                    {l.doula.website && (
                      <a href={l.doula.website} target="_blank" rel="noopener noreferrer" className="text-accent underline underline-offset-4">
                        {l.doula.website.replace(/^https?:\/\//, "").replace(/\/$/, "")}
                      </a>
                    )}
                  </p>
                )}

                <div className="mt-5 border-t border-border pt-4">
                  <Link
                    href={`/my-doula/messages/${l.id}`}
                    className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-border bg-bg/40 px-4 py-2 hover:border-accent"
                    data-testid="messages-link"
                  >
                    <span className="prose-serif-sm text-ink">Messages with {(firstName(l.doula.displayName) ?? "Your doula")}</span>
                    <span className={`font-mono text-[0.6875rem] uppercase tracking-widest ${unreadFor.get(l.id) ? "text-accent" : "text-muted"}`}>
                      {unreadFor.get(l.id) ? `${unreadFor.get(l.id)} new` : "Open"}
                    </span>
                  </Link>
                </div>

                {visits.some((v) => v.linkId === l.id) && (
                  <div id="visits" className="mt-5 scroll-mt-24 border-t border-border pt-4">
                    <p className="eyebrow mb-2 text-muted">Notes from her visits</p>
                    <ul className="space-y-3" data-testid="family-visits">
                      {visits
                        .filter((v) => v.linkId === l.id)
                        .map((v) => (
                          <li key={v.id}>
                            <p className="font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
                              {v.day.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}
                            </p>
                            <p className="mt-0.5 whitespace-pre-line prose-serif-sm text-ink/90">
                              <Linked text={v.body} />
                            </p>
                          </li>
                        ))}
                    </ul>
                  </div>
                )}

                {(() => {
                  const ls = lessonsFor(l);
                  if (!ls.length) return null;
                  const first = (firstName(l.doula.displayName) ?? "Your doula");
                  return (
                    <div className="mt-5 border-t border-border pt-4">
                      <p className="eyebrow mb-2 text-muted">From {first}</p>
                      {(() => {
                        const Item = ({ x }: { x: (typeof ls)[number] }) => (
                          <li>
                            <Link href={`/my-doula/lesson/${x.id}`} className="flex items-baseline justify-between gap-3 py-2.5 hover:text-accent">
                              <span className="min-w-0">
                                <span className="block prose-serif-sm text-ink">{x.title}</span>
                                <span className="block font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
                                  {kindLabel(x.kind)} · {day(x.sentAt)}
                                </span>
                              </span>
                              <span className={`shrink-0 font-mono text-[0.6875rem] uppercase tracking-widest ${x.done ? "text-muted" : "text-accent"}`}>
                                {x.done ? "✓ Done" : nowMs - x.sentAt.getTime() < WEEK ? "New" : "Open"}
                              </span>
                            </Link>
                          </li>
                        );
                        // The newest six, then the rest folded, so the room stays short.
                        return (
                          <div data-testid="doula-lessons">
                            <ul className="divide-y divide-border/60">
                              {ls.slice(0, 6).map((x) => (
                                <Item key={x.id} x={x} />
                              ))}
                            </ul>
                            {ls.length > 6 && (
                              <details className="mt-1">
                                <summary className="cursor-pointer py-2 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">All {ls.length} lessons</summary>
                                <ul className="divide-y divide-border/60">
                                  {ls.slice(6).map((x) => (
                                    <Item key={x.id} x={x} />
                                  ))}
                                </ul>
                              </details>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  );
                })()}

                {coursesFor(l).length > 0 && (
                  <div className="mt-5 border-t border-border pt-4" data-testid="doula-courses">
                    <p className="eyebrow mb-2 text-muted">Courses</p>
                    <ul className="space-y-3">
                      {coursesFor(l).map((c) => (
                        <li key={c.id}>
                          <p className="font-serif text-lg text-ink">{c.title}</p>
                          {c.about && <p className="prose-serif-xs text-muted">{c.about}</p>}
                          <p className="mt-0.5 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
                            {c.out} of {c.total} lessons so far{c.next ? ` · next: ${c.next.toLowerCase()}` : ""}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {classesFor(l).length > 0 && (
                  <div className="mt-5 border-t border-border pt-4">
                    <p className="eyebrow mb-2 text-muted">Classes</p>
                    <ul className="space-y-4">
                      {classesFor(l).map((s) => {
                        const k = s.class;
                        const folded = faithFold(k.faith, me?.voice);
                        const going = k.seats.filter((x) => x.answer === "YES");
                        const left = placesLeft(k.capacity, k.seats);
                        const names = going
                          .filter((x) => x.linkId !== l.id)
                          .map((x) => x.link.journey.owner.name?.trim().split(/\s+/)[0])
                          .filter(Boolean);
                        const details = (
                          <div className="space-y-2">
                            <p className="font-mono text-xs text-ink">
                              {classWhen(k.startsAt, tz)} · {k.minutes} min
                            </p>
                            {k.place && <p className="whitespace-pre-line prose-serif-xs text-ink">{k.place}</p>}
                            {k.onlineUrl && !k.cancelledAt && (
                              <a href={k.onlineUrl} target="_blank" rel="noopener noreferrer" className="tap inline-block break-all font-mono text-xs text-accent underline underline-offset-4">
                                Join online ↗
                              </a>
                            )}
                            {k.about && (
                              <p className="max-w-prose whitespace-pre-line prose-serif-xs text-ink/85">
                                <Linked text={k.about} />
                              </p>
                            )}
                            <p className="font-mono text-[0.6875rem] uppercase tracking-widest text-muted" data-testid="class-going">
                              {going.reduce((n, x) => n + x.people, 0)} going
                              {left != null ? ` · ${left} ${left === 1 ? "place" : "places"} left` : ""}
                              {k.showNames && names.length ? ` · with ${names.join(", ")}` : ""}
                            </p>
                          </div>
                        );
                        return (
                          <li key={k.id} id={`class-${k.id}`} className="scroll-mt-24 rounded-xl border border-border bg-bg/40 p-4">
                            {k.cancelledAt ? (
                              <p className="prose-serif-sm text-muted">
                                <span className="line-through">{folded ? "A class" : k.title}</span> · cancelled
                              </p>
                            ) : folded ? (
                              <details>
                                <summary className="cursor-pointer prose-serif-sm text-ink">A class · {FAITH_FOLD_LABEL.toLowerCase()}</summary>
                                <p className="mt-2 font-serif text-lg text-ink">{k.title}</p>
                                <div className="mt-1">{details}</div>
                              </details>
                            ) : (
                              <>
                                <p className="font-serif text-lg text-ink">{k.title}</p>
                                <div className="mt-1">{details}</div>
                              </>
                            )}
                            {!k.cancelledAt && k.startsAt.getTime() > nowMs && (
                              <div className="mt-3">
                                <ClassAnswer classId={k.id} answer={s.answer} people={s.people} max={PEOPLE_MAX} />
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                {isMother ? (
                  <div className="mt-5 border-t border-border pt-4">
                    <ChangeSharing
                      linkId={l.id}
                      doulaName={l.doula.displayName}
                      hasPartner={hasPartner}
                      initial={{
                        partnerSees: l.partnerSees,
                        shareBirthPrep: l.shareBirthPrep,
                        shareAppointments: l.shareAppointments,
                        shareHealth: l.shareHealth,
                        shareLabour: l.shareLabour,
                      }}
                    />
                    <p className="mt-3 prose-serif-xs text-muted">
                      Working together since {day(l.createdAt)}.{" "}
                      {l.views[0] ? `She last opened what you share on ${day(l.views[0].at)}.` : "She has not opened what you share yet."}
                    </p>
                  </div>
                ) : (
                  <p className="mt-4 border-t border-border pt-3 prose-serif-xs text-muted">
                    Only {motherFirst} can change what is shared with her.
                  </p>
                )}
              </section>
            ))}
          </div>
        ) : (
          invites.length === 0 && (
            <p className="mt-6 max-w-prose prose-serif-sm text-muted">
              {isMother
                ? "You are not working with a doula in Oyun yet. If your doula uses Oyun she can invite you by email, or give you her code to type below."
                : `${motherFirst} has not shared a doula with you.`}
            </p>
          )
        )}

        {isMother && (
          <section aria-labelledby="by-code" className="mt-8 rounded-2xl border border-border bg-surface/60 p-5">
            <h2 id="by-code" className="font-serif text-xl text-ink">
              Have your doula&rsquo;s code?
            </h2>
            <p className="mb-3 mt-1 prose-serif-xs text-muted">It starts with D, like DK7-3PMQ. You will see who she is before anything is shared.</p>
            <LinkByCode hasPartner={hasPartner} />
          </section>
        )}

        {isMother && (
          <p className="mt-8 prose-serif-xs text-muted">
            A doula supports you; she is not your doctor or midwife. For anything urgent, see{" "}
            <Link href="/health/when-to-call" className="underline underline-offset-4 hover:text-accent">
              When to call
            </Link>
            .
          </p>
        )}
      </main>
    </>
  );
}
