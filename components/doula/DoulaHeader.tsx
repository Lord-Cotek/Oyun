import Link from "next/link";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { OyunMark } from "@/components/ui/OyunMark";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SignOutButton } from "@/components/SignOutButton";
import { NotificationBell } from "@/components/NotificationBell";
import { TabBar, type Tab } from "@/components/TabBar";
import { ClinicianNav, type ClinicianNavItem } from "@/components/doctor/ClinicianNav";
import { JourneySwitcher } from "@/components/JourneySwitcher";
import { getMyJourneys } from "@/lib/data";

/**
 * The doula's room has its own frame, like the clinician's: a doula is not
 * in a family's circle by being their doula, and the family rooms in the
 * usual menu are not hers to be offered. A doula who is also on a journey of
 * her own gets "My journey", one tap back.
 *
 * Her sections, in the order she uses them. Each later part of the doula
 * work adds its room here.
 */
export const DOULA_SECTIONS: { href: string; label: string; icon: Tab["icon"] }[] = [
  { href: "/doula", label: "Families", icon: "users" },
  { href: "/doula/library", label: "Library", icon: "book" },
  { href: "/doula/courses", label: "Courses", icon: "rows" },
  { href: "/doula/classes", label: "Classes", icon: "calendar" },
];

export async function DoulaHeader() {
  const session = await auth();
  const userId = session?.user?.id ?? null;
  const [doula, journeys, clinician, unread] = userId
    ? await Promise.all([
        prisma.doula.findUnique({ where: { userId }, select: { id: true } }),
        getMyJourneys(userId),
        prisma.clinician.findUnique({ where: { userId }, select: { id: true } }),
        prisma.notification.count({ where: { userId, readAt: null } }),
      ])
    : [null, [], null, 0];
  const memberships = journeys.length;
  // Every other account she holds, one tap from any doula page — her own
  // journey, the circles she is in, her clinician room — the same switcher
  // the family pages carry. With nowhere else to go, there is no button.
  const canSwitch = !!doula && (journeys.length > 0 || !!clinician);

  const items: ClinicianNavItem[] = userId
    ? [
        ...(doula ? DOULA_SECTIONS.map(({ href, label }) => ({ href, label })) : []),
        ...(memberships > 0 ? [{ href: "/journey", label: "My journey" }] : []),
        ...(clinician ? [{ href: "/doctor", label: "My patients" }] : []),
        { href: "/settings", label: "Settings" },
        { href: "/doulas", label: "How it works" },
      ]
    : [];
  const ICON: Record<string, Tab["icon"]> = {
    ...Object.fromEntries(DOULA_SECTIONS.map((s) => [s.href, s.icon])),
    "/journey": "home",
    "/doctor": "pulse",
    "/settings": "settings",
    "/doulas": "compass",
  };
  const asTab = (i: ClinicianNavItem): Tab => ({ href: i.href, label: i.label, icon: ICON[i.href] ?? "star" });
  // Four in the bar at most; the rest under More, as everywhere in Oyun.
  // "My journey" stays one tap away for a doula with a journey of her own;
  // Courses, used least day to day, gives way to it on a phone.
  const rank = (h: string) => (h === "/doula/courses" ? 1 : 0);
  const primary = items.filter((i) => i.href !== "/doulas" && i.href !== "/doctor").sort((a, b) => rank(a.href) - rank(b.href));
  const tabs = primary.slice(0, 4).map(asTab);
  const more = [...primary.slice(4), ...items.filter((i) => i.href === "/doulas" || i.href === "/doctor")].map(asTab);

  return (
    <>
      <header className="sticky top-0 z-30 safe-top border-b border-[var(--glass-hairline)] bg-[var(--glass-tint)] shadow-[var(--shadow-1)] backdrop-blur-xl backdrop-saturate-150">
        <div className="mx-auto flex h-16 max-w-shell items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <Link href={doula ? "/doula" : "/doulas"} className="flex min-w-0 items-center gap-2.5">
              <OyunMark size={28} className="shrink-0 text-ink" />
              <span className={`font-serif text-lg text-ink ${canSwitch ? "hidden sm:inline" : ""}`}>Oyun</span>
              <span className={`rounded-full border border-border px-2 py-0.5 font-mono text-[0.6875rem] uppercase tracking-widest text-muted ${canSwitch ? "hidden sm:inline" : ""}`}>
                For doulas
              </span>
            </Link>
            {canSwitch && (
              <JourneySwitcher
                journeys={journeys}
                activeId={null}
                canStartOwn={false}
                clinician={!!clinician}
                doula
                current="doula"
              />
            )}
          </div>
          <div className="flex items-center gap-1">
            {userId ? (
              <>
                <ClinicianNav items={items} label="Doula" />
                <span className="hidden font-mono text-xs lg:inline">
                  <SignOutButton />
                </span>
                <NotificationBell initialUnread={unread} />
              </>
            ) : (
              <Link href="/sign-in?callbackUrl=/doula" className="rounded-md px-3 py-1.5 font-mono text-xs text-muted hover:text-ink">
                Sign in
              </Link>
            )}
            <ThemeToggle />
          </div>
        </div>
      </header>
      <span id="page" tabIndex={-1} className="block outline-none" />
      {userId && <TabBar tabs={tabs} more={more} />}
    </>
  );
}
