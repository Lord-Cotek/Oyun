"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { scrollToElement } from "@/lib/scroll";

type Item = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  href: string | null;
  read: boolean;
  createdAt: string;
};

export function NotificationBell({ initialUnread }: { initialUnread: number }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[] | null>(null);
  const [unread, setUnread] = useState(initialUnread);
  const ref = useRef<HTMLDivElement>(null);

  // Refresh the unread count periodically while the tab is open.
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch("/api/notifications?count=1");
        const data = await res.json();
        if (alive) setUnread(data.unread ?? 0);
      } catch {
        /* ignore */
      }
    };
    const id = setInterval(load, 60_000);
    // A push that just arrived or was just opened (components/NativePush.tsx).
    window.addEventListener("app:notification", load);
    return () => {
      alive = false;
      clearInterval(id);
      window.removeEventListener("app:notification", load);
    };
  }, []);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    if (open) document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  // Opening the bell only shows what is there. A notice is read when it is
  // tapped, or with "Mark all read" — it used to mark everything read the
  // moment the bell opened, so a glance at the list lost every unread mark.
  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next) {
      try {
        const res = await fetch("/api/notifications");
        const data = await res.json();
        setItems(data.items ?? []);
        setUnread(data.unread ?? 0);
      } catch {
        setItems([]);
      }
    }
  }

  async function markRead(id?: string) {
    if (id) {
      setItems((xs) => xs?.map((x) => (x.id === id ? { ...x, read: true } : x)) ?? xs);
      setUnread((n) => Math.max(0, n - 1));
    } else {
      setItems((xs) => xs?.map((x) => ({ ...x, read: true })) ?? xs);
      setUnread(0);
    }
    try {
      const res = await fetch("/api/notifications/read", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(id ? { id } : {}),
        keepalive: true,
      });
      const data = await res.json();
      if (typeof data.unread === "number") setUnread(data.unread);
    } catch {
      /* the next minute's count puts it right */
    }
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-label="Notifications"
        className="relative inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface text-muted transition-colors hover:border-accent hover:text-accent"
      >
        <BellIcon />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 font-mono text-[0.6875rem] font-medium text-on-accent">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-border bg-surface shadow-2xl">
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <p className="eyebrow">Notifications</p>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => markRead()}
                className="tap font-mono text-xs text-accent underline-offset-2 hover:underline"
              >
                Mark all read
              </button>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {items === null ? (
              <p className="px-4 py-6 font-mono text-xs text-muted">Loading…</p>
            ) : items.length === 0 ? (
              <p className="px-4 py-6 prose-serif-xs text-muted">
                Nothing yet. When someone reaches out or sends a word, it will
                appear here.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {items.map((n) => (
                  <li key={n.id}>
                    <Row
                      item={n}
                      onNavigate={() => {
                        if (!n.read) void markRead(n.id);
                        setOpen(false);
                      }}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="border-t border-border px-4 py-2.5 text-center">
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="tap font-mono text-xs text-accent underline-offset-2 hover:underline"
            >
              See all
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ item, onNavigate }: { item: Item; onNavigate: () => void }) {
  const inner = (
    <div className={`px-4 py-3 ${item.read ? "" : "bg-accent/[0.05]"}`}>
      <p className="font-mono text-xs leading-relaxed text-ink">
        {!item.read && <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-accent align-middle" aria-label="Unread" />}
        {item.title}
      </p>
      {item.body && (
        <p className="mt-1 font-mono text-xs leading-relaxed text-muted">
          {item.body}
        </p>
      )}
      <p className="mt-1 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
        {new Date(item.createdAt).toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        })}
      </p>
    </div>
  );
  return !item.href ? (
    <button type="button" onClick={onNavigate} className="block w-full text-left hover:bg-bg">
      {inner}
    </button>
  ) : (
    <Link
      href={item.href}
      onClick={() => {
        onNavigate();
        // Reliably land on the exact item even when only the hash changes.
        const hash = item.href?.includes("#") ? item.href.split("#")[1] : null;
        if (hash) {
          setTimeout(() => {
            scrollToElement(document.getElementById(hash));
          }, 120);
        }
      }}
      className="block hover:bg-bg"
    >
      {inner}
    </Link>
  );
}

function BellIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}
