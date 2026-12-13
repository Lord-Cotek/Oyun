import { Linked } from "@/components/ui/Linked";

export type ThreadMessage = { id: string; fromId: string; fromDoula: boolean; body: string; createdAt: Date };

/** A thread, oldest first, in the reader's own time zone. What people wrote, as they wrote it. */
export function Thread({ messages, me, names, tz }: { messages: ThreadMessage[]; me: string; names: Record<string, string>; tz: string }) {
  if (!messages.length) return <p className="prose-serif-sm text-muted">No messages yet.</p>;
  const when = (d: Date) => {
    try {
      return d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: tz });
    } catch {
      return d.toISOString().slice(0, 16).replace("T", " ");
    }
  };
  return (
    <ol className="space-y-3" data-testid="thread">
      {messages.map((m) => {
        const mine = m.fromId === me;
        return (
          <li key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 ${mine ? "bg-accent/[0.12]" : "border border-border bg-surface"}`}>
              <p className="font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
                {mine ? "You" : names[m.fromId] ?? (m.fromDoula ? "Your doula" : "Family")} · {when(m.createdAt)}
              </p>
              <p className="mt-1 whitespace-pre-wrap break-words prose-serif-sm text-ink">
                <Linked text={m.body} />
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
