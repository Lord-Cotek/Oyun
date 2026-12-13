"use client";

import { useState } from "react";
import { createInvite } from "@/app/journey/actions";
import { Eyebrow } from "@/components/ui/Eyebrow";

/**
 * `isMother` changes only the words. The door is the same either way — see
 * app/circle/page.tsx. But "bring your husband alongside" read as nonsense to
 * the husband, who was looking at it, and a page that does not know who is
 * reading it is a page that feels like it was written for somebody else.
 */
export function InvitePanel({
  hasSupporter,
  isMother = true,
  general = false,
}: {
  hasSupporter: boolean;
  isMother?: boolean;
  /** Without religious content — see lib/voice.ts. */
  general?: boolean;
}) {
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  return (
    <div>
      <Eyebrow className="mb-3">
        {hasSupporter
          ? "Invite another"
          : isMother
            ? "Invite your partner"
            : "Invite someone"}
      </Eyebrow>
      <p className="mb-4 prose-serif-xs text-muted">
        {general ? (
          isMother ? (
            <>
              Bring your partner, family or a close friend alongside.
              They&rsquo;ll get their own view — how to support you, right where
              you are.
            </>
          ) : (
            <>
              Bring family or a close friend alongside. They&rsquo;ll get their
              own view — how to support the two of you.
            </>
          )
        ) : isMother ? (
          <>
            Bring your husband or an accountability partner alongside.
            They&rsquo;ll get their own view — how to support and pray for you,
            right where you are.
          </>
        ) : (
          <>
            Bring family, a friend from church, or an accountability partner
            alongside. They&rsquo;ll get their own view — how to support and
            pray for the two of you.
          </>
        )}
      </p>

      <form
        action={async (fd) => {
          setBusy(true);
          setError(null);
          setCopied(false);
          const res = await createInvite(fd);
          setBusy(false);
          if (res.ok) setLink(res.link);
          else setError(res.error);
        }}
        className="space-y-3"
      >
        <input
          type="email"
          name="email"
          required
          placeholder="their@email.com"
          aria-label="Their email"
          className="prose-serif-sm w-full rounded-lg border border-border bg-bg px-3.5 py-2.5 text-ink placeholder:text-muted focus:border-accent focus:outline-none"
        />
        <select
          name="role"
          aria-label="How they are part of your circle"
          defaultValue="PARTNER"
          className="w-full rounded-lg border border-border bg-bg px-3 py-2.5 font-mono text-sm text-ink focus:border-accent focus:outline-none"
        >
          <option value="PARTNER">Husband / Partner</option>
          <option value="ACCOUNTABILITY">Accountability partner</option>
          <option value="FAMILY">Family (grandparent, sister…)</option>
          <option value="FRIEND">Close friend</option>
        </select>
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg border border-border bg-transparent px-4 py-2.5 font-mono text-sm text-ink transition-colors hover:border-accent hover:text-accent disabled:opacity-50"
        >
          {busy ? "Preparing invite…" : "Send invite"}
        </button>
      </form>

      {error && <p className="mt-3 font-mono text-xs text-negative">{error}</p>}

      {link && (
        <div className="mt-4 rounded-lg border border-accent/30 bg-accent/[0.06] p-3">
          <p className="prose-serif-xs text-muted">
            Invite ready. We&rsquo;ve emailed it — or share this link directly:
          </p>
          <div className="mt-2 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded bg-bg px-2 py-1.5 font-mono text-xs text-ink">
              {link}
            </code>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(link);
                  setCopied(true);
                } catch {
                  /* clipboard may be unavailable */
                }
              }}
              className="shrink-0 rounded px-2 py-1.5 font-mono text-xs text-accent hover:underline"
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
