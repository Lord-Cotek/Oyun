import type { Metadata } from "next";
import { ConfirmEmailNote } from "@/components/settings/ConfirmEmailNote";
import { resendConfirm } from "@/app/settings/actions";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveMembership } from "@/lib/data";
import { ROLE_LABEL, INVITABLE_ROLES } from "@/lib/roles";
import { SiteHeader } from "@/components/SiteHeader";
import { Card } from "@/components/ui/Card";
import { ShareButton } from "@/components/ShareButton";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { PageHero } from "@/components/ui/PageHero";
import { Avatar } from "@/components/ui/Avatar";
import { SignOutButton } from "@/components/SignOutButton";
import { InvitePanel } from "@/components/InvitePanel";

import {
  ProfileForm,
  PasswordForm,
  NotificationForm,
  ClinicianNotificationForm,
  JourneyForm,
} from "@/components/settings/SettingsForms";
import { PushToggle } from "@/components/PushToggle";
import { MarkLoss } from "@/components/settings/MarkLoss";
import { DeleteAccount } from "@/components/settings/DeleteAccount";
import { LeaveCircle } from "@/components/settings/LeaveCircle";
import { ExportButton } from "@/components/settings/ExportButton";
import { RaiseConcern } from "@/components/settings/RaiseConcern";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { getLang, yorubaOffered } from "@/lib/lang";
import { isOn } from "@/lib/flags";
import { VoiceForm } from "@/components/settings/VoiceForm";
import { ClinicianProfileForm } from "@/components/doctor/ClinicianForms";
import { voiceOf } from "@/lib/voice";

export const metadata: Metadata = {
  title: "Settings",
  description: "Your account and preferences.",
  robots: { index: false },
};

function toDateInput(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export default async function SettingsPage() {
  const [lang, offered] = await Promise.all([getLang(), yorubaOffered()]);
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/settings");

  const [user, active, canWrite] = await Promise.all([
    prisma.user.findUnique({ where: { id: session.user.id } }),
    getActiveMembership(session.user.id),
    isOn("concerns"),
  ]);
  if (!user) redirect("/sign-in");

  const isMother = active?.role === "MOTHER";
  // Whether they also keep a clinician account — see lib/clinician.ts.
  const doula = await prisma.doula.findUnique({ where: { userId: session.user.id }, select: { displayName: true, code: true } });
  const clinician = await prisma.clinician.findUnique({
    where: { userId: session.user.id },
    select: { displayName: true, title: true, practice: true, code: true },
  });
  // A doctor or midwife with no journey of their own: the family's settings
  // (how Oyun speaks to you, the morning note, the export of a journey) are
  // about rooms they do not have, so this page shows them only what is theirs.
  const clinicianOnly = !!clinician && !active;
  // Here for their work alone — a clinician, a doula, or both — with no
  // journey: the family's notification rows are about rooms they lack.
  const workOnly = (!!clinician || !!doula) && !active;
  const supporterCount =
    isMother && active
      ? await prisma.membership.count({
          where: {
            journeyId: active.journey.id,
            role: { in: INVITABLE_ROLES },
          },
        })
      : 0;

  return (
    <>
      <SiteHeader active="settings" />
      <main className="mx-auto max-w-3xl px-6 pb-10">
        <PageHero
          eyebrow="Settings"
          title="Your account."
          lede={
            <span className="flex flex-wrap items-center gap-2">
              Signed in as {user.email}
              {active && (
                <span className="rounded-full border border-current px-2 py-0.5 font-mono text-[0.6rem] uppercase tracking-widest opacity-80">
                  {ROLE_LABEL[active.role]}
                </span>
              )}
              {clinician && (
                <span className="rounded-full border border-current px-2 py-0.5 font-mono text-[0.6rem] uppercase tracking-widest opacity-80">
                  Clinician
                </span>
              )}
            </span>
          }
          aside={
            <Avatar
              name={user.name}
              photoUrl={user.image}
              tone={isMother ? "accent2" : "accent"}
              size={76}
            />
          }
        />

        <div className="mt-6 space-y-4">
          <Card className="p-8">
            <Eyebrow className="mb-4">Profile</Eyebrow>
            <ProfileForm
              name={user.name ?? ""}
              email={user.email ?? ""}
              image={user.image}
            />
            <ConfirmEmailNote
              email={user.email ?? ""}
              pending={user.pendingEmail}
              confirmed={!!user.emailVerified}
              onResend={resendConfirm}
            />
          </Card>

          <Card className="p-8">
            <Eyebrow className="mb-4">Password</Eyebrow>
            <PasswordForm />
          </Card>

          {/* How Oyun speaks to them — see lib/voice.ts. */}
          {!clinicianOnly && (
            <Card className="p-8" id="voice">
              <Eyebrow className="mb-4">How Oyun speaks to you</Eyebrow>
              <VoiceForm current={voiceOf(user.voice)} />
            </Card>
          )}

          {/* Offered only while the "yoruba" switch is on — see lib/i18n.ts. */}
          {offered && (
            <Card className="p-8">
              <Eyebrow className="mb-4">Language · Èdè</Eyebrow>
              <p className="mb-4 prose-serif-xs text-muted">Signing in and the menus, on this device.</p>
              <LanguageSwitch current={lang} />
            </Card>
          )}

          <Card className="p-8">
            <Eyebrow className="mb-4">Notifications</Eyebrow>
            {workOnly ? (
              <ClinicianNotificationForm
                notifyHouse={user.notifyHouse}
                notifyByEmail={user.notifyByEmail}
                clinician={!!clinician}
                doula={!!doula}
              />
            ) : (
            <NotificationForm
              notifyByEmail={user.notifyByEmail}
              weeklyDigest={user.weeklyDigest}
              categories={{
                notifyCircle: user.notifyCircle,
                notifyHer: user.notifyHer,
                notifyDates: user.notifyDates,
                notifyDiary: user.notifyDiary,
                notifyHouse: user.notifyHouse,
                notifyMorning: user.notifyMorning,
              }}
              morningHour={user.morningHour}
              doula={!!doula}
            />
            )}
            <div className="mt-6 border-t border-border pt-6">
              <PushToggle />
            </div>
          </Card>

          {isMother && active && (
            <Card className="p-8">
              <Eyebrow className="mb-4">Your journey</Eyebrow>
              <JourneyForm
                dueDate={toDateInput(active.journey.dueDate)}
                babyName={active.journey.babyName ?? ""}
                babyCount={active.journey.babyCount}
              />
            </Card>
          )}

          {isMother && active && active.journey.status === "ACTIVE" && (
            <Card className="p-8">
              <InvitePanel hasSupporter={supporterCount > 0} general={voiceOf(user.voice) === "GENERAL"} />
              <div className="mt-5 border-t border-border pt-4">
                <Link
                  href="/circle"
                  className="font-mono text-xs text-accent underline underline-offset-4"
                >
                  Manage your circle &rarr;
                </Link>
              </div>
            </Card>
          )}

          {/*
            Somewhere to turn.
            Placed above the dangerous heading and below the everyday ones,
            because the person who needs it is not browsing — they came here
            looking for a way to reach a human, and found one.
          */}
          {canWrite && (
            <Card className="p-8">
              <Eyebrow className="mb-3">Something is wrong</Eyebrow>
              <p className="mb-5 prose-serif-xs text-muted">
                {clinicianOnly
                  ? "If anything has gone wrong, or something about a patient’s sharing worries you — tell us and a person will read it. We only ever see what you write here."
                  : "If you are worried about somebody, or somebody in your circle should not be here, or anything at all has gone wrong — tell us and a person will read it. We only ever see what you write here; we cannot read your diary, your letters, or anything else your family has kept."}
              </p>
              <RaiseConcern />
            </Card>
          )}

          {isMother && active?.journey.status === "ACTIVE" && (
            <Card className="border-accent2/20 p-8">
              <Eyebrow className="mb-4 text-accent2">If the road turns hard</Eyebrow>
              <MarkLoss general={voiceOf(user.voice) === "GENERAL"} />
            </Card>
          )}

          {active && !isMother && (
            <Card className="p-8">
              <Eyebrow className="mb-3">Your place in the circle</Eyebrow>
              <LeaveCircle motherName={active.journey.owner?.name?.split(" ")[0] ?? "her"} />
            </Card>
          )}

          {/* One person, two rooms: their own journey, and — if they are a
              doctor or midwife — their patients. This is where the second is
              set up, and the way across once it exists. */}
          <Card className="p-8" id="clinician">
            <Eyebrow className="mb-3">For doctors and midwives</Eyebrow>
            {clinician ? (
              <>
                <p className="prose-serif-sm text-ink">
                  {clinicianOnly ? "Your clinician account: " : "You also have a clinician account as "}
                  <span className="text-accent">{clinician.displayName}</span>. Your clinic code is{" "}
                  <span className="font-mono">{clinician.code}</span>.
                </p>
                <p className="mb-4 mt-1 prose-serif-xs text-muted">
                  {clinicianOnly
                    ? "This is how patients see you when they share their records. Your sign-in name and email are under Profile, above."
                    : "Your patients are kept apart from your own journey. Switch at any time from the menu (More → My patients), and back again with “My journey”."}
                </p>
                <ClinicianProfileForm name={clinician.displayName} title={clinician.title ?? ""} practice={clinician.practice ?? ""} />
                <div className="mt-5 flex flex-wrap gap-2 border-t border-border pt-5">
                  <Link href="/doctor" className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 font-mono text-xs text-ink hover:border-accent">
                    Open my patients
                  </Link>
                  {clinicianOnly && (
                    <Link href="/onboarding" className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 font-mono text-xs text-ink hover:border-accent">
                      Start my own journey
                    </Link>
                  )}
                </div>
              </>
            ) : (
              <>
                <p className="mb-4 prose-serif-xs text-muted">
                  Are you a doctor or midwife as well? Add a clinician account beside this one — the same sign-in, kept
                  completely apart from your own journey. Your patients never see anything of yours, and you get a
                  clinic code to give them.
                </p>
                <Link href="/doctor/join" className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 font-mono text-xs text-ink hover:border-accent">
                  Set up a clinician account
                </Link>
              </>
            )}
          </Card>

          {/* One person, two rooms again: their own life in Oyun, and — if they
              are a doula — the families they support. See lib/doula.ts. Their
              choice of how Oyun speaks to them carries over to that room. */}
          <Card className="p-8" id="doula">
            <Eyebrow className="mb-3">For doulas</Eyebrow>
            {doula ? (
              <>
                <p className="prose-serif-sm text-ink">
                  You have a doula account as <span className="font-medium">{doula.displayName}</span>. Your code is{" "}
                  <span className="font-mono">{doula.code}</span>.
                </p>
                <Link href="/doula" className="mt-4 inline-flex min-h-11 items-center rounded-lg border border-border px-4 font-mono text-xs text-ink hover:border-accent">
                  Open my families
                </Link>
              </>
            ) : (
              <>
                <p className="mb-4 prose-serif-xs text-muted">
                  Are you a doula? Add a doula account beside this one — the same sign-in, kept apart from anything of your
                  own. Invite the families you support, send them lessons and classes, and see what each mother chooses to
                  share with you.
                </p>
                <Link href="/doula/join" className="inline-flex min-h-11 items-center rounded-lg border border-border px-4 font-mono text-xs text-ink hover:border-accent">
                  Set up a doula account
                </Link>
              </>
            )}
          </Card>

          {/* The export is of a journey; somebody in none has nothing to write out. */}
          {active && (
          <Card className="p-8">
            <Eyebrow className="mb-3">Take everything with you</Eyebrow>
            <p className="mb-5 prose-serif-xs text-muted">
              These months are your family&rsquo;s, not ours. Download the lot —
              letters, requests, firsts, the appointments and what came of them —
              as one file: a page you can read or print without any app, and the
              same records again as data. Photographs are linked, not packed in.
            </p>
            <ExportButton />
          </Card>
          )}

          <Card className="flex flex-wrap items-center justify-between gap-4 p-8">
            <div className="min-w-0">
              <Eyebrow className="mb-2">Session</Eyebrow>
              <p className="break-all font-mono text-xs text-muted">
                Signed in as {user.email}
              </p>
            </div>
            <SignOutButton />
          </Card>

          <Card className="border-negative/30 p-8">
            <DeleteAccount email={user.email ?? ""} />
            {clinician && (
              <p className="mt-3 max-w-prose prose-serif-xs text-muted">
                Your clinician account goes with it: every patient&rsquo;s sharing with you ends at once, and your
                clinic code stops working. Their records stay theirs.
              </p>
            )}
          </Card>
        </div>
      </main>
    </>
  );
}
