"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Item = {
  id: string;
  title: string;
  body: string | null;
  href: string | null;
  read: boolean;
  createdAt: string;
};

function post(body: object) {
  return fetch("/api/notifications/read", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
  }).catch(() => null);
}

/** The list on /notifications: tap one to open it (and read it), or read them all. */
export function NotificationList({ items, initialUnread }: { items: Item[]; initialUnread: number }) {
  const router = useRouter();
  const [read, setRead] = useState<Set<string>>(() => new Set(items.filter((i) => i.read).map((i) => i.id)));
  const [unread, setUnread] = useState(initialUnread);

  function open(item: Item) {
    if (!read.has(item.id)) {
      setRead((s) => new Set(s).add(item.id));
      setUnread((n) => Math.max(0, n - 1));
      void post({ id: item.id });
    }
    if (item.href) router.push(item.href);
  }

  async function readAll() {
    setRead(new Set(items.map((i) => i.id)));
    setUnread(0);
    await post({});
    router.refresh();
  }

  if (items.length === 0) return null;

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="font-mono text-xs uppercase tracking-widest text-muted">
          {unread > 0 ? `${unread} unread` : "All read"}
        </p>
        {unread > 0 && (
          <button
            type="button"
            onClick={readAll}
            className="tap font-mono text-xs text-accent underline-offset-2 hover:underline"
          >
            Mark all read
          </button>
        )}
      </div>
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
        {items.map((n) => {
          const isRead = read.has(n.id);
          return (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => open(n)}
                className={`block min-h-11 w-full px-4 py-3 text-left transition-colors hover:bg-bg ${isRead ? "" : "bg-accent/[0.05]"}`}
              >
                <p className="prose-serif-xs text-ink">
                  {!isRead && (
                    <span className="mr-2 inline-block h-2 w-2 rounded-full bg-accent align-middle" aria-label="Unread" />
                  )}
                  {n.title}
                </p>
                {n.body && <p className="mt-1 prose-serif-xs text-muted">{n.body}</p>}
                <p className="mt-1 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
                  {new Date(n.createdAt).toLocaleDateString(undefined, {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </p>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
