"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ConfirmButton } from "@/components/ui/Confirm";
import { SHARE_CHOICES, type ShareFlags } from "@/lib/doula-rules";
import {
  acceptDoulaInvite,
  changeDoulaSharing,
  declineDoulaInvite,
  linkByCode,
  lookUpDoula,
  stopDoula,
} from "@/app/my-doula/actions";

type Flags = ShareFlags;
const SUGGESTED: Flags = Object.fromEntries(SHARE_CHOICES.map((c) => [c.key, c.suggested])) as Flags;

/** The list she chooses from — the same on every screen where she chooses. */
function Choices({ value, onChange, hasPartner, idPrefix }: { value: Flags; onChange: (f: Flags) => void; hasPartner: boolean; idPrefix: string }) {
  return (
    <fieldset className="space-y-2">
      <legend className="eyebrow mb-2 text-muted">What your doula may see</legend>
      {SHARE_CHOICES.filter((c) => c.key !== "partnerSees" || hasPartner).map((c) => {
        const on = value[c.key];
        return (
          <label
            key={c.key}
            htmlFor={`${idPrefix}-${c.key}`}
            className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 ${on ? "border-accent bg-accent/[0.06]" : "border-border"}`}
          >
            <input
              id={`${idPrefix}-${c.key}`}
              type="checkbox"
              checked={on}
              onChange={(e) => onChange({ ...value, [c.key]: e.target.checked })}
              className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]"
            />
            <span>
              <span className="block prose-serif-sm text-ink">{c.label}</span>
              <span className="block prose-serif-xs text-muted">{c.detail}</span>
            </span>
          </label>
        );
      })}
      <p className="prose-serif-xs text-muted">
        Never shared: your letters, journal, posts, your circle, or anything you ask them for. Mood checks only one result at a time, if
        you choose. You can change any of this, or stop, whenever you like.
      </p>
    </fieldset>
  );
}

/** Accept or decline an invitation — from the email link (token) or in the app (inviteId). */
export function AcceptInvite({
  inviteId,
  token,
  doulaName,
  hasPartner,
}: {
  inviteId?: string;
  token?: string;
  doulaName: string;
  hasPartner: boolean;
}) {
  const router = useRouter();
  const [flags, setFlags] = useState<Flags>(SUGGESTED);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<null | "accepted" | "declined">(null);
  const [pending, start] = useTransition();
  if (done) {
    return (
      <p className="prose-serif-sm text-ink" role="status">
        {done === "accepted" ? `You are now working with ${doulaName}. You can change what she sees here at any time.` : "Declined. She is not told why."}
      </p>
    );
  }
  return (
    <div className="space-y-4">
      <Choices value={flags} onChange={setFlags} hasPartner={hasPartner} idPrefix={`inv-${inviteId ?? "link"}`} />
      {error && <p className="font-mono text-xs text-negative" role="alert">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const r = await acceptDoulaInvite({ inviteId, token }, { ...flags, partnerSees: hasPartner && flags.partnerSees });
              if (!r.ok) return setError(r.error ?? "That didn’t work.");
              setDone("accepted");
              router.refresh();
            })
          }
          className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-mono text-xs font-medium text-on-accent disabled:opacity-60"
        >
          {pending ? "One moment…" : `Accept, and share what I ticked`}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await declineDoulaInvite({ inviteId, token });
              if (!r.ok) return setError(r.error ?? "That didn’t work.");
              setDone("declined");
              router.refresh();
            })
          }
          className="inline-flex min-h-11 items-center font-mono text-xs text-muted underline underline-offset-4 hover:text-ink"
        >
          Decline
        </button>
      </div>
    </div>
  );
}

/** Join a doula by the code she gave. */
export function LinkByCode({ hasPartner }: { hasPartner: boolean }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [found, setFound] = useState<{ code: string; line: string; name: string } | null>(null);
  const [flags, setFlags] = useState<Flags>(SUGGESTED);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3">
      {!found ? (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              setError(null);
              const r = await lookUpDoula(code);
              if (!r.ok) return setError(r.error);
              setFound(r);
            });
          }}
        >
          <label htmlFor="doula-code" className="sr-only">
            Your doula&apos;s code
          </label>
          <input
            id="doula-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="DK7-3PMQ"
            autoCapitalize="characters"
            className="w-40 rounded-lg border border-border bg-bg px-3 py-2 font-mono text-sm uppercase tracking-widest text-ink focus:border-accent focus:outline-none"
          />
          <button type="submit" disabled={pending || code.trim().length < 6} className="inline-flex min-h-11 items-center rounded-lg border border-accent/60 px-4 font-mono text-xs text-accent disabled:opacity-50">
            Find her
          </button>
        </form>
      ) : (
        <>
          <p className="prose-serif-sm text-ink">
            <span className="font-medium">{found.line}</span>
          </p>
          <Choices value={flags} onChange={setFlags} hasPartner={hasPartner} idPrefix="code" />
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const r = await linkByCode(found.code, { ...flags, partnerSees: hasPartner && flags.partnerSees });
                  if (!r.ok) return setError(r.error ?? "That didn’t work.");
                  setFound(null);
                  setCode("");
                  router.refresh();
                })
              }
              className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-mono text-xs font-medium text-on-accent disabled:opacity-60"
            >
              Join {found.name.split(/\s+/)[0]}, and share what I ticked
            </button>
            <button type="button" onClick={() => setFound(null)} className="tap font-mono text-xs text-muted underline underline-offset-4">
              Back
            </button>
          </div>
        </>
      )}
      {error && <p className="font-mono text-xs text-negative" role="alert">{error}</p>}
    </div>
  );
}

/** What a linked doula sees now — changed here, saved with one button. */
export function ChangeSharing({ linkId, initial, hasPartner, doulaName }: { linkId: string; initial: Flags; hasPartner: boolean; doulaName: string }) {
  const router = useRouter();
  const [flags, setFlags] = useState<Flags>(initial);
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const changed = JSON.stringify(flags) !== JSON.stringify(initial);
  return (
    <div className="space-y-3">
      <Choices value={flags} onChange={(f) => { setFlags(f); setSaid(null); }} hasPartner={hasPartner} idPrefix={`chg-${linkId}`} />
      {error && <p className="font-mono text-xs text-negative" role="alert">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={pending || !changed}
            onClick={() =>
              start(async () => {
                setError(null);
                const r = await changeDoulaSharing(linkId, { ...flags, partnerSees: hasPartner && flags.partnerSees });
                if (!r.ok) return setError(r.error ?? "That didn’t save.");
                setSaid("Saved.");
                router.refresh();
              })
            }
            className="inline-flex min-h-11 items-center rounded-lg bg-accent px-5 font-mono text-xs font-medium text-on-accent disabled:opacity-50"
          >
            Save
          </button>
          {said && <span className="prose-serif-xs text-accent" role="status">{said}</span>}
        </div>
        <ConfirmButton
          press="none"
          word={`Stop working with ${doulaName.split(/\s+/)[0]}`}
          describe={`your link with ${doulaName}`}
          onConfirm={async () => {
            const r = await stopDoula(linkId);
            if (!r.ok) return { ok: false };
            router.refresh();
          }}
          className="py-2 font-mono text-[0.6875rem] uppercase tracking-widest text-muted underline underline-offset-4 hover:text-negative"
        />
      </div>
    </div>
  );
}
