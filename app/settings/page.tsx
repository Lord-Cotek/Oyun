import type { Metadata } from "next";
import { ConfirmEmailNote } from "@/components/settings/ConfirmEmailNote";
import { resendConfirm } from "@/app/settings/actions";
import Link from "next/link";
import { redirect } from "next/navigation";
import { type ReactNode } from "react";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getActiveMembership } from "@/lib/data";
import { ROLE_LABEL, INVITABLE_ROLES } from "@/lib/roles";
import { SiteHeader } from "@/components/SiteHeader";
import { Card } from "@/components/ui/Card";
import { Avatar } from "@/components/ui/Avatar";
import { BackLink } from "@/components/ui/BackLink";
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
import { SettingsList, type SettingsGroup, type SettingsRow } from "@/components/settings/SettingsList";
import { OldSettingsLink } from "@/components/settings/OldSettingsLink";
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

function shortDate(d: Date): string {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Settings is two levels: one grouped list, where each row shows where that
 * part of the account stands now, and a screen for each row (?s=voice) that
 * holds the same forms as before. The open row is in the address, so the
 * phone's Back button returns to the list.
 */
export default async function SettingsPage({
  searchParams,
}: {
  searchParams?: { s?: string | string[] };
}) {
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

  const voice = voiceOf(user.voice);
  const general = voice === "GENERAL";
  const journeyActive = isMother && active?.journey.status === "ACTIVE";
  const emailToConfirm = !user.emailVerified || !!user.pendingEmail;

  // ── The list: each row with where it stands now ──
  const rows = (...r: (SettingsRow | false | null | undefined)[]) => r.filter(Boolean) as SettingsRow[];
  const groups: SettingsGroup[] = [
    {
      title: "You",
      rows: rows(
        { key: "profile", label: "Profile", icon: "person", value: emailToConfirm ? "Email to confirm" : user.name ?? "" },
        { key: "password", label: "Password", icon: "lock" },
        !clinicianOnly && { key: "voice", label: "How Oyun speaks", icon: "message", value: general ? "General" : "Faith" },
        offered && { key: "language", label: "Language", icon: "book", value: lang === "yo" ? "Yorùbá" : "English" },
      ),
    },
    {
      title: "Your journey",
      rows: rows(
        isMother && active && {
          key: "journey",
          label: "Journey details",
          icon: "calendar",
          value: `Due ${shortDate(active.journey.dueDate)}`,
        },
        journeyActive && {
          key: "circle",
          label: "Your circle",
          icon: "houses",
          value: supporterCount ? `${plural(supporterCount, "person", "people")} with you` : "Invite someone",
        },
        active && !isMother && { key: "place", label: "Your place", icon: "houses", value: ROLE_LABEL[active.role] },
      ),
    },
    {
      title: "Notifications",
      rows: rows({
        key: "notifications",
        label: "Notifications",
        icon: "bell",
        value: user.notifyByEmail ? "Email on" : "Email off",
      }),
    },
    {
      title: "Your work",
      rows: rows(
        { key: "clinician", label: "Doctors and midwives", icon: "pulse", value: clinician ? clinician.displayName : "Not set up" },
        { key: "doula", label: "Doulas", icon: "hands", value: doula ? doula.displayName : "Not set up" },
      ),
    },
    {
      title: "When you need it",
      rows: rows(
        canWrite && { key: "concern", label: "Something is wrong", icon: "question", value: "Tell a person" },
        journeyActive && { key: "loss", label: "If the road turns hard", icon: "heart", tone: "tender" },
      ),
    },
    {
      title: "Your records",
      rows: rows(
        active && { key: "export", label: "Take everything with you", icon: "paper", value: "One file" },
        { key: "session", label: "Sign out", icon: "door" },
        { key: "delete", label: "Delete account", icon: "bin", tone: "danger" },
      ),
    },
  ];

  const asked = Array.isArray(searchParams?.s) ? searchParams?.s[0] : searchParams?.s;
  const open = asked ? groups.flatMap((g) => g.rows).find((r) => r.key === asked) ?? null : null;

  // ── Each row's screen: the same forms as before, one part at a time ──
  const screens: Record<string, ReactNode> = {
    profile: (
      <>
        <ProfileForm name={user.name ?? ""} email={user.email ?? ""} image={user.image} />
        <ConfirmEmailNote
          email={user.email ?? ""}
          pending={user.pendingEmail}
          confirmed={!!user.emailVerified}
          onResend={resendConfirm}
        />
      </>
    ),
    password: <PasswordForm />,
    voice: <VoiceForm current={voice} />,
    language: (
      <>
        <p className="mb-4 prose-serif-xs text-muted">Signing in and the menus, on this device.</p>
        <LanguageSwitch current={lang} />
      </>
    ),
    notifications: (
      <>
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
      </>
    ),
    journey: active && (
      <JourneyForm
        dueDate={toDateInput(active.journey.dueDate)}
        babyName={active.journey.babyName ?? ""}
        babyCount={active.journey.babyCount}
      />
    ),
    circle: (
      <>
        <InvitePanel hasSupporter={supporterCount > 0} general={general} />
        <div className="mt-5 border-t border-border pt-4">
          <Link href="/circle" className="tap font-mono text-xs text-accent underline underline-offset-4">
            Manage your circle &rarr;
          </Link>
        </div>
      </>
    ),
    place: active && <LeaveCircle motherName={active.journey.owner?.name?.split(" ")[0] ?? "her"} />,
    concern: (
      <>
        <p className="mb-5 prose-serif-xs text-muted">
          {clinicianOnly
            ? "If anything has gone wrong, or something about a patient’s sharing worries you — tell us and a person will read it. We only ever see what you write here."
            : "If you are worried about somebody, or somebody in your circle should not be here, or anything at all has gone wrong — tell us and a person will read it. We only ever see what you write here; we cannot read your diary, your letters, or anything else your family has kept."}
        </p>
        <RaiseConcern />
      </>
    ),
    loss: <MarkLoss general={general} />,
    // One person, two rooms: their own journey, and — if they are a doctor or
    // midwife — their patients. This is where the second is set up, and the
    // way across once it exists.
    clinician: clinician ? (
      <>
        <p className="prose-serif-sm text-ink">
          {clinicianOnly ? "Your clinician account: " : "You also have a clinician account as "}
          <span className="text-accent">{clinician.displayName}</span>. Your clinic code is{" "}
          <span className="font-mono">{clinician.code}</span>.
        </p>
        <p className="mb-4 mt-1 prose-serif-xs text-muted">
          {clinicianOnly
            ? "This is how patients see you when they share their records. Your sign-in name and email are under Profile in Settings."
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
    ),
    // One person, two rooms again: their own life in Oyun, and — if they are a
    // doula — the families they support. See lib/doula.ts.
    doula: doula ? (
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
    ),
    export: (
      <>
        <p className="mb-5 prose-serif-xs text-muted">
          These months are your family&rsquo;s, not ours. Download the lot — letters, requests, firsts, the
          appointments and what came of them — as one file: a page you can read or print without any app, and the
          same records again as data. Photographs are linked, not packed in.
        </p>
        <ExportButton />
      </>
    ),
    session: (
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="min-w-0 break-all font-mono text-xs text-muted">Signed in as {user.email}</p>
        <SignOutButton />
      </div>
    ),
    delete: (
      <>
        <DeleteAccount email={user.email ?? ""} />
        {clinician && (
          <p className="mt-3 max-w-prose prose-serif-xs text-muted">
            Your clinician account goes with it: every patient&rsquo;s sharing with you ends at once, and your
            clinic code stops working. Their records stay theirs.
          </p>
        )}
      </>
    ),
  };

  const badge = "rounded-full border border-border px-2 py-0.5 font-mono text-[0.6875rem] uppercase tracking-widest text-muted";

  return (
    <>
      <SiteHeader active="settings" />
      <main className="mx-auto max-w-2xl px-6 pb-12">
        {open ? (
          <>
            <BackLink href="/settings">Settings</BackLink>
            <h1 className={`mt-2 font-serif text-[1.9rem] leading-tight ${open.tone ? (open.tone === "danger" ? "text-negative" : "text-accent2") : "text-ink"}`}>
              {open.label}
            </h1>
            <Card
              className={`mt-5 p-6 sm:p-8 ${open.tone === "danger" ? "border-negative/30" : open.tone === "tender" ? "border-accent2/20" : ""}`}
            >
              {screens[open.key]}
            </Card>
          </>
        ) : (
          <>
            <OldSettingsLink />
            <p className="mt-8 font-mono text-xs uppercase tracking-widest text-muted">Settings</p>
            <h1 className="mt-1 font-serif text-[1.9rem] leading-tight text-ink">Your account.</h1>

            <Link
              href="/settings?s=profile"
              className="mt-5 flex items-center gap-4 rounded-xl border border-border bg-surface px-4 py-4 transition-colors hover:bg-bg/60 focus-visible:bg-accent/10 focus-visible:outline-none"
            >
              <Avatar name={user.name} photoUrl={user.image} tone={isMother ? "accent2" : "accent"} size={52} />
              <span className="min-w-0 flex-1">
                <span className="block font-serif text-lg leading-snug text-ink [overflow-wrap:anywhere]">
                  {user.name || "Add your name"}
                </span>
                <span className="block truncate font-mono text-xs text-muted">{user.email}</span>
                {(active || clinician) && (
                  <span className="mt-1.5 flex flex-wrap gap-1.5">
                    {active && <span className={badge}>{ROLE_LABEL[active.role]}</span>}
                    {clinician && <span className={badge}>Clinician</span>}
                  </span>
                )}
              </span>
              <span aria-hidden className="shrink-0 text-muted">
                ›
              </span>
            </Link>

            {emailToConfirm && (
              <div className="mt-3">
                <ConfirmEmailNote
                  email={user.email ?? ""}
                  pending={user.pendingEmail}
                  confirmed={!!user.emailVerified}
                  onResend={resendConfirm}
                />
              </div>
            )}

            {asked && (
              <p className="mt-5 prose-serif-xs text-muted">That part of Settings isn&rsquo;t here. Everything that is, is below.</p>
            )}

            <div className="mt-8">
              <SettingsList groups={groups} />
            </div>
          </>
        )}
      </main>
    </>
  );
}
