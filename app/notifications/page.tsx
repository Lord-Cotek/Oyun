import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { freshHref } from "@/lib/notify-href";
import { SiteHeader } from "@/components/SiteHeader";
import { PageHero } from "@/components/ui/PageHero";
import { NotificationList } from "@/app/notifications/NotificationList";

export const metadata: Metadata = {
  title: "Notifications",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const PAGE = 30;

/**
 * Every notice, newest first, thirty to a page. The bell shows the newest
 * twenty and nothing older; a notice from last month that somebody comes
 * looking for has to live somewhere, and this is it. Opening one marks it
 * read; nothing is read just by being on the page.
 */
export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: { page?: string };
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in?callbackUrl=/notifications");
  const userId = session.user.id;
  const page = Math.max(1, Math.min(1000, Number(searchParams.page) || 1));

  const [rows, total, unread] = await Promise.all([
    prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE,
      take: PAGE,
    }),
    prisma.notification.count({ where: { userId } }),
    prisma.notification.count({ where: { userId, readAt: null } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  // Written on the server in their own time zone, so the page the server
  // sends and the page the phone draws say the same time (a time formatted
  // in the browser differs from the server's and React throws the page away).
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { timeZone: true } });
  const fmt = (d: Date) => {
    const opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
    try {
      return d.toLocaleString("en-GB", { ...opts, timeZone: me?.timeZone ?? "UTC" });
    } catch {
      return d.toLocaleString("en-GB", { ...opts, timeZone: "UTC" });
    }
  };

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-shell px-6 pb-10">
        <PageHero
          eyebrow="Notifications"
          title="Everything you were told."
          lede={total === 0 ? "Nothing yet. When someone prays, reaches out or sends a word, it will appear here." : undefined}
          compact
        />
        <div className="mt-6 max-w-2xl">
          <NotificationList
            initialUnread={unread}
            items={rows.map((n) => ({
              id: n.id,
              title: n.title,
              body: n.body,
              // Rewritten on the way out — see lib/notify-href.ts.
              href: freshHref(n.href),
              read: !!n.readAt,
              createdAt: n.createdAt.toISOString(),
              when: fmt(n.createdAt),
            }))}
          />
          {pages > 1 && (
            <nav aria-label="Pages" className="mt-6 flex items-center justify-between font-mono text-xs">
              {page > 1 ? (
                <Link href={`/notifications?page=${page - 1}`} className="tap text-accent underline-offset-2 hover:underline">
                  ← Newer
                </Link>
              ) : (
                <span />
              )}
              <span className="text-muted">
                Page {page} of {pages}
              </span>
              {page < pages ? (
                <Link href={`/notifications?page=${page + 1}`} className="tap text-accent underline-offset-2 hover:underline">
                  Older →
                </Link>
              ) : (
                <span />
              )}
            </nav>
          )}
        </div>
      </main>
    </>
  );
}
