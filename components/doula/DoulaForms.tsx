"use client";

import { useState, useTransition } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { VoicePicker } from "@/components/VoicePicker";
import { ConfirmButton } from "@/components/ui/Confirm";
import type { Voice } from "@/lib/voice";
import {
  becomeDoula,
  cancelFamilyInvite,
  endFamily,
  inviteFamily,
  registerDoula,
  resendFamilyInvite,
  updateDoulaProfile,
} from "@/app/doula/actions";

const input =
  "prose-serif-sm w-full rounded-lg border border-border bg-bg px-4 py-3 text-ink placeholder:text-muted focus:border-accent focus:outline-none";
const label = "eyebrow mb-2 block text-muted";

export type DoulaProfile = {
  displayName: string;
  practice: string | null;
  area: string | null;
  bio: string | null;
  training: string | null;
  phone: string | null;
  website: string | null;
};

/** What families see about her. Every field but her name is optional. */
function ProfileFields({ p }: { p?: Partial<DoulaProfile> }) {
  return (
    <>
      <label className="block">
        <span className={label}>Your name, as families will see it</span>
        <input name="displayName" required maxLength={80} defaultValue={p?.displayName ?? ""} placeholder="Funke Adeyemi" className={input} />
      </label>
      <label className="block">
        <span className={label}>Your practice (optional)</span>
        <input name="practice" maxLength={120} defaultValue={p?.practice ?? ""} placeholder="Gentle Births" className={input} />
      </label>
      <label className="block">
        <span className={label}>Where you work (optional)</span>
        <input name="area" maxLength={120} defaultValue={p?.area ?? ""} placeholder="Lagos and online" className={input} />
      </label>
      <label className="block">
        <span className={label}>About you (optional)</span>
        <textarea name="bio" maxLength={1200} rows={3} defaultValue={p?.bio ?? ""} placeholder="A few lines families will read before they meet you." className={input} />
      </label>
      <label className="block">
        <span className={label}>Training and certifications (optional)</span>
        <textarea name="training" maxLength={600} rows={2} defaultValue={p?.training ?? ""} placeholder="In your own words." className={input} />
        <span className="mt-1 block prose-serif-xs text-muted">Shown as you write it. Oyun does not check it, and never says it has.</span>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className={label}>Phone (optional)</span>
          <input name="phone" maxLength={40} defaultValue={p?.phone ?? ""} className={input} />
        </label>
        <label className="block">
          <span className={label}>Website (optional)</span>
          <input name="website" maxLength={300} defaultValue={p?.website ?? ""} placeholder="yourpractice.com" className={input} />
        </label>
      </div>
    </>
  );
}

function Declaration() {
  return (
    <label className="flex items-start gap-2 pt-1">
      <input type="checkbox" name="declared" required className="mt-1 h-4 w-4 shrink-0 accent-[var(--accent)]" />
      <span className="prose-serif-xs text-muted">
        I am a doula. I will use what families choose to share only to support them, and I understand Oyun does not
        monitor them for me.
      </span>
    </label>
  );
}

/** A doula new to Oyun: an account, her own choice of voice, and a doula code in one step. */
export function DoulaJoinForm() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [voice, setVoice] = useState<Voice | null>(null);
  return (
    <form
      className="mt-6 space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        if (!voice) return setError("Please choose how Oyun should speak to you.");
        setBusy(true);
        setError(null);
        const fd = new FormData(e.currentTarget);
        const res = await registerDoula(null, fd);
        if (!res.ok) {
          setError(res.error ?? "That didn’t work. Please try again.");
          setBusy(false);
          return;
        }
        const r = await signIn("credentials", {
          email: String(fd.get("email") ?? "").trim(),
          password: String(fd.get("password") ?? ""),
          redirect: false,
          callbackUrl: "/doula",
        });
        window.location.href = r?.error ? "/sign-in?callbackUrl=/doula" : "/doula";
      }}
    >
      <ProfileFields />
      <label className="block">
        <span className={label}>Email</span>
        <input name="email" type="email" required autoComplete="email" className={input} />
      </label>
      <label className="block">
        <span className={label}>Password</span>
        <input name="password" type="password" required minLength={8} autoComplete="new-password" placeholder="At least 8 characters" className={input} />
      </label>
      <VoicePicker value={voice} onChange={setVoice} name="voice" />
      <Declaration />
      {error && <p className="font-mono text-xs text-negative" role="alert">{error}</p>}
      <button type="submit" disabled={busy} className="w-full rounded-lg bg-accent px-5 py-3 font-mono text-sm font-medium text-on-accent hover:bg-accent-deep disabled:opacity-60">
        {busy ? "Creating your account…" : "Create doula account"}
      </button>
    </form>
  );
}

/** Already in Oyun: add a doula account beside the one she has. */
export function BecomeDoulaForm({ name, voiceNote }: { name: string; voiceNote: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="mt-6 space-y-3"
      action={(fd) =>
        start(async () => {
          setError(null);
          const res = await becomeDoula(fd);
          if (!res.ok) return setError(res.error ?? "That didn’t work. Please try again.");
          window.location.href = "/doula";
        })
      }
    >
      <ProfileFields p={{ displayName: name }} />
      {voiceNote && (
        <p className="rounded-lg border border-accent/40 bg-accent/[0.06] px-4 py-3 prose-serif-xs text-ink" data-testid="doula-voice-note">
          {voiceNote}
        </p>
      )}
      <Declaration />
      {error && <p className="font-mono text-xs text-negative" role="alert">{error}</p>}
      <button type="submit" disabled={pending} className="w-full rounded-lg bg-accent px-5 py-3 font-mono text-sm font-medium text-on-accent hover:bg-accent-deep disabled:opacity-60">
        {pending ? "Setting up…" : "Set up my doula account"}
      </button>
    </form>
  );
}

export function DoulaProfileForm({ profile }: { profile: DoulaProfile }) {
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-3"
      action={(fd) =>
        start(async () => {
          setError(null);
          setSaid(null);
          const res = await updateDoulaProfile(null, fd);
          if (!res.ok) setError(res.error ?? "That didn’t save.");
          else setSaid(res.message ?? "Saved.");
        })
      }
    >
      <ProfileFields p={profile} />
      {error && <p className="font-mono text-xs text-negative" role="alert">{error}</p>}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className="rounded-lg bg-accent px-5 py-2.5 font-mono text-xs font-medium text-on-accent disabled:opacity-60">
          {pending ? "Saving…" : "Save"}
        </button>
        {said && <p className="prose-serif-xs text-accent" role="status">{said}</p>}
      </div>
    </form>
  );
}

/** Invite a mother by email. */
export function InviteFamilyForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          setError(null);
          setSaid(null);
          const res = await inviteFamily({ email, motherName: name, note });
          if (!res.ok) return setError(res.error ?? "That didn’t send.");
          setSaid(res.message ?? "Sent.");
          setEmail("");
          setName("");
          setNote("");
          router.refresh();
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className={label}>Her email</span>
          <input id="invite-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
        </label>
        <label className="block">
          <span className={label}>Her first name (optional)</span>
          <input id="invite-name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} className={input} />
        </label>
      </div>
      <label className="block">
        <span className={label}>A note (optional)</span>
        <textarea id="invite-note" maxLength={800} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="So lovely to meet you both yesterday…" className={input} />
      </label>
      <p className="prose-serif-xs text-muted">
        She chooses what, if anything, to share with you, and whether her partner joins in. You are told when she accepts.
      </p>
      {error && <p className="font-mono text-xs text-negative" role="alert">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className="rounded-lg bg-accent px-5 py-2.5 font-mono text-xs font-medium text-on-accent disabled:opacity-60">
          {pending ? "Sending…" : "Send invitation"}
        </button>
        {said && <p className="prose-serif-xs text-accent" role="status">{said}</p>}
      </div>
    </form>
  );
}

export function InviteRowActions({ inviteId }: { inviteId: string }) {
  const router = useRouter();
  const [said, setSaid] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span className="flex flex-wrap items-center gap-3 font-mono text-[0.6875rem] uppercase tracking-widest text-muted">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await resendFamilyInvite(inviteId);
            setSaid(r.ok ? r.message ?? "Sent again." : r.error ?? "Not sent.");
            router.refresh();
          })
        }
        className="py-2 underline underline-offset-4 hover:text-accent disabled:opacity-50"
      >
        Send again
      </button>
      <ConfirmButton
        press="none"
        word="Cancel"
        describe="this invitation"
        onConfirm={async () => {
          await cancelFamilyInvite(inviteId);
          router.refresh();
        }}
        className="py-2 underline underline-offset-4 hover:text-negative"
      />
      {said && <span className="normal-case tracking-normal text-accent">{said}</span>}
    </span>
  );
}

export function EndFamilyButton({ linkId, name }: { linkId: string; name: string }) {
  const router = useRouter();
  return (
    <ConfirmButton
      press="none"
      word="Stop working with this family"
      describe={`your link with ${name}`}
      onConfirm={async () => {
        const r = await endFamily(linkId);
        if (!r.ok) return { ok: false };
        router.push("/doula");
        router.refresh();
      }}
      className="py-2 font-mono text-[0.6875rem] uppercase tracking-widest text-muted underline underline-offset-4 hover:text-negative"
    />
  );
}
