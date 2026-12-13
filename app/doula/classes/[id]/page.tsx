import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { doulaOf } from "@/lib/doula";
import { familyList } from "@/lib/doula-db";
import { classWhen, instantToWallTime, placesLeft } from "@/lib/doula-courses";
import { AUDIENCES } from "@/lib/doula-lessons";
import { Linked } from "@/components/ui/Linked";
import { CancelClass, ClassForm, InviteToClass } from "@/components/doula/ClassForms";

export const metadata: Metadata = { title: "Class" };
export const dynamic = "force-dynamic";

/** One class: who is coming, inviting more, changing or cancelling it. */
export default async function ClassPage({ params, searchParams }: { params: { id: string }; searchParams: { edit?: string } }) {
  const session = await auth();
  if (!session?.user?.id) redirect(`/sign-in?callbackUrl=/doula/classes/${params.id}`);
  const doula = await doulaOf(session.user.id);
  if (!doula) redirect("/doula/join");
  const [k, me] = await Promise.all([
    prisma.doulaClass.findFirst({
      where: { id: params.id, doulaId: doula.id },
      include: { seats: { where: { link: { endedAt: null } }, select: { linkId: true, answer: true, people: true, answeredAt: true } } },
    }),
    prisma.user.findUnique({ where: { id: session.user.id }, select: { timeZone: true } }),
  ]);
  if (!k) notFound();
  const tz = me?.timeZone || "UTC";
  const families = await familyList(doula.id);
  const nameOf = new Map(families.map((f) => [f.linkId, f.partner ? `${f.name} & ${f.partner}` : f.name]));
  const invited = new Set(k.seats.map((s) => s.linkId));
  const left = placesLeft(k.capacity, k.seats);
  const going = k.seats.filter((s) => s.answer === "YES");
  const past = k.startsAt.getTime() < Date.now();
  const open = !k.cancelledAt && !past;
  const order = { YES: 0, NO: 2 } as Record<string, number>;
  const seats = [...k.seats].sort((a, b) => (order[a.answer ?? ""] ?? 1) - (order[b.answer ?? ""] ?? 1));

  return (
    <main className="mx-auto max-w-5xl px-4 pb-16 pt-6 sm:px-6">
      <Link href="/doula/classes" className="tap font-mono text-xs text-muted hover:text-ink">
        ← Your classes
      </Link>
      {searchParams.edit === "1" && open ? (
        <div className="mt-4 max-w-2xl">
          <h1 className="mb-6 font-serif text-3xl text-ink">Change the class</h1>
          <ClassForm
            id={k.id}
            tz={me?.timeZone ?? null}
            initial={{
              title: k.title,
              about: k.about ?? "",
              startsLocal: instantToWallTime(k.startsAt, tz),
              minutes: String(k.minutes),
              place: k.place ?? "",
              onlineUrl: k.onlineUrl ?? "",
              capacity: k.capacity ? String(k.capacity) : "",
              faith: k.faith,
              audience: k.audience,
              showNames: k.showNames,
            }}
          />
          <Link href={`/doula/classes/${k.id}`} className="tap mt-4 font-mono text-xs text-muted underline underline-offset-4">
            Back without changing
          </Link>
        </div>
      ) : (
        <div className="mt-4 grid gap-8 lg:grid-cols-[1.4fr_1fr]">
          <div className="min-w-0">
            <h1 className={`font-serif text-3xl text-ink ${k.cancelledAt ? "line-through opacity-60" : ""}`}>{k.title}</h1>
            <p className="mt-1 font-mono text-xs text-muted">
              {classWhen(k.startsAt, tz)} · {k.minutes} min
              {k.cancelledAt ? " · cancelled" : past ? " · has happened" : ""}
            </p>
            <div className="mt-4 space-y-1 prose-serif-sm text-ink">
              {k.place && <p className="whitespace-pre-line">{k.place}</p>}
              {k.onlineUrl && (
                <p>
                  <a href={k.onlineUrl} target="_blank" rel="noopener noreferrer" className="tap break-all font-mono text-xs text-accent underline underline-offset-4">
                    {k.onlineUrl}
                  </a>
                </p>
              )}
            </div>
            {k.about && (
              <p className="mt-4 max-w-prose whitespace-pre-line prose-serif-sm text-ink/90">
                <Linked text={k.about} />
              </p>
            )}
            <p className="mt-4 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
              For {AUDIENCES.find((a) => a.key === k.audience)?.label.toLowerCase()}
              {k.faith ? " · includes faith content" : ""} · {k.showNames ? "families see first names of who is coming" : "families see only how many are going"}
            </p>
            {open && (
              <div className="mt-5 flex flex-wrap items-center gap-5">
                <Link href={`/doula/classes/${k.id}?edit=1`} className="tap font-mono text-xs text-accent underline underline-offset-4">
                  Change it
                </Link>
                <CancelClass classId={k.id} />
              </div>
            )}
          </div>

          <div className="space-y-6">
            <section aria-labelledby="answers" className="rounded-2xl border border-border bg-surface p-5">
              <h2 id="answers" className="font-serif text-xl text-ink">
                Who&rsquo;s coming
              </h2>
              <p className="mb-3 mt-1 font-mono text-xs text-muted" data-testid="class-count">
                {going.reduce((n, s) => n + s.people, 0)} going · {k.seats.length} invited
                {left != null ? ` · ${left} of ${k.capacity} places left` : ""}
              </p>
              {seats.length === 0 ? (
                <p className="prose-serif-xs text-muted">Nobody invited yet.</p>
              ) : (
                <ul className="divide-y divide-border/60" data-testid="class-seats">
                  {seats.map((s) => (
                    <li key={s.linkId} className="flex items-baseline justify-between gap-3 py-2">
                      <span className="prose-serif-sm text-ink">{nameOf.get(s.linkId) ?? "A family"}</span>
                      <span className={`font-mono text-[0.6875rem] uppercase tracking-widest ${s.answer === "YES" ? "text-accent" : "text-muted"}`}>
                        {s.answer === "YES" ? `Going · ${s.people}` : s.answer === "NO" ? "Can’t make it" : "No answer yet"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {open && (
              <section aria-labelledby="invite" className="rounded-2xl border border-border bg-surface p-5">
                <h2 id="invite" className="mb-3 font-serif text-xl text-ink">
                  Invite families
                </h2>
                <InviteToClass classId={k.id} families={families.filter((f) => !invited.has(f.linkId)).map((f) => ({ linkId: f.linkId, name: nameOf.get(f.linkId)! }))} />
              </section>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
